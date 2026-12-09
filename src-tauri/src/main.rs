// BeinStudio backend — bridges the Voicebox server (TTS) and Concat (video editor).
// All heavy work (server process, pipeline script) is spawned, never awaited inline
// except short HTTP reads. No secrets are handled here.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const VOICEBOX_URL: &str = "http://127.0.0.1:17493";

// ---------- paths ----------

fn home_dir() -> PathBuf {
    std::env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("~"))
}

fn workspace() -> PathBuf {
    home_dir().join("workspace")
}

fn bein_dir() -> PathBuf {
    workspace().join("bein216")
}

fn output_dir() -> PathBuf {
    workspace().join("bein216").join("beinstudio").join("output")
}

fn pipeline_script() -> PathBuf {
    bein_dir().join("voicebox-concat-pipeline.py")
}

fn voicebox_tmpdir() -> PathBuf {
    bein_dir().join("voicebox").join("tmp")
}

fn voicebox_data_dir() -> PathBuf {
    bein_dir().join("voicebox").join("data")
}

fn voicebox_log() -> PathBuf {
    bein_dir().join("voicebox").join("server.log")
}

/// First existing candidate wins; env override first so macOS installs can point elsewhere.
fn find_binary(env_var: &str, candidates: &[PathBuf]) -> Option<PathBuf> {
    if let Ok(p) = std::env::var(env_var) {
        let pb = PathBuf::from(&p);
        if pb.exists() {
            return Some(pb);
        }
    }
    candidates.iter().find(|p| p.exists()).cloned()
}

fn voicebox_server_bin() -> Option<PathBuf> {
    find_binary(
        "BEINSTUDIO_VOICEBOX_SERVER",
        &[
            bein_dir().join("voicebox/squashfs-root/usr/bin/voicebox-server"),
            PathBuf::from("/Applications/Voicebox.app/Contents/MacOS/voicebox-server"),
            PathBuf::from("/usr/local/bin/voicebox-server"),
        ],
    )
}

fn concat_bin() -> Option<PathBuf> {
    find_binary(
        "BEINSTUDIO_CONCAT_BIN",
        &[
            bein_dir().join("concat/squashfs-root/usr/bin/concat"),
            PathBuf::from("/Applications/Concat.app/Contents/MacOS/concat"),
            PathBuf::from("/usr/bin/concat"),
            PathBuf::from("/usr/local/bin/concat"),
        ],
    )
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn port_listening() -> bool {
    TcpStream::connect(("127.0.0.1", 17493)).is_ok()
}

fn http_client() -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .expect("http client")
}

// ---------- state ----------

struct ExportJob {
    child: Child,
    log_path: PathBuf,
    started_unix: u64,
    out_file: PathBuf,
}

#[derive(Default)]
struct State {
    voicebox_child: Option<Child>,
    export_job: Option<ExportJob>,
}

// ---------- shared types ----------

#[derive(Serialize)]
struct Status {
    listening: bool,
    healthy: bool,
    managed: bool,
    pid: Option<u32>,
}

#[derive(Serialize)]
struct Defaults {
    posters_dir: String,
    output_dir: String,
    pipeline_path: String,
    pipeline_exists: bool,
    voicebox_found: bool,
    concat_found: bool,
}

#[derive(Serialize)]
struct VoiceResult {
    path: String,
    size_bytes: u64,
    audio_base64: String,
}

#[derive(Deserialize)]
struct GenerateVoiceArgs {
    model: String,
    voice: String,
    text: String,
}

#[derive(Serialize)]
struct MediaItem {
    name: String,
    path: String,
    kind: String,
}

#[derive(Serialize)]
struct ExportStarted {
    job_id: u64,
    log_path: String,
}

#[derive(Serialize)]
struct ExportStatus {
    running: bool,
    exit_code: Option<i32>,
    log_tail: String,
    output_file: Option<String>,
}

fn read_tail(path: &PathBuf, max_chars: usize) -> String {
    let mut f = match File::open(path) {
        Ok(f) => f,
        Err(_) => return String::new(),
    };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(max_chars as u64);
    if f.seek(SeekFrom::Start(start)).is_err() {
        return String::new();
    }
    let mut buf = String::new();
    let _ = f.read_to_string(&mut buf);
    buf
}

// ---------- commands ----------

#[tauri::command]
fn get_defaults() -> Defaults {
    Defaults {
        posters_dir: bein_dir()
            .join("posters-gemini/dec08")
            .to_string_lossy()
            .into_owned(),
        output_dir: output_dir().to_string_lossy().into_owned(),
        pipeline_path: pipeline_script().to_string_lossy().into_owned(),
        pipeline_exists: pipeline_script().exists(),
        voicebox_found: voicebox_server_bin().is_some(),
        concat_found: concat_bin().is_some(),
    }
}

#[tauri::command]
fn voicebox_status(state: tauri::State<'_, Mutex<State>>) -> Status {
    let listening = port_listening();
    let healthy = http_client()
        .get(format!("{VOICEBOX_URL}/health"))
        .send()
        .map(|r| r.status().is_success())
        .unwrap_or(false);
    let guard = state.lock().unwrap();
    let pid = guard.voicebox_child.as_ref().map(|c| c.id());
    Status {
        listening,
        healthy,
        managed: pid.is_some(),
        pid,
    }
}

#[tauri::command]
fn voicebox_start(state: tauri::State<'_, Mutex<State>>) -> Result<String, String> {
    if port_listening() {
        return Ok("Voicebox server is already running on port 17493.".to_string());
    }
    let bin = voicebox_server_bin()
        .ok_or_else(|| "voicebox-server binary not found. Set BEINSTUDIO_VOICEBOX_SERVER.".to_string())?;
    let _ = fs::create_dir_all(voicebox_tmpdir());
    let _ = fs::create_dir_all(voicebox_data_dir());
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(voicebox_log())
        .map_err(|e| e.to_string())?;
    let log_err = log.try_clone().map_err(|e| e.to_string())?;
    let our_pid = std::process::id().to_string();
    let mut child = Command::new(&bin)
        .args([
            "--host",
            "127.0.0.1",
            "--port",
            "17493",
            "--data-dir",
            &voicebox_data_dir().to_string_lossy(),
            "--parent-pid",
            &our_pid,
        ])
        .env("TMPDIR", voicebox_tmpdir())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err))
        .spawn()
        .map_err(|e| format!("failed to start voicebox-server: {e}"))?;
    let pid = child.id();
    // Wait up to 30s for the health endpoint (startup imports torch; it is slow).
    let mut up = false;
    for _ in 0..30 {
        std::thread::sleep(Duration::from_secs(1));
        if port_listening() {
            // Give uvicorn a moment to finish startup.
            std::thread::sleep(Duration::from_secs(1));
            if http_client()
                .get(format!("{VOICEBOX_URL}/health"))
                .send()
                .map(|r| r.status().is_success())
                .unwrap_or(false)
            {
                up = true;
                break;
            }
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                return Err(format!(
                    "voicebox-server exited early (status {status}). See {}",
                    voicebox_log().display()
                ))
            }
            Ok(None) => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    state.lock().unwrap().voicebox_child = Some(child);
    if up {
        Ok(format!("Voicebox server started (pid {pid}) and healthy."))
    } else {
        Ok(format!(
            "Voicebox server started (pid {pid}) but /health did not answer within 30s. Check {}",
            voicebox_log().display()
        ))
    }
}

#[tauri::command]
fn voicebox_stop(state: tauri::State<'_, Mutex<State>>) -> Result<String, String> {
    let mut guard = state.lock().unwrap();
    if let Some(mut child) = guard.voicebox_child.take() {
        let _ = child.kill();
        let _ = child.wait();
        return Ok("Voicebox server stopped.".to_string());
    }
    if port_listening() {
        return Err(
            "A Voicebox server is listening but it was started outside BeinStudio; stop it from its own terminal."
                .to_string(),
        );
    }
    Ok("Voicebox server is not running.".to_string())
}

#[tauri::command]
fn list_models() -> Result<serde_json::Value, String> {
    let r = http_client()
        .get(format!("{VOICEBOX_URL}/v1/models"))
        .send()
        .map_err(|e| format!("Voicebox not reachable: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("Voicebox /v1/models returned {}", r.status()));
    }
    r.json::<serde_json::Value>()
        .map_err(|e| format!("bad /v1/models response: {e}"))
}

#[tauri::command]
fn list_voices() -> Result<serde_json::Value, String> {
    let r = http_client()
        .get(format!("{VOICEBOX_URL}/v1/audio/voices"))
        .send()
        .map_err(|e| format!("Voicebox not reachable: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("Voicebox /v1/audio/voices returned {}", r.status()));
    }
    r.json::<serde_json::Value>()
        .map_err(|e| format!("bad /v1/audio/voices response: {e}"))
}

#[tauri::command]
fn generate_voice(args: GenerateVoiceArgs) -> Result<VoiceResult, String> {
    let text = args.text.trim();
    if text.is_empty() {
        return Err("Text is empty.".to_string());
    }
    if text.chars().count() > 2000 {
        return Err("Text is too long (max 2000 characters for v1).".to_string());
    }
    let body = serde_json::json!({
        "model": args.model,
        "input": text,
        "voice": args.voice,
        "response_format": "wav",
    });
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let r = client
        .post(format!("{VOICEBOX_URL}/v1/audio/speech"))
        .json(&body)
        .send()
        .map_err(|e| format!("Voicebox request failed: {e}"))?;
    if !r.status().is_success() {
        let msg = r.text().unwrap_or_default();
        return Err(format!("Voicebox generation failed: {}", msg.chars().take(300).collect::<String>()));
    }
    let bytes = r.bytes().map_err(|e| e.to_string())?;
    if bytes.len() < 1000 {
        return Err("Voicebox returned an unexpectedly small file.".to_string());
    }
    let _ = fs::create_dir_all(output_dir());
    let fname = format!("voice-{}.wav", now_unix());
    let path = output_dir().join(&fname);
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(VoiceResult {
        path: path.to_string_lossy().into_owned(),
        size_bytes: bytes.len() as u64,
        audio_base64: base64::Engine::encode(
            &base64::engine::general_purpose::STANDARD,
            &bytes,
        ),
    })
}

#[tauri::command]
fn list_media(dir: String) -> Result<Vec<MediaItem>, String> {
    let mut items: Vec<MediaItem> = Vec::new();
    let rd = fs::read_dir(&dir).map_err(|e| format!("cannot read {dir}: {e}"))?;
    for entry in rd.flatten() {
        let p = entry.path();
        let ext = p
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let kind = match ext.as_str() {
            "jpg" | "jpeg" | "png" | "webp" => "image",
            "mp4" | "mov" => "video",
            _ => continue,
        };
        items.push(MediaItem {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: p.to_string_lossy().into_owned(),
            kind: kind.to_string(),
        });
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(items)
}

#[tauri::command]
fn export_promo(
    state: tauri::State<'_, Mutex<State>>,
    text: String,
    voice: String,
    model: String,
    media: String,
) -> Result<ExportStarted, String> {
    let script = pipeline_script();
    if !script.exists() {
        return Err(format!(
            "Pipeline not ready yet — {} does not exist. The Voicebox→Concat pipeline script is still being built; export will work once it lands at that path.",
            script.display()
        ));
    }
    if text.trim().is_empty() {
        return Err("Text is empty — generate a voice first.".to_string());
    }
    if media.trim().is_empty() {
        return Err("No media selected.".to_string());
    }
    let _ = fs::create_dir_all(output_dir());
    let job_id = now_unix();
    let log_path = output_dir().join(format!("export-{job_id}.log"));
    let out_file = output_dir().join(format!("promo-{job_id}.mp4"));

    // Resolve the media to a video clip: poster images go through poster2clip
    // first (the pipeline only takes a video clip as its --clip).
    let media_path = PathBuf::from(&media);
    let ext = media_path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let clip_path: PathBuf = match ext.as_str() {
        "mp4" | "mov" => media_path.clone(),
        "jpg" | "jpeg" | "png" | "webp" => {
            let p2c = bein_dir().join("poster2clip.py");
            if !p2c.exists() {
                return Err(
                    "Poster images need poster2clip.py to become a clip first, and it was not found."
                        .to_string(),
                );
            }
            let clip_out = output_dir().join(format!("clip-{job_id}.mp4"));
            {
                use std::io::Write;
                let mut logf = OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&log_path)
                    .map_err(|e| e.to_string())?;
                let _ = writeln!(
                    logf,
                    "[poster2clip] converting poster to clip: {}",
                    clip_out.display()
                );
            }
            let logf = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&log_path)
                .map_err(|e| e.to_string())?;
            let logf_err = logf.try_clone().map_err(|e| e.to_string())?;
            let status = Command::new("python3")
                .arg(&p2c)
                .arg(&media_path)
                .arg("--out")
                .arg(&clip_out)
                .stdout(Stdio::from(logf))
                .stderr(Stdio::from(logf_err))
                .status()
                .map_err(|e| format!("failed to run poster2clip: {e}"))?;
            if !status.success() {
                return Err(format!(
                    "poster2clip failed (status {status}); see {}",
                    log_path.display()
                ));
            }
            clip_out
        }
        _ => return Err(format!("Unsupported media type: .{ext}")),
    };

    // Contract with the pipeline script (documented in BUILD.md):
    //   python3 voicebox-concat-pipeline.py --text TEXT --clip CLIP \
    //       --voice VOICE --model MODEL --name NAME --out FINAL_MP4_PATH
    // It writes the finished mp4 to --out and logs progress to stdout.
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| e.to_string())?;
    let log_err = log.try_clone().map_err(|e| e.to_string())?;
    let child = Command::new("python3")
        .arg(&script)
        .arg("--text")
        .arg(&text)
        .arg("--clip")
        .arg(&clip_path)
        .arg("--voice")
        .arg(&voice)
        .arg("--model")
        .arg(&model)
        .arg("--name")
        .arg(format!("promo-{job_id}"))
        .arg("--out")
        .arg(&out_file)
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err))
        .spawn()
        .map_err(|e| format!("failed to launch pipeline: {e}"))?;
    state.lock().unwrap().export_job = Some(ExportJob {
        child,
        log_path: log_path.clone(),
        started_unix: job_id,
        out_file,
    });
    Ok(ExportStarted {
        job_id,
        log_path: log_path.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
fn export_status(state: tauri::State<'_, Mutex<State>>) -> ExportStatus {
    let mut guard = state.lock().unwrap();
    let Some(job) = guard.export_job.as_mut() else {
        return ExportStatus {
            running: false,
            exit_code: None,
            log_tail: "No export has been started.".to_string(),
            output_file: None,
        };
    };
    let log_tail = read_tail(&job.log_path, 2000);
    match job.child.try_wait() {
        Ok(Some(status)) => {
            let code = status.code();
            // The pipeline writes exactly to job.out_file; fall back to a
            // newest-mp4 scan only if that file is missing.
            let output_file = if job.out_file.exists() {
                Some(job.out_file.to_string_lossy().into_owned())
            } else {
                let mut newest: Option<(u64, PathBuf)> = None;
                if let Ok(rd) = fs::read_dir(output_dir()) {
                    for entry in rd.flatten() {
                        let p = entry.path();
                        if p.extension().map(|e| e == "mp4").unwrap_or(false) {
                            if let Ok(meta) = entry.metadata() {
                                if let Ok(mtime) = meta.modified() {
                                    if let Ok(d) = mtime.duration_since(UNIX_EPOCH) {
                                        if d.as_secs() >= job.started_unix
                                            && newest
                                                .as_ref()
                                                .map(|(t, _)| d.as_secs() > *t)
                                                .unwrap_or(true)
                                        {
                                            newest = Some((d.as_secs(), p));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                newest.map(|(_, p)| p.to_string_lossy().into_owned())
            };
            ExportStatus {
                running: false,
                exit_code: code,
                log_tail,
                output_file,
            }
        }
        Ok(None) => ExportStatus {
            running: true,
            exit_code: None,
            log_tail,
            output_file: None,
        },
        Err(e) => ExportStatus {
            running: false,
            exit_code: None,
            log_tail: format!("{log_tail}\nstatus check failed: {e}"),
            output_file: None,
        },
    }
}

#[tauri::command]
fn open_in_concat(project_dir: Option<String>) -> Result<String, String> {
    let bin = concat_bin()
        .ok_or_else(|| "Concat binary not found. Set BEINSTUDIO_CONCAT_BIN.".to_string())?;
    let mut cmd = Command::new(&bin);
    if let Some(dir) = project_dir.filter(|d| !d.trim().is_empty()) {
        cmd.arg("--project").arg(dir);
    }
    cmd.stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("failed to launch Concat: {e}"))?;
    Ok("Concat launched.".to_string())
}

#[tauri::command]
fn reveal_output() -> Result<String, String> {
    let dir = output_dir();
    let _ = fs::create_dir_all(&dir);
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(not(target_os = "macos"))]
    let opener = "xdg-open";
    Command::new(opener)
        .arg(&dir)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("failed to open folder: {e}"))?;
    Ok(dir.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .manage(Mutex::new(State::default()))
        .invoke_handler(tauri::generate_handler![
            get_defaults,
            voicebox_status,
            voicebox_start,
            voicebox_stop,
            list_models,
            list_voices,
            generate_voice,
            list_media,
            export_promo,
            export_status,
            open_in_concat,
            reveal_output
        ])
        .run(tauri::generate_context!())
        .expect("error while running BeinStudio");
}
