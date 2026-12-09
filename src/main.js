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

// ---------- progress helpers ----------
// Staged progress: the bar + a Darja stage line + elapsed seconds, so a slow
// CPU job never looks frozen. Export parsing is determinate when the log
// carries "frame F/T"; voice generation is staged by elapsed time.
function setProgress(barId, wrapId, pct, stageEl, stageText) {
  const wrap = $(wrapId), bar = $(barId);
  wrap.style.display = 'block';
  bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (stageEl) stageEl.textContent = stageText;
}

function hideProgress(wrapId) { $(wrapId).style.display = 'none'; }

function startElapsed() {
  const t0 = Date.now();
  return () => Math.floor((Date.now() - t0) / 1000);
}

// Map the pipeline log tail to a stage + percentage.
// Log markers (from voicebox-concat-pipeline.py):
//   "[poster2clip] ..." / "Voicebox: generating" / "Voicebox: Xs of audio"
//   "Concat: project created" / "Concat: imported" / "Concat: export started"
//   "Concat: exporting... frame F/T" / "Concat: export done" / "DONE in"
function exportStageFromLog(tail) {
  const m = tail.match(/frame\s+(\d+)\s*\/\s*(\d+)/);
  if (/DONE in/.test(tail) || /export done/.test(tail)) return { pct: 100, text: 'تم ✓ — الفيديو جاهز' };
  if (m) {
    const f = parseInt(m[1], 10), t = parseInt(m[2], 10) || 0;
    const pct = t > 0 ? 60 + Math.round(35 * (f / t)) : 60;
    return { pct, text: `التصدير: ${f}/${t} إطار…` };
  }
  if (/export started/.test(tail)) return { pct: 60, text: 'بدا التصدير…' };
  if (/project created/.test(tail) || /imported video/.test(tail)) return { pct: 50, text: 'تحضير المشروع في Concat…' };
  if (/of audio in/.test(tail)) return { pct: 40, text: 'الصوت جاهز — تحضير المشروع…' };
  if (/Voicebox: generating/.test(tail)) return { pct: 25, text: 'توليد الصوت…' };
  if (/poster2clip/.test(tail)) return { pct: 10, text: 'تحويل البوستر لكليب…' };
  return { pct: 5, text: 'بدا التصدير…' };
}

async function generateVoice() {
  const btn = $('btnGenerate');
  const text = $('darjaText').value.trim();
  if (!text) { $('voiceStatus').textContent = 'اكتب النص قبل.'; return; }
  btn.disabled = true;
  const elapsed = startElapsed();
  setProgress('voiceBar', 'voiceProgress', 5, $('voiceStatus'), 'قاعد نبعث النص للسيرفر…');
  const tick = setInterval(() => {
    const s = elapsed();
    // Voicebox on CPU takes ~80s for ~7s of audio: stage by elapsed time,
    // capped at 95% so the bar never claims "done" before the answer.
    const pct = Math.min(95, 5 + Math.round((s / 90) * 90));
    const stage = s < 3 ? 'قاعد نبعث النص للسيرفر…' : `السيرفر قاعد يولّد الصوت… (${s} ثانية)`;
    setProgress('voiceBar', 'voiceProgress', pct, $('voiceStatus'), stage);
  }, 1000);
  try {
    const res = await invoke('generate_voice', {
      args: { model: state.selectedModel, voice: state.selectedVoice, text },
    });
    clearInterval(tick);
    setProgress('voiceBar', 'voiceProgress', 100, $('voiceStatus'), `تم ✓ — الصوت تولّد في ${elapsed()} ثانية. اسمع المقطع.`);
    const audio = $('audioPreview');
    audio.src = 'data:audio/wav;base64,' + res.audio_base64;
    audio.style.display = 'block';
    $('voiceFile').textContent = 'تحفظ في: ' + res.path + ` (${Math.round(res.size_bytes / 1024)} KB)`;
  } catch (e) {
    clearInterval(tick);
    hideProgress('voiceProgress');
    $('voiceStatus').textContent = 'فشل التوليد: ' + e;
  }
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
  $('exportStage').textContent = '';
  btn.disabled = true;
  const elapsed = startElapsed();
  try {
    const started = await invoke('export_promo', {
      text: $('darjaText').value.trim(),
      voice: state.selectedVoice || '',
      model: state.selectedModel,
      media: state.selectedMedia || '',
    });
    log.textContent = 'بدأ التصدير… job ' + started.job_id + '\n';
    setProgress('exportBar', 'exportProgress', 5, $('exportStage'), 'بدا التصدير…');
    exportTimer = setInterval(async () => {
      try {
        const st = await invoke('export_status');
        log.textContent = st.log_tail || '(ما فماش سجل بعد)';
        log.scrollTop = log.scrollHeight;
        const stage = exportStageFromLog(st.log_tail || '');
        if (st.running) {
          setProgress('exportBar', 'exportProgress', stage.pct, $('exportStage'),
            stage.text + ` (${elapsed()} ثانية)`);
        } else {
          clearInterval(exportTimer);
          btn.disabled = false;
          if (st.output_file) {
            setProgress('exportBar', 'exportProgress', 100, $('exportStage'),
              `تم ✓ — الفيديو جاهز في ${elapsed()} ثانية.`);
            result.textContent = 'تم ✓ — الفيديو: ' + st.output_file;
          } else {
            hideProgress('exportProgress');
            $('exportStage').textContent = '';
            result.textContent = 'التصدير وقف (code ' + st.exit_code + ') — شوف السجل فوق.';
          }
        }
      } catch (e) { clearInterval(exportTimer); btn.disabled = false; hideProgress('exportProgress'); result.textContent = 'خطأ في المتابعة: ' + e; }
    }, 2000);
  } catch (e) {
    btn.disabled = false;
    hideProgress('exportProgress');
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

  // Pre-flight: show exactly what is present / missing before the user
  // starts, with an action button per missing item. The app never hard-fails
  // on a missing dependency — it lists it and disables Export with a reason.
  // "Voicebox server" is soft (the app can start it); the rest block export.
  try {
    const pf = await invoke('preflight');
    const list = $('preflightList');
    list.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'pf-head';
    const serverDown = pf.checks.some((c) => c.label === 'Voicebox server' && !c.ok);
    head.textContent = pf.ready
      ? (serverDown ? 'فحص الجاهزية: كل شي جاهز ✓ — السيرفر واقف، اضغط «تشغيل» فوق' : 'فحص الجاهزية: كل شي جاهز ✓')
      : 'فحص الجاهزية: حاجات ناقصة — التصدير موقوف حتى تتثبّت';
    list.appendChild(head);
    pf.checks.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'pf-row' + (c.ok ? ' ok' : ' bad');
      const icon = document.createElement('span');
      icon.className = 'pf-icon';
      icon.textContent = c.ok ? '✓' : '✗';
      const txt = document.createElement('span');
      txt.className = 'pf-text';
      txt.textContent = c.label + ' — ' + c.detail;
      row.appendChild(icon);
      row.appendChild(txt);
      if (!c.ok && c.action_label && c.action_target) {
        const b = document.createElement('button');
        b.className = 'btn small pf-btn';
        b.textContent = c.action_label;
        b.onclick = async () => {
          b.disabled = true;
          try { await invoke('open_path', { target: c.action_target }); }
          catch (e) { $('exportBlocked').textContent = 'ما نجمتش نفتح: ' + e; }
          b.disabled = false;
        };
        row.appendChild(b);
      }
      list.appendChild(row);
    });
    const blocked = pf.checks.filter((c) => !c.ok && c.label !== 'Voicebox server');
    if (blocked.length) {
      $('btnExport').disabled = true;
      $('exportBlocked').textContent = 'التصدير موقوف: ناقص ' + blocked.map((c) => c.label).join('، ') + ' — ثبّتهم من الأزرار فوق، ثم أعد فتح التطبيق.';
    } else {
      $('exportBlocked').textContent = '';
    }
  } catch (e) {
    $('preflightList').innerHTML = '<div class="pf-row bad"><span class="pf-icon">✗</span><span class="pf-text">ما نجمتش نفحّص الجاهزية: ' + e + '</span></div>';
  }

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

// ---------- Management tab (sud-ai modules, rebuilt for Bein216) ----------
// Local JSON only (Rust mgmt commands). No auto-send anywhere: links only.
// Commercial numbers stay "من عند HYDRA" until he supplies them.
const MGMT_MODULES = [
  { id: 'agents', label: '👥 الوكلاء' },
  { id: 'players', label: '🎮 اللاعبون' },
  { id: 'orders', label: '🧾 الطلبات' },
  { id: 'finance', label: '💰 المالية' },
  { id: 'offers', label: '🎁 العروض' },
  { id: 'catalog', label: '📖 الأسعار' },
  { id: 'support', label: '🕐 الدعم' },
  { id: 'tracking', label: '📍 التتبع' },
  { id: 'contact', label: '💬 التواصل' },
  { id: 'ops', label: '🗓️ العمليات' },
  { id: 'counters', label: '📊 العدادات' },
  { id: 'search', label: '🔍 بحث' },
  { id: 'rules', label: '⚠️ القواعد' },
  { id: 'files', label: '📁 الملفات' },
];
const mgmt = { loaded: false, current: null, agents: null, players: null, orders: null, finance: null, tracking: null, info: null };

function mel(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
function fmtDT(n) { return (typeof n === 'number' ? n : 0) + ' د.ت'; }
function fmtDate(ts) {
  try { return new Date(ts * 1000).toLocaleDateString('ar-TN'); } catch (e) { return String(ts); }
}
function fmtTime(ts) {
  try { return new Date(ts * 1000).toLocaleString('ar-TN'); } catch (e) { return String(ts); }
}
function noteLine(note) {
  if (!note) return null;
  return mel('p', 'hint gold', note);
}
function mfield(label, input) {
  const w = mel('div', 'field');
  w.appendChild(mel('label', '', label));
  w.appendChild(input);
  return w;
}
function minput(placeholder) {
  const i = document.createElement('input');
  i.type = 'text';
  i.placeholder = placeholder || '';
  return i;
}
function linkBtn(text, url) {
  const b = document.createElement('button');
  b.className = 'btn';
  b.textContent = text;
  b.onclick = async () => {
    try { await invoke('open_path', { target: url }); }
    catch (e) { b.textContent = 'ما نجمتش نفتح: ' + e; }
  };
  return b;
}

function switchTab(name) {
  $('tabStudio').style.display = name === 'studio' ? '' : 'none';
  $('tabMgmt').style.display = name === 'mgmt' ? '' : 'none';
  $('tabBtnStudio').classList.toggle('active', name === 'studio');
  $('tabBtnMgmt').classList.toggle('active', name === 'mgmt');
  if (name === 'mgmt' && !mgmt.loaded) { mgmt.loaded = true; initMgmt(); }
}

async function initMgmt() {
  const list = $('moduleList');
  list.innerHTML = '';
  MGMT_MODULES.forEach((m) => {
    const b = document.createElement('button');
    b.className = 'mod-btn';
    b.textContent = m.label;
    b.onclick = () => showModule(m.id);
    list.appendChild(b);
  });
  await renderCounterCards();
}

async function renderCounterCards() {
  const wrap = $('counterCards');
  try {
    const c = await invoke('counters');
    wrap.innerHTML = '';
    const cards = [
      ['صفحة فيسبوك', c.page_followers + ' متابع', 'الهدف: ' + c.target_fb_min.toLocaleString('en') + '–' + c.target_fb_max.toLocaleString('en')],
      ['إنستغرام', c.ig_followers + ' متابع', 'الهدف: ' + c.target_ig_min.toLocaleString('en') + '–' + c.target_ig_max.toLocaleString('en')],
      ['ثريدز', c.threads_followers + ' متابع', ''],
      ['القروب', c.group_members + ' عضو', ''],
      ['ماتشات التجربة', String(c.matches_total), 'بوسترات متحقق منها: ' + c.posters_verified],
      ['مبيعات الوكلاء / يوم', c.agent_sales_day == null ? 'من عند HYDRA' : fmtDT(c.agent_sales_day), 'الهدف: ' + fmtDT(c.target_agent_sales_day)],
    ];
    cards.forEach(([t, v, s]) => {
      const d = mel('div', 'counter');
      d.appendChild(mel('div', 'c-title', t));
      d.appendChild(mel('div', 'c-value', v));
      if (s) d.appendChild(mel('div', 'c-sub', s));
      wrap.appendChild(d);
    });
  } catch (e) {
    wrap.innerHTML = '';
    wrap.appendChild(mel('p', 'hint', 'ما نجمتش نجيب العدادات: ' + e));
  }
}

async function showModule(id) {
  mgmt.current = id;
  document.querySelectorAll('.mod-btn').forEach((b, i) => b.classList.toggle('active', MGMT_MODULES[i].id === id));
  const box = $('mgmtContent');
  box.innerHTML = '';
  box.appendChild(mel('h2', '', MGMT_MODULES.find((m) => m.id === id).label));
  const body = mel('div');
  box.appendChild(body);
  const R = {
    agents: renderAgents, players: renderPlayers, orders: renderOrders,
    finance: renderFinance, offers: renderOffers, catalog: renderCatalog,
    support: renderSupport, tracking: renderTracking, contact: renderContact,
    ops: renderOps, counters: renderCountersModule, search: renderSearch,
    rules: renderRules, files: renderFiles,
  };
  try { await R[id](body); } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
}

async function renderAgents(body) {
  const res = await invoke('agents_list');
  mgmt.agents = res.items;
  const n = noteLine(res.note);
  if (n) body.appendChild(n);
  const table = mel('table', 'tbl');
  const head = mel('tr');
  ['الوكيل', 'الولاية', 'الدفع', 'القنوات', 'الحالة', 'متحقق', ''].forEach((h) => head.appendChild(mel('th', '', h)));
  table.appendChild(head);
  res.items.forEach((a) => {
    const tr = mel('tr');
    tr.appendChild(mel('td', '', a.name));
    tr.appendChild(mel('td', '', a.governorate));
    tr.appendChild(mel('td', '', a.payments));
    tr.appendChild(mel('td', '', a.channels));
    const st = mel('td');
    st.appendChild(mel('span', 'badge ' + (a.status === 'active' ? 'ok' : 'frozen'), a.status === 'active' ? 'نشط' : 'مجمّد'));
    tr.appendChild(st);
    tr.appendChild(mel('td', '', a.verified || '—'));
    const act = mel('td');
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = a.status === 'active' ? 'جمّد' : 'فعّل';
    b.onclick = async () => {
      try {
        const r = await invoke('agent_set_status', { id: a.id, status: a.status === 'active' ? 'frozen' : 'active' });
        mgmt.agents = r.items;
        showModule('agents');
      } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
    };
    act.appendChild(b);
    tr.appendChild(act);
    table.appendChild(tr);
  });
  body.appendChild(table);
  body.appendChild(mel('p', 'hint', 'الأجور: 8% على الإيداعات / 2% على السحوبات / +2% override / الدفع كل أحد.'));
  const form = mel('div', 'form');
  form.appendChild(mel('h3', '', '➕ وكيل جديد'));
  const nameI = minput('الاسم');
  const govI = minput('الولاية'); govI.value = 'Nabeul';
  const payI = minput('الدفع (مثال: D17 / cash)');
  const chI = minput('القنوات (مثال: WhatsApp / Telegram)');
  const row = mel('div', 'row');
  row.appendChild(mfield('الاسم', nameI));
  row.appendChild(mfield('الولاية', govI));
  form.appendChild(row);
  const row2 = mel('div', 'row');
  row2.appendChild(mfield('الدفع', payI));
  row2.appendChild(mfield('القنوات', chI));
  form.appendChild(row2);
  const add = document.createElement('button');
  add.className = 'btn primary';
  add.textContent = 'إضافة الوكيل';
  add.onclick = async () => {
    try {
      const r = await invoke('agent_add', { agent: { id: '', name: nameI.value.trim(), governorate: govI.value.trim(), payments: payI.value.trim(), channels: chI.value.trim(), status: 'active', verified: '' } });
      mgmt.agents = r.items;
      showModule('agents');
    } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
  };
  form.appendChild(add);
  body.appendChild(form);
}

async function renderPlayers(body) {
  const res = await invoke('players_list');
  const agents = mgmt.agents || (await invoke('agents_list')).items;
  mgmt.players = res.items;
  mgmt.agents = agents;
  const n = noteLine(res.note);
  if (n) body.appendChild(n);
  body.appendChild(mel('p', 'hint', 'الإيداع عبر الوكيل فقط — الإيداع المباشر مازال تحت الإعداد. اللاعب يتربط بأقرب وكيل حسب الولاية.'));
  if (!res.items.length) body.appendChild(mel('p', 'hint', 'ما فماش لاعبين مسجلين بعد.'));
  res.items.forEach((p) => {
    const d = mel('div', 'item');
    const near = agents.find((a) => a.governorate === p.governorate && a.status === 'active');
    d.appendChild(mel('div', 'item-title', p.name + ' — ' + p.governorate));
    d.appendChild(mel('div', 'hint', 'الوكيل: ' + (p.agent || '—') + (near && near.name !== p.agent ? ' (الأقرب: ' + near.name + ')' : '') + (p.note ? ' — ' + p.note : '')));
    body.appendChild(d);
  });
  const form = mel('div', 'form');
  form.appendChild(mel('h3', '', '➕ لاعب جديد'));
  const nameI = minput('اسم اللاعب');
  const govI = minput('الولاية'); govI.value = 'Nabeul';
  const agentI = minput('الوكيل (اختياري)');
  const noteI = minput('ملاحظة (اختياري)');
  const row = mel('div', 'row');
  row.appendChild(mfield('الاسم', nameI));
  row.appendChild(mfield('الولاية', govI));
  form.appendChild(row);
  const row2 = mel('div', 'row');
  row2.appendChild(mfield('الوكيل', agentI));
  row2.appendChild(mfield('ملاحظة', noteI));
  form.appendChild(row2);
  const add = document.createElement('button');
  add.className = 'btn primary';
  add.textContent = 'إضافة اللاعب';
  add.onclick = async () => {
    try {
      const r = await invoke('player_add', { player: { id: '', name: nameI.value.trim(), governorate: govI.value.trim(), agent: agentI.value.trim(), note: noteI.value.trim() } });
      mgmt.players = r.items;
      showModule('players');
    } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
  };
  form.appendChild(add);
  body.appendChild(form);
}

async function renderOrders(body) {
  const res = await invoke('orders_list');
  mgmt.orders = res.items;
  const n = noteLine(res.note);
  if (n) body.appendChild(n);
  const prices = [
    ['Shop', '450 د.ت', 'إيداع أدنى 1,000 د.ت'],
    ['Admin', '400 د.ت', 'إيداع أدنى 3,000 د.ت'],
    ['Super Admin', '350 د.ت', 'إيداع أدنى 5,000 د.ت — الأكثر رواجاً'],
    ['Partner', 'شروط خاصة', ''],
    ['VIP', 'شروط خاصة', ''],
  ];
  const grid = mel('div', 'price-grid');
  prices.forEach(([k, p, s]) => {
    const d = mel('div', 'price-card');
    d.appendChild(mel('div', 'c-title', k));
    d.appendChild(mel('div', 'c-value', p));
    if (s) d.appendChild(mel('div', 'c-sub', s));
    grid.appendChild(d);
  });
  body.appendChild(grid);
  body.appendChild(mel('p', 'hint', 'بلا عمولة — المنصة Altenar.'));
  if (!res.items.length) body.appendChild(mel('p', 'hint', 'ما فماش طلبات بعد.'));
  res.items.forEach((o) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', o.kind + ' — ' + (o.price_tnd ? fmtDT(o.price_tnd) : 'شروط خاصة') + ' — ' + o.status));
    d.appendChild(mel('div', 'hint', 'الوكيل: ' + (o.agent || '—') + ' • ' + fmtDate(o.created_unix) + (o.note ? ' • ' + o.note : '')));
    body.appendChild(d);
  });
  const form = mel('div', 'form');
  form.appendChild(mel('h3', '', '➕ طلب حساب جديد'));
  const kindSel = document.createElement('select');
  ['Shop', 'Admin', 'Super Admin', 'Partner', 'VIP'].forEach((k) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = k;
    kindSel.appendChild(o);
  });
  const agentI = minput('الوكيل');
  const noteI = minput('ملاحظة (اختياري)');
  const row = mel('div', 'row');
  row.appendChild(mfield('نوع الحساب', kindSel));
  row.appendChild(mfield('الوكيل', agentI));
  form.appendChild(row);
  form.appendChild(mfield('ملاحظة', noteI));
  const add = document.createElement('button');
  add.className = 'btn primary';
  add.textContent = 'تسجيل الطلب';
  add.onclick = async () => {
    try {
      const r = await invoke('order_add', { kind: kindSel.value, agent: agentI.value.trim(), note: noteI.value.trim() });
      mgmt.orders = r.items;
      showModule('orders');
    } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
  };
  form.appendChild(add);
  body.appendChild(form);
}

async function renderFinance(body) {
  const res = await invoke('finance_list');
  const sum = await invoke('finance_summary');
  mgmt.finance = res.items;
  const n = noteLine(res.note);
  if (n) body.appendChild(n);
  body.appendChild(mel('p', 'hint', 'تسجيل يدوي فقط — التطبيق ما يعملش معاملات مالية حقيقية.'));
  const grid = mel('div', 'price-grid');
  [['إيداعات', fmtDT(sum.deposits)], ['سحوبات', fmtDT(sum.withdrawals)], ['كاشباك مسجّل', fmtDT(sum.cashback)], ['عمليات', String(sum.entries)]].forEach(([t, v]) => {
    const d = mel('div', 'price-card');
    d.appendChild(mel('div', 'c-title', t));
    d.appendChild(mel('div', 'c-value', v));
    grid.appendChild(d);
  });
  body.appendChild(grid);
  const jp = mel('div', 'form');
  jp.appendChild(mel('h3', '', '🎰 الجاكبوت — قراءة حية من bein216.com'));
  jp.appendChild(mel('p', 'hint', 'القراءة وقتية وموش محفوظة — ما فماش أرقام مخترعة.'));
  const jpOut = mel('p', 'hint', 'اضغط باش تقرا القيمة الحية.');
  const jpBtn = document.createElement('button');
  jpBtn.className = 'btn';
  jpBtn.textContent = 'اقرا الجاكبوت توة';
  jpBtn.onclick = async () => {
    jpBtn.disabled = true;
    jpOut.textContent = 'قاعد نقرا من الموقع…';
    try {
      const j = await invoke('jackpot_live');
      jpOut.textContent = 'Ultimate ' + fmtDT(j.ultimate) + ' • VIP ' + fmtDT(j.vip) + ' • Plus ' + fmtDT(j.plus) + ' • Basic ' + fmtDT(j.basic) + ' — ' + fmtTime(j.fetched_unix);
    } catch (e) { jpOut.textContent = 'ما نجمتش نقرا الجاكبوت: ' + e; }
    jpBtn.disabled = false;
  };
  jp.appendChild(jpBtn);
  jp.appendChild(jpOut);
  body.appendChild(jp);
  if (!res.items.length) body.appendChild(mel('p', 'hint', 'ما فماش عمليات مسجلة بعد.'));
  res.items.forEach((f) => {
    const d = mel('div', 'item');
    const kindAr = { deposit: 'إيداع', withdrawal: 'سحب', cashback: 'كاشباك' }[f.kind] || f.kind;
    d.appendChild(mel('div', 'item-title', kindAr + ' — ' + fmtDT(f.amount_tnd)));
    d.appendChild(mel('div', 'hint', 'الوكيل: ' + (f.agent || '—') + ' • ' + fmtDate(f.created_unix) + (f.note ? ' • ' + f.note : '')));
    body.appendChild(d);
  });
  const form = mel('div', 'form');
  form.appendChild(mel('h3', '', '➕ عملية جديدة'));
  const kindSel = document.createElement('select');
  [['deposit', 'إيداع'], ['withdrawal', 'سحب'], ['cashback', 'كاشباك']].forEach(([v, t]) => {
    const o = document.createElement('option');
    o.value = v; o.textContent = t;
    kindSel.appendChild(o);
  });
  const amtI = minput('المبلغ (د.ت)');
  const agentI = minput('الوكيل');
  const noteI = minput('ملاحظة (اختياري)');
  const row = mel('div', 'row');
  row.appendChild(mfield('النوع', kindSel));
  row.appendChild(mfield('المبلغ', amtI));
  form.appendChild(row);
  const row2 = mel('div', 'row');
  row2.appendChild(mfield('الوكيل', agentI));
  row2.appendChild(mfield('ملاحظة', noteI));
  form.appendChild(row2);
  const add = document.createElement('button');
  add.className = 'btn primary';
  add.textContent = 'تسجيل العملية';
  add.onclick = async () => {
    const amt = parseFloat(amtI.value);
    try {
      const r = await invoke('finance_add', { kind: kindSel.value, amount_tnd: amt, agent: agentI.value.trim(), note: noteI.value.trim() });
      mgmt.finance = r.items;
      showModule('finance');
    } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
  };
  form.appendChild(add);
  body.appendChild(form);
}

function renderOffers(body) {
  const items = [
    ['كاشباك يومي 10% على السلوتس', '10% من خسارتك الصافية في السلوتس ترجعلك غدوة تلقائياً. الخسائر في السلوتس برك هي اللي تتحسب — والكاشباك يتقيد تلقائياً اليوم اللي بعدو.'],
    ['الجاكبوت', 'جاكبوت الموقع — 4 مستويات (Ultimate / VIP / Plus / Basic). القيمة تتقرا حية من bein216.com وقت النشر فقط (شوف وحدة المالية).'],
  ];
  items.forEach(([t, s]) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', t));
    d.appendChild(mel('div', 'hint', s));
    body.appendChild(d);
  });
}

function renderCatalog(body) {
  const rows = [
    ['Shop', '450 د.ت', '1,000 د.ت'],
    ['Admin', '400 د.ت', '3,000 د.ت'],
    ['Super Admin', '350 د.ت', '5,000 د.ت'],
    ['Partner', 'شروط خاصة', '—'],
    ['Owner VIP', 'شروط خاصة', '—'],
  ];
  const table = mel('table', 'tbl');
  const head = mel('tr');
  ['الحساب', 'السعر', 'الإيداع الأدنى'].forEach((h) => head.appendChild(mel('th', '', h)));
  table.appendChild(head);
  rows.forEach(([a, b, c]) => {
    const tr = mel('tr');
    tr.appendChild(mel('td', '', a));
    tr.appendChild(mel('td', '', b));
    tr.appendChild(mel('td', '', c));
    table.appendChild(tr);
  });
  body.appendChild(table);
  body.appendChild(mel('p', 'hint', 'بلا عمولة — المنصة Altenar. الدفع عبر الوكلاء فقط.'));
}

function renderSupport(body) {
  const d = mel('div', 'item');
  d.appendChild(mel('div', 'item-title', 'الدعم — HYDRA نفسه'));
  d.appendChild(mel('div', 'hint', 'الوقت: 12:00 – 05:00 • الرد أقل من ساعة • ما فماش إيميل دعم'));
  body.appendChild(d);
  body.appendChild(linkBtn('واتساب: +1 (332) 232-9469', 'https://wa.me/13322329469'));
  body.appendChild(linkBtn('تيليجرام: @DRHYDR4', 'https://t.me/DRHYDR4'));
  body.appendChild(mel('p', 'hint', 'روابط فقط — الإرسال يدوي من HYDRA، التطبيق ما يبعثش وحدو. واتساب عادي (موش Business).'));
}

async function renderTracking(body) {
  const res = await invoke('tracking_list');
  mgmt.tracking = res.items;
  const n = noteLine(res.note);
  if (n) body.appendChild(n);
  body.appendChild(mel('p', 'hint', 'حالة القنوات: فيسبوك — التوصيات موقوفة من 02/12 (في المراجعة)؛ إنستغرام — كان محظور ثم رجع يخدم 08/12؛ تيليجرام — يخدم؛ القروب — يخدم؛ ثريدز — يخدم؛ تيك توك — الحساب تسكّر 07/12.'));
  if (!res.items.length) body.appendChild(mel('p', 'hint', 'ما فماش حصص مسجلة بعد — زيد حصة النشر متاع اليوم.'));
  res.items.forEach((t) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', t.date + ' — حصة ' + t.slot));
    d.appendChild(mel('div', 'hint', 'بوسترات: ' + (t.posters || '—') + ' • الحالة: ' + (t.status || '—') + (t.note ? ' • ' + t.note : '')));
    body.appendChild(d);
  });
  const form = mel('div', 'form');
  form.appendChild(mel('h3', '', '➕ حصة نشر'));
  const dateI = minput('التاريخ (مثال: 2026-12-09)');
  const slotI = minput('الحصة (مثال: 19:00)');
  const postI = minput('البوسترات (مثال: 9/9)');
  const stI = minput('الحالة (مثال: منشور)');
  const noteI = minput('ملاحظة (اختياري)');
  const row = mel('div', 'row');
  row.appendChild(mfield('التاريخ', dateI));
  row.appendChild(mfield('الحصة', slotI));
  form.appendChild(row);
  const row2 = mel('div', 'row');
  row2.appendChild(mfield('البوسترات', postI));
  row2.appendChild(mfield('الحالة', stI));
  form.appendChild(row2);
  form.appendChild(mfield('ملاحظة', noteI));
  const add = document.createElement('button');
  add.className = 'btn primary';
  add.textContent = 'تسجيل الحصة';
  add.onclick = async () => {
    try {
      const r = await invoke('tracking_add', { entry: { id: '', date: dateI.value.trim(), slot: slotI.value.trim(), posters: postI.value.trim(), status: stI.value.trim(), note: noteI.value.trim() } });
      mgmt.tracking = r.items;
      showModule('tracking');
    } catch (e) { body.appendChild(mel('p', 'hint', 'خطأ: ' + e)); }
  };
  form.appendChild(add);
  body.appendChild(form);
}

async function renderContact(body) {
  const agents = mgmt.agents || (await invoke('agents_list')).items;
  mgmt.agents = agents;
  body.appendChild(mel('p', 'hint', 'روابط وقنوات تواصل فقط — بلا إرسال آلي.'));
  agents.forEach((a) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', a.name + ' — ' + a.governorate));
    d.appendChild(mel('div', 'hint', 'القنوات: ' + a.channels + ' • الدفع: ' + a.payments + ' • ' + (a.status === 'active' ? 'نشط' : 'مجمّد')));
    body.appendChild(d);
  });
  body.appendChild(linkBtn('واتساب الدعم: +1 (332) 232-9469', 'https://wa.me/13322329469'));
  body.appendChild(linkBtn('تيليجرام: @DRHYDR4', 'https://t.me/DRHYDR4'));
}

function renderOps(body) {
  body.appendChild(mel('p', 'hint', 'جدول النشر متاع التجربة (02–08 ديسمبر) — كمرجع. أي جدول جديد يتعمل بقرار HYDRA.'));
  const slots = [
    ['11:00', 'حصة الصباح'],
    ['13:30', 'حصة الظهر'],
    ['16:00', 'حصة العصر'],
    ['17:00', 'حصة المساء الأولى'],
    ['19:00', 'حصة المساء الرئيسية'],
  ];
  const table = mel('table', 'tbl');
  const head = mel('tr');
  ['الوقت', 'الحصة'].forEach((h) => head.appendChild(mel('th', '', h)));
  table.appendChild(head);
  slots.forEach(([a, b]) => {
    const tr = mel('tr');
    tr.appendChild(mel('td', '', a));
    tr.appendChild(mel('td', '', b));
    table.appendChild(tr);
  });
  body.appendChild(table);
  const d = mel('div', 'item');
  d.appendChild(mel('div', 'item-title', 'مهام اليوم'));
  d.appendChild(mel('div', 'hint', '• تذكير الكاشباك: كاشباك السلوتس يتقيد تلقائياً غدوة\n• التحقق من البوسترات قبل النشر (الأودز من bein216.com فقط)\n• قراءة الجاكبوت حية وقت النشر'));
  body.appendChild(d);
}

async function renderCountersModule(body) {
  const c = await invoke('counters');
  const rows = [
    ['تسجيلات', c.registrations == null ? 'من عند HYDRA' : String(c.registrations)],
    ['إيداعات (المجموع)', c.deposits_total == null ? 'من عند HYDRA' : fmtDT(c.deposits_total)],
    ['مبيعات الوكلاء / يوم', c.agent_sales_day == null ? 'من عند HYDRA' : fmtDT(c.agent_sales_day)],
    ['لاعبون نشطون', c.active_players == null ? 'من عند HYDRA' : String(c.active_players)],
    ['صفحة فيسبوك', c.page_followers + ' متابع (الهدف ' + c.target_fb_min.toLocaleString('en') + '–' + c.target_fb_max.toLocaleString('en') + ')'],
    ['إنستغرام', c.ig_followers + ' متابع (الهدف ' + c.target_ig_min.toLocaleString('en') + '–' + c.target_ig_max.toLocaleString('en') + ')'],
    ['ثريدز', c.threads_followers + ' متابع'],
    ['القروب', c.group_members + ' عضو'],
    ['ماتشات التجربة', String(c.matches_total)],
    ['بوسترات متحقق منها', String(c.posters_verified)],
  ];
  rows.forEach(([t, v]) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', t));
    d.appendChild(mel('div', 'hint', v));
    body.appendChild(d);
  });
  body.appendChild(mel('p', 'hint', 'الأرقام التجارية ما تتملاش إلا من HYDRA — التطبيق ما يخترعش أرقام.'));
}

async function renderSearch(body) {
  const a = mgmt.agents || (await invoke('agents_list')).items;
  const p = mgmt.players || (await invoke('players_list')).items;
  const o = mgmt.orders || (await invoke('orders_list')).items;
  mgmt.agents = a; mgmt.players = p; mgmt.orders = o;
  const q = minput('ابحث في الوكلاء / اللاعبين / الطلبات…');
  const out = mel('div');
  const run = () => {
    const s = q.value.trim().toLowerCase();
    out.innerHTML = '';
    if (!s) { out.appendChild(mel('p', 'hint', 'اكتب كلمة باش تبحث.')); return; }
    const hits = [];
    a.forEach((x) => { if ((x.name + ' ' + x.governorate + ' ' + x.payments).toLowerCase().includes(s)) hits.push('وكيل: ' + x.name + ' — ' + x.governorate + ' — ' + x.payments); });
    p.forEach((x) => { if ((x.name + ' ' + x.governorate + ' ' + x.agent).toLowerCase().includes(s)) hits.push('لاعب: ' + x.name + ' — ' + x.governorate + ' — وكيل: ' + (x.agent || '—')); });
    o.forEach((x) => { if ((x.kind + ' ' + x.agent + ' ' + x.status).toLowerCase().includes(s)) hits.push('طلب: ' + x.kind + ' — ' + (x.price_tnd ? fmtDT(x.price_tnd) : 'شروط خاصة') + ' — وكيل: ' + (x.agent || '—')); });
    if (!hits.length) out.appendChild(mel('p', 'hint', 'ما لقيتش حتى نتيجة.'));
    hits.forEach((h) => {
      const d = mel('div', 'item');
      d.appendChild(mel('div', 'hint', h));
      out.appendChild(d);
    });
  };
  q.oninput = run;
  body.appendChild(q);
  body.appendChild(out);
  run();
}

function renderRules(body) {
  const rules = [
    '18+ فقط — Bein216 للكبار برك، والعب بمسؤولية.',
    'الأودز من bein216.com فقط — عمرك ما تجيب أودز من 1xBet ولا من أي مصدر آخر.',
    'ما تخترعش أرقام — لا أودز، لا جاكبوت، لا أرباح، لا أسعار، لا أرقام تجارية.',
    'الجاكبوت يتقرا حي وقت النشر فقط.',
    'الإيداع المباشر موش حي — اللاعب يودّع عبر الوكيل برك، والمباشر مازال تحت الإعداد.',
    'ما تنشرش وعود مضمونة ("اربح أكيد") ولا ادعاءات ما تأكدتش.',
    'البوستر النهائي يجي من Gemini عبر HYDRA — كان إصلاح الأودز بالـPIL مسموح.',
    'الكاشباك: 10% على خسائر السلوتس برك، يتقيد غدوة تلقائياً.',
  ];
  rules.forEach((r) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'hint', '⚠️ ' + r));
    body.appendChild(d);
  });
}

async function renderFiles(body) {
  const info = mgmt.info || (await invoke('mgmt_info'));
  mgmt.info = info;
  body.appendChild(mel('p', 'hint', 'المسارات هاذي متاع الـVM (Linux). على الماك، المجلدات تكون في ~/workspace/bein216 — افتحها من Finder كان المسار موش موجود.'));
  const rows = [
    ['مجلد بيانات الإدارة (JSON)', info.mgmt_dir],
    ['مجلد البوسترات', info.posters_dir],
    ['مجلد التقارير', info.reports_dir],
    ['تقرير التجربة (02–08 ديسمبر)', info.trial_review],
    ['تقرير اليوم 8', info.day8_report],
  ];
  rows.forEach(([t, path]) => {
    const d = mel('div', 'item');
    d.appendChild(mel('div', 'item-title', t));
    d.appendChild(mel('div', 'hint', path));
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = 'فتح';
    b.onclick = async () => {
      try { await invoke('open_path', { target: path }); }
      catch (e) { b.textContent = 'ما نجمتش نفتح: ' + e; }
    };
    d.appendChild(b);
    body.appendChild(d);
  });
}

window.addEventListener('DOMContentLoaded', () => {
  $('tabBtnStudio').onclick = () => switchTab('studio');
  $('tabBtnMgmt').onclick = () => switchTab('mgmt');
});
