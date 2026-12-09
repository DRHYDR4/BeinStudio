// BeinStudio frontend — plain JS talking to the Rust backend via Tauri invoke.
const invoke = (...args) => window.__TAURI__.core.invoke(...args);

const $ = (id) => document.getElementById(id);
const state = {
  models: [], voices: [], selectedMedia: null, selectedVoice: null,
  selectedModel: 'qwen-custom-voice-0.6B', defaults: null,
};

const TTS_MODEL_IDS = (m) => {
  const id = (m.id || '').toLowerCase();
  if (id.includes('whisper') || id.includes('transcribe') || id.includes('gpt-4o')) return false;
  return true;
};

// Map a model id to the engine its voices belong to.
function engineForModel(modelId) {
  const id = (modelId || '').toLowerCase();
  if (id.startsWith('qwen-custom-voice')) return 'qwen_custom_voice';
  if (id.startsWith('qwen-voice-design')) return 'qwen_voice_design';
  if (id.startsWith('qwen')) return 'qwen';
  if (id.startsWith('chatterbox-turbo')) return 'chatterbox_turbo';
  if (id.startsWith('chatterbox')) return 'chatterbox';
  if (id.startsWith('kokoro')) return 'kokoro';
  if (id.startsWith('luxtts')) return 'luxtts';
  if (id.startsWith('tada')) return 'tada';
  if (id.startsWith('omnivoice')) return 'omnivoice';
  return null;
}

function setStatus(msg, ok) {
  const dot = $('serverDot'), txt = $('serverText');
  txt.textContent = msg;
  dot.className = 'dot' + (ok === true ? ' ok' : ok === false ? ' bad' : '');
}

async function refreshServer() {
  try {
    const s = await invoke('voicebox_status');
    if (s.healthy) setStatus(`Voicebox يخدم ✓ (pid ${s.pid || 'خارجي'})`, true);
    else if (s.listening) setStatus('Voicebox يخدم أما /health ما يجاوبش', false);
    else setStatus('Voicebox واقف', false);
  } catch (e) { setStatus('تعذّر فحص السيرفر: ' + e, false); }
}

async function loadModelsVoices() {
  try {
    const models = await invoke('list_models');
    state.models = (models.data || []).filter(TTS_MODEL_IDS);
    const sel = $('modelSel');
    sel.innerHTML = '';
    state.models.forEach((m) => {
      const o = document.createElement('option');
      o.value = m.id; o.textContent = m.id + (m.description ? ' — ' + m.description : '');
      sel.appendChild(o);
    });
    if (state.models.some((m) => m.id === state.selectedModel)) sel.value = state.selectedModel;
    else if (state.models.length) { state.selectedModel = state.models[0].id; sel.value = state.selectedModel; }
    sel.onchange = () => { state.selectedModel = sel.value; fillVoices(); };
  } catch (e) { $('voiceStatus').textContent = 'ما نجمتش نجيب المحركات: ' + e; return; }

  try {
    const voices = await invoke('list_voices');
    state.voices = voices.data || [];
  } catch (e) { $('voiceStatus').textContent = 'ما نجمتش نجيب الأصوات: ' + e; return; }
  fillVoices();
}

function fillVoices() {
  const engine = engineForModel(state.selectedModel);
  let list = state.voices;
  if (engine) {
    const byEngine = list.filter((v) => (v.engine || '') === engine);
    if (byEngine.length) list = byEngine;
  }
  // Arabic voices first, then the rest.
  list = [...list].sort((a, b) => ((b.language === 'ar') - (a.language === 'ar')));
  const sel = $('voiceSel');
  sel.innerHTML = '';
  list.forEach((v) => {
    const o = document.createElement('option');
    o.value = v.id;
    o.textContent = `${v.name || v.id} — ${v.engine || ''} · ${v.language || '?'} · ${v.gender || ''}`;
    sel.appendChild(o);
  });
  // Prefer an Arabic voice if one exists.
  const ar = list.find((v) => v.language === 'ar');
  const pick = ar || list[0];
  if (pick) { sel.value = pick.id; state.selectedVoice = pick.id; }
  sel.onchange = () => { state.selectedVoice = sel.value; };
}

async function generateVoice() {
  const btn = $('btnGenerate');
  const text = $('darjaText').value.trim();
  if (!text) { $('voiceStatus').textContent = 'اكتب النص قبل.'; return; }
  btn.disabled = true;
  $('voiceStatus').textContent = 'قاعد نولّد الصوت… (ياخذ شوية وقت على CPU)';
  try {
    const res = await invoke('generate_voice', {
      args: { model: state.selectedModel, voice: state.selectedVoice, text },
    });
    const audio = $('audioPreview');
    audio.src = 'data:audio/wav;base64,' + res.audio_base64;
    audio.style.display = 'block';
    $('voiceFile').textContent = 'تحفظ في: ' + res.path + ` (${Math.round(res.size_bytes / 1024)} KB)`;
    $('voiceStatus').textContent = 'تم ✓ — اسمع المقطع.';
  } catch (e) { $('voiceStatus').textContent = 'فشل التوليد: ' + e; }
  btn.disabled = false;
}

async function refreshMedia() {
  const dir = $('mediaDir').value.trim();
  const grid = $('mediaGrid');
  grid.innerHTML = '<p class="hint">…</p>';
  try {
    const items = await invoke('list_media', { dir });
    grid.innerHTML = '';
    if (!items.length) { grid.innerHTML = '<p class="hint">المجلد فارغ.</p>'; return; }
    items.forEach((it) => {
      const d = document.createElement('div');
      d.className = 'media' + (state.selectedMedia === it.path ? ' sel' : '');
      if (it.kind === 'image') {
        const img = document.createElement('img');
        img.src = window.__TAURI__.core.convertFileSrc(it.path);
        d.appendChild(img);
      } else {
        const v = document.createElement('div');
        v.textContent = '🎬 فيديو'; v.style.padding = '30px 0'; d.appendChild(v);
      }
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = it.name; d.appendChild(nm);
      const tag = document.createElement('div'); tag.className = 'tag'; tag.textContent = it.kind; d.appendChild(tag);
      d.onclick = () => {
        state.selectedMedia = it.path;
        document.querySelectorAll('.media').forEach((el) => el.classList.remove('sel'));
        d.classList.add('sel');
        $('mediaSelected').textContent = 'اخترت: ' + it.path;
      };
      grid.appendChild(d);
    });
  } catch (e) { grid.innerHTML = '<p class="hint">خطأ: ' + e + '</p>'; }
}

let exportTimer = null;
async function exportPromo() {
  const btn = $('btnExport');
  const log = $('exportLog'), result = $('exportResult');
  log.style.display = 'block'; log.textContent = '';
  result.textContent = '';
  btn.disabled = true;
  try {
    const started = await invoke('export_promo', {
      text: $('darjaText').value.trim(),
      voice: state.selectedVoice || '',
      model: state.selectedModel,
      media: state.selectedMedia || '',
    });
    log.textContent = 'بدأ التصدير… job ' + started.job_id + '\n';
    exportTimer = setInterval(async () => {
      try {
        const st = await invoke('export_status');
        log.textContent = st.log_tail || '(ما فماش سجل بعد)';
        log.scrollTop = log.scrollHeight;
        if (!st.running) {
          clearInterval(exportTimer);
          btn.disabled = false;
          if (st.output_file) {
            result.textContent = 'تم ✓ — الفيديو: ' + st.output_file;
          } else {
            result.textContent = 'التصدير وقف (code ' + st.exit_code + ') — شوف السجل فوق.';
          }
        }
      } catch (e) { clearInterval(exportTimer); btn.disabled = false; result.textContent = 'خطأ في المتابعة: ' + e; }
    }, 2000);
  } catch (e) {
    btn.disabled = false;
    log.textContent = 'تعذّر بدء التصدير: ' + e;
    result.textContent = '';
  }
}

window.addEventListener('DOMContentLoaded', async () => {
  if (!window.__TAURI__ || !window.__TAURI__.core) {
    document.body.innerHTML = '<p style="padding:20px">BeinStudio لازم يتحل من التطبيق نفسه (Tauri)، موش من المتصفح.</p>';
    return;
  }
  try {
    state.defaults = await invoke('get_defaults');
    $('mediaDir').value = state.defaults.posters_dir;
    const pn = $('pipelineNote');
    if (state.defaults.pipeline_exists) {
      pn.textContent = 'الـpipeline جاهز ✓ — التصدير باش يخدم.';
    } else {
      pn.textContent = '⚠️ الـpipeline ما زال ما وجدش (' + state.defaults.pipeline_path + ') — التصدير باش يقولك "not ready yet" حتى يكمل. الصوت وConcaT يخدمو عادي.';
      $('btnExport').disabled = true;
    }
    if (!state.defaults.voicebox_found) $('serverText').textContent = 'ما لقيتش voicebox-server — ثبّت المسار.';
    if (!state.defaults.concat_found) $('btnConcat').disabled = true;
  } catch (e) { $('pipelineNote').textContent = 'خطأ في الإعدادات: ' + e; }

  await refreshServer();
  await loadModelsVoices();
  await refreshMedia();

  $('btnServerStart').onclick = async () => {
    setStatus('قاعد نشغّل السيرفر… (ياخذ ~30 ثانية)');
    try { const m = await invoke('voicebox_start'); $('serverText').textContent = m; await refreshServer(); }
    catch (e) { setStatus('فشل التشغيل: ' + e, false); }
  };
  $('btnServerStop').onclick = async () => {
    try { const m = await invoke('voicebox_stop'); $('serverText').textContent = m; await refreshServer(); }
    catch (e) { setStatus(e, false); }
  };
  $('btnGenerate').onclick = generateVoice;
  $('btnRefreshMedia').onclick = refreshMedia;
  $('btnExport').onclick = exportPromo;
  $('btnConcat').onclick = async () => {
    try { const m = await invoke('open_in_concat', { project_dir: null }); $('exportResult').textContent = m; }
    catch (e) { $('exportResult').textContent = 'ما نجمتش نفتح Concat: ' + e; }
  };
  $('btnReveal').onclick = async () => {
    try { await invoke('reveal_output'); } catch (e) { $('exportResult').textContent = e; }
  };
});
