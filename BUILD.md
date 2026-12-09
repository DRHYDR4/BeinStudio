# BeinStudio — BUILD.md

BeinStudio is one Mac desktop app (Tauri v2, Rust backend, plain HTML/CSS/JS
frontend) that combines **Voicebox** (Tunisian voice generation) and **Concat**
(video editing) for Bein216 promo videos.

```
Darja text → Voicebox TTS → voiceover wav → pipeline → Concat project → mp4
```

**Hydra has a Mac — the Mac install is the priority deliverable.** Two ways
to get the `.dmg`: GitHub Actions (no dev tools on your Mac) or one command
on your Mac. Both produce the same **unsigned** build — see Gatekeeper below.

---

## Install on your Mac — Option A: GitHub Actions (easiest, no installs)

1. Push this `beinstudio` folder to a GitHub repo (public repo = free
   macOS runner minutes; private repos get 2,000 free minutes/month).
2. Open the repo on GitHub → **Actions** tab → **Build macOS .dmg** →
   **Run workflow** (or push a tag like `v0.1.0` — the workflow also runs
   on tags). The workflow file is `.github/workflows/build-macos.yml`.
   Pushing to `main` also starts a build automatically.
3. Wait ~5–10 minutes. When it finishes, download the
   **BeinStudio-macos-dmg** artifact (a `.zip` containing the `.dmg`).
4. Double-click the `.dmg`, drag `BeinStudio.app` into `/Applications`.
5. First launch: right-click (Control-click) the app → **Open** → **Open**
   (Gatekeeper — see below). After that it opens normally.

## Install on your Mac — Option B: build on your Mac (one command)

Prerequisites (one time):

```sh
xcode-select --install          # Xcode Command Line Tools
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust stable
brew install node               # only if Node is missing
```

Then:

```sh
cd beinstudio
cargo install tauri-cli --version "^2"   # one time
cargo tauri build
```

Output:

```
src-tauri/target/release/bundle/macos/BeinStudio.app
src-tauri/target/release/bundle/dmg/BeinStudio_0.1.0_aarch64.dmg   (or x64)
```

Double-click the `.dmg`, drag `BeinStudio.app` to `/Applications`, done.

## What the app needs on your Mac to actually work

BeinStudio shells out to the two tools — install them in `/Applications`
(the app finds them there automatically):

- **Voicebox:** https://github.com/jamiepine/voicebox/releases — download the
  macOS build (`Voicebox_0.7.2...dmg`), install `Voicebox.app`.
- **Concat:** https://github.com/jub0t/Concat/releases — download the macOS
  build (`Concat-0.2.13-macos-arm64.dmg` on Apple Silicon,
  `-macos-x86_64.dmg` on Intel), install `Concat.app`.
- **Pipeline script** (for the Export step):
  place `voicebox-concat-pipeline.py` at
  `~/workspace/bein216/voicebox-concat-pipeline.py`, and make sure
  `python3` + `ffmpeg` exist (`brew install python ffmpeg`).
  Until the script exists, the Export button is disabled with an honest
  "pipeline not ready yet" message — the voice + Concat buttons still work.

## First launch — Gatekeeper (unsigned build)

This build is **unsigned** (no `signingIdentity` in `tauri.conf.json`), so
the first launch is blocked with "cannot be opened because the developer
cannot be verified". Fix (no terminal needed):

1. Right-click (Control-click) `BeinStudio.app` → **Open** → **Open**.
2. After the first open it launches normally from then on.

Or from a terminal (use this if macOS says the app is "damaged"):
`xattr -cr /Applications/BeinStudio.app`.

Full one-page guide with both options and troubleshooting: see
[README.md](README.md) "First launch on your Mac — Gatekeeper".

## Signed + notarized build (proper distribution, optional)

1. Enrol in the Apple Developer Program ($99/yr) and create a
   "Developer ID Application" certificate in Xcode.
2. In `src-tauri/tauri.conf.json` set `bundle.macos.signingIdentity` to the
   certificate name, e.g. `"Developer ID Application: Your Name (TEAMID)"`.
3. Build with signing env vars (Tauri v2 docs, "macOS code signing"):
   `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
   `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific),
   `APPLE_TEAM_ID`. `cargo tauri build` then signs + notarizes automatically.
4. The GitHub Actions workflow has the signing step commented out — uncomment
   it and add the same values as repository secrets to get a signed `.dmg`
   from CI with no Mac at all.

## What the app does (v1)

1. **Voice** — Darja text box, engine/voice pickers populated live from the
   Voicebox server (`GET /v1/models`, `GET /v1/audio/voices`), "Generate voice"
   button (POST `/v1/audio/speech`), in-app audio preview.
2. **Media** — pick a poster image or clip (default folder
   `~/workspace/bein216/posters-gemini/dec08/`).
3. **Export** — runs the pipeline script
   `~/workspace/bein216/voicebox-concat-pipeline.py` and shows progress +
   the finished mp4.
4. **Server bar** — Voicebox status (`GET /health`), Start/Stop. Start uses
   the exact known command with `TMPDIR` pointed at the workspace and never
   starts a second instance while port 17493 is listening.
5. **Open in Concat** — launches the installed Concat binary for fine editing.

## What the app does (v0.2.0 — Management tab)

Everything in v1, plus the **📋 الإدارة** tab: sud-ai modules rebuilt for
Bein216 (agents, players, orders, finance, offers, catalog, support,
tracking, contact, operations, counters, search, rules, files). Details in
[README.md](README.md) "Management tab (v0.2.0)". Data lives in local JSON
under `~/workspace/bein216/beinstudio/mgmt/`; the jackpot card reads live
from bein216.com on demand (parsed from the homepage's jackpot levels) and
is never stored. No commercial number is ever invented — registrations,
deposits, sales and active players stay "من عند HYDRA" until he supplies
them.

## Paths the app looks for (in order)

- Voicebox server: `$BEINSTUDIO_VOICEBOX_SERVER`, then
  `~/workspace/bein216/voicebox/squashfs-root/usr/bin/voicebox-server` (Linux
  dev install), then `/Applications/Voicebox.app/Contents/MacOS/voicebox-server`
  (macOS), then `/usr/local/bin/voicebox-server`.
- Concat: `$BEINSTUDIO_CONCAT_BIN`, then
  `~/workspace/bein216/concat/squashfs-root/usr/bin/concat` (Linux dev),
  then `/Applications/Concat.app/Contents/MacOS/concat` (macOS), then
  `/usr/bin/concat`, `/usr/local/bin/concat`.
- Pipeline script (export step):
  `~/workspace/bein216/voicebox-concat-pipeline.py`
  (derived from `$HOME/workspace/bein216/` on any platform).

### Pipeline script contract (verified against the real script, 2026-12-09)

```
python3 voicebox-concat-pipeline.py \
  --text TEXT --clip CLIP_MP4 --voice VOICE --model MODEL \
  --name RUN_NAME --out FINAL_MP4_PATH
```

- `--clip` is a **video** file. The app converts poster images to a clip
  first with `poster2clip.py --out <output>/clip-<ts>.mp4`, then passes that
  clip to the pipeline.
- `--out` is the **final mp4 file path** (not a folder).
- It logs progress to stdout; the app shows that log live.
- If the script does not exist, the Export button is disabled and the UI says
  "pipeline not ready yet" — nothing fake is shown.

## Linux dev build (local proof, this VM)

Prerequisites: Rust stable (rustup), Node 20+, and Tauri Linux deps:

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev libsoup-3.0-dev patchelf
```

Build and run (debug build; first build downloads/compiles many crates —
allow 10–20 minutes on a small VM, use 1 job if RAM is tight):

```sh
cd ~/workspace/bein216/beinstudio
source ~/.cargo/env
CARGO_BUILD_JOBS=1 cargo build
xvfb-run -a ./target/debug/beinstudio
```

Release build: `cargo build --release` (binary at `target/release/beinstudio`).

Test checklist (Linux proof):
- [ ] window opens under Xvfb
- [ ] Voicebox status shows healthy
- [ ] engine + voice lists populate (Arabic voices first)
- [ ] media grid lists the dec08 posters
- [ ] pre-flight list renders: Voicebox, Concat, pipeline script, poster2clip,
  python3, ffmpeg, output folder, Voicebox server — with an action button
  on each missing item and Export disabled + a reason while anything hard
  is missing
- [ ] voice generation shows a progress bar + stage + elapsed seconds
- [ ] export shows staged progress and a determinate frame count
  (e.g. "التصدير: 180/300 إطار…") while Concat exports
- [ ] export returns ONLY `promo-<job_id>.mp4` for its own job — never the
  newest mp4 in the output folder (see "Known limits")

**Honest limit:** this repo was built on a Linux VM. No signed macOS app was
produced here — codesigning/notarization is impossible on Linux. The Linux
build is proof the code compiles and runs; the Mac `.dmg` comes from Option
A or B above.

## E2E export test (Linux, backend path)

The full UI click-through cannot be driven headlessly (no automation hook
in the webview), so the Linux E2E test runs the exact backend path the
`export_promo` Rust command runs, in the same order with the same
arguments — poster → `poster2clip.py --out output/clip-<job_id>.mp4` →
`voicebox-concat-pipeline.py --text … --clip … --voice … --model … --name
promo-<job_id> --out output/promo-<job_id>.mp4` — then verifies the mp4
with ffprobe (duration, resolution, audio present) and checks the
`export_status` rule: only `promo-<job_id>.mp4` is accepted for that job.

The final **Mac UI E2E test still needs HYDRA on his Mac**: open the app,
check the pre-flight list, generate a voice, export one promo from the UI,
and confirm the finished mp4 plays.

## Known limits (v1)

- Export needs the pipeline script; if it is missing the button is disabled
  with an honest message (no fake export). The same applies to python3,
  ffmpeg, Voicebox and Concat — the pre-flight list shows exactly what is
  missing and how to get it.
- Export output is strictly `output/promo-<job_id>.mp4` for its own job.
  `export_status` never falls back to "the newest mp4 in the folder" — if
  the expected file is missing it returns an explicit error naming the
  expected path.
- Voice generation on CPU is slow (~80s for ~7s of audio on this VM) — the
  app shows a progress bar + stage + elapsed seconds while it works.
- The app only stops a Voicebox server it started itself; an externally
  started server must be stopped from its own terminal.
- No codesigning/notarization from Linux (see macOS section above).

## Paths and env overrides

- `BEINSTUDIO_VOICEBOX_SERVER` — voicebox-server binary (default: Linux
  dev path, then `/Applications/Voicebox.app/...`, then `/usr/local/bin`).
- `BEINSTUDIO_CONCAT_BIN` — concat binary (default: Linux dev path, then
  `/Applications/Concat.app/...`, then `/usr/bin`, `/usr/local/bin`).
- `BEINSTUDIO_PIPELINE_SCRIPT` — `voicebox-concat-pipeline.py` (default:
  `~/Library/Application Support/BeinStudio/` on macOS if present, else
  `~/workspace/bein216/voicebox-concat-pipeline.py`).
- `BEINSTUDIO_POSTER2CLIP` — `poster2clip.py` (same default rule).
