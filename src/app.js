/* Persona Forge — main app */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};
const SECTIONS = window.SECTIONS, FI = window.FIELD_INDEX;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ───────────── State ───────────── */
const DEFAULT_MAIN_GUIDANCE = 'Write a believable, specific persona that is fun to roleplay as. Give them clear wants, a few contradictions and plenty of hooks for interesting scenes with {{char}}. Prefer concrete, sensory details over generic adjectives, show personality through habits and choices, and keep every field consistent with the others and with the setting. Avoid clichés, purple prose and making the persona perfect.';
function blankState() {
  const checked = {};
  for (const id in FI) checked[id] = true;
  return {
    app: 'persona-forge', v: 1, id: uid(), fe: 'st', adult: false,
    values: {}, checked, custom: [],
    avatar: null, avatarCrop: 'portrait', imgPrompt: '',
    st: { title: '', position: 0, depth: 2, role: 0, lorebook: '', format: 'markdown', useMacro: false, includeSpicy: true, override: '', avatarFile: '' },
    mar: { comment: '', creator: '', version: '1.0', creatorNotes: '', tags: '', phonetic: '', convoName: '', nameColor: '', dialogueColor: '', boxColor: '', format: 'markdown', spicyTarget: 'personality', statsEnabled: false, bars: [] },
    guidance: { text: '', detail: 'standard', tone: '', spice: 'frank', remember: false, main: DEFAULT_MAIN_GUIDANCE },
    fieldGuide: {},
    sourceText: '', collapsed: {}, updatedAt: Date.now(),
    lore: { use: true, budget: 24000, items: [] },
  };
}
let S = blankState();

function mergeState(loaded) {
  const b = blankState();
  const s = Object.assign(b, loaded);
  s.st = Object.assign(blankState().st, loaded.st || {});
  s.mar = Object.assign(blankState().mar, loaded.mar || {});
  s.guidance = Object.assign(blankState().guidance, loaded.guidance || {});
  s.checked = Object.assign(blankState().checked, loaded.checked || {});
  s.values = Object.assign({}, loaded.values || {});
  s.fieldGuide = Object.assign({}, loaded.fieldGuide || {});
  s.custom = Array.isArray(loaded.custom) ? loaded.custom : [];
  s.collapsed = loaded.collapsed || {};
  s.lore = Object.assign(blankState().lore, loaded.lore || {});
  if (!Array.isArray(s.lore.items)) s.lore.items = [];
  return s;
}

/* ───────────── Settings ───────────── */
const DEFAULT_SETTINGS = {
  text: { base: '', key: '', model: '', temp: 0.9, max: 4096, json: 'off', sys: '' },
  image: { provider: 'openai', base: '', key: '', model: 'gpt-image-1', size: '1024x1536', steps: 28, style: '', neg: 'lowres, bad anatomy, bad hands, text, watermark', promptStyle: 'natural' },
  rememberKeys: true,
};
let CFG = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem('pf-settings') || '{}');
    CFG.text = Object.assign(CFG.text, raw.text || {});
    CFG.image = Object.assign(CFG.image, raw.image || {});
    CFG.rememberKeys = raw.v >= 2 ? !!raw.rememberKeys : true; // keys are saved locally by default (v2+)
    const sess = JSON.parse(sessionStorage.getItem('pf-keys') || '{}');
    if (!CFG.text.key && sess.text) CFG.text.key = sess.text;
    if (!CFG.image.key && sess.image) CFG.image.key = sess.image;
  } catch {}
}
function saveSettings() {
  const copy = Object.assign(JSON.parse(JSON.stringify(CFG)), { v: 2 });
  if (!CFG.rememberKeys) { copy.text.key = ''; copy.image.key = ''; }
  localStorage.setItem('pf-settings', JSON.stringify(copy));
  sessionStorage.setItem('pf-keys', JSON.stringify({ text: CFG.text.key, image: CFG.image.key }));
}

/* ───────────── IndexedDB (current + library) ───────────── */
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('persona-forge', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('lib', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(store, mode); const req = fn(t.objectStore(store)); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); }); };
  return {
    get: k => tx('kv', 'readonly', s => s.get(k)),
    set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)),
    libAll: () => tx('lib', 'readonly', s => s.getAll()),
    libPut: v => tx('lib', 'readwrite', s => s.put(v)),
    libDel: id => tx('lib', 'readwrite', s => s.delete(id)),
  };
})();
const autosave = debounce(() => { S.updatedAt = Date.now(); DB.set('current', S).catch(e => console.warn('autosave failed', e)); }, 500);

/* ───────────── UI helpers ───────────── */
function toast(msg, kind = '') {
  const t = el('div', { class: 'toast ' + kind, text: msg });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 9000 : 4000);
}
let abortCtl = null;
function busy(on, text = 'Generating…') {
  $('#busy').hidden = !on;
  $('#busyText').textContent = text;
  if (!on) abortCtl = null;
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const slug = s => (s || 'persona').normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'persona';
const isVisible = f => !f.fe || f.fe === S.fe;
const sectionOn = () => true;
const spicyFilled = () => SECTIONS.find(x => x.adult).fields.some(f => (S.values[f.id] || '').trim());

/* ───────────── Rendering ───────────── */
function renderAll() {
  $$('#feSwitch button').forEach(b => b.classList.toggle('on', b.dataset.fe === S.fe));
  renderSections();
  renderNav();
  renderAvatar();
  $('#imgPrompt').value = S.imgPrompt || '';
  $('#avatarCrop').value = S.avatarCrop || 'none';
  renderBanner();
  updatePreview();
}

function fieldInput(f, value, onInput) {
  const common = { placeholder: f.hint ? f.hint.charAt(0).toUpperCase() + f.hint.slice(1) : '', value: value || '', oninput: e => onInput(e.target.value) };
  if (f.type === 'text') return el('input', Object.assign({ type: 'text' }, common));
  const ta = el('textarea', Object.assign({ rows: f.type === 'long' ? 6 : 2 }, common));
  ta.value = value || '';
  return ta;
}

function renderSections() {
  const root = $('#sections');
  root.textContent = '';
  root.append(loreCard());
  for (const s of SECTIONS) {
    if (!sectionOn(s)) continue;
    const body = el('div', { class: 'secBody' + (S.collapsed[s.id] ? ' collapsed' : '') });
    for (const f of s.fields) body.append(renderField(f));
    root.append(sectionCard(s.id, s.icon + ' ' + s.title, s.desc, body, { gen: true, spicy: s.adult }));
  }
  // Custom fields
  const cbody = el('div', { class: 'secBody' + (S.collapsed.custom ? ' collapsed' : '') });
  S.custom.forEach((c, i) => cbody.append(renderCustom(c, i)));
  cbody.append(el('div', { class: 'field full' }, el('span'), el('div', {},
    el('button', { class: 'btn small', text: '+ Add custom field', onclick: () => { S.custom.push({ id: uid(), label: '', value: '', checked: true }); renderSections(); renderNav(); autosave(); } }),
    el('span', { class: 'muted', text: '  e.g. "Magic system", "Combat style", "Favourite foods". Generate fills the value from the label.' }))));
  root.append(sectionCard('custom', '✚ Custom Fields', 'Your own labelled fields. Included in the description.', cbody, { gen: true }));
  // Front-end settings
  root.append(S.fe === 'st' ? stSettingsCard() : marSettingsCard());
}

function sectionCard(id, title, desc, body, { gen, spicy, feOnly } = {}) {
  const all = el('input', { type: 'checkbox', title: 'Toggle all fields in this section' });
  const ids = sectionFieldIds(id);
  if (gen) {
    const vals = ids.map(isChecked);
    all.checked = vals.length > 0 && vals.every(Boolean);
    all.indeterminate = vals.some(Boolean) && !all.checked;
    all.addEventListener('change', () => { ids.forEach(k => setChecked(k, all.checked)); renderSections(); renderNav(); autosave(); });
  }
  const head = el('div', { class: 'secHead' },
    gen ? all : null,
    el('h2', { text: title }),
    el('span', { class: 'desc', text: desc }),
    el('div', { class: 'spacer' }),
    gen ? el('button', { class: 'btn small', title: 'Generate checked fields in this section. Shift+click for a guided prompt.', text: '✦ Section', onclick: e => onGenerateClick(e, id) }) : null,
    gen ? el('button', { class: 'btn small danger', text: 'Clear', title: 'Clear checked fields in this section', onclick: () => clearSection(id) }) : null,
    el('button', { class: 'btn small ghost', text: S.collapsed[id] ? '▸' : '▾', title: 'Collapse', onclick: () => { S.collapsed[id] = !S.collapsed[id]; renderSections(); autosave(); } }));
  return el('section', { class: 'section' + (spicy ? ' spicy' : '') + (feOnly ? ' feOnly' : ''), id: 'sec-' + id }, head, body);
}

const openGuides = new Set();
function renderField(f) {
  const wrap = el('div', { class: 'field' + (f.full || f.type === 'long' ? ' full' : '') + (isVisible(f) ? '' : ' hiddenFe') + (S.checked[f.id] ? '' : ' unchecked'), 'data-id': f.id });
  const cb = el('input', { type: 'checkbox', checked: !!S.checked[f.id], title: 'Generate this field', onchange: e => { setChecked(f.id, e.target.checked); wrap.classList.toggle('unchecked', !e.target.checked); renderNav(); refreshSectionBoxes(); autosave(); } });
  const g = () => (S.fieldGuide[f.id] || '').trim();
  const guideIn = el('input', { type: 'text', class: 'guideIn', value: S.fieldGuide[f.id] || '', placeholder: 'Guide the AI for this field, e.g. "make it tragic", "mention her older sister"',
    oninput: e => { S.fieldGuide[f.id] = e.target.value; guideBtn.classList.toggle('on', !!g()); if (g() && !S.checked[f.id]) { S.checked[f.id] = true; cb.checked = true; wrap.classList.remove('unchecked'); refreshSectionBoxes(); } changed(); } });
  guideIn.hidden = !g() && !openGuides.has(f.id);
  const guideBtn = el('button', { type: 'button', class: 'guideBtn' + (g() ? ' on' : ''), text: '✎ guide', title: 'Tell the AI how to write this field when it is generated',
    onclick: () => { const show = guideIn.hidden; guideIn.hidden = !show; show ? openGuides.add(f.id) : openGuides.delete(f.id); if (show) guideIn.focus(); } });
  const lab = el('div', { class: 'flabel' }, el('span', { text: f.label }), f.fe ? el('span', { class: 'tag', text: f.fe === 'marinara' ? 'Marinara' : 'ST' }) : null, el('span', { class: 'spacer' }), guideBtn);
  const input = fieldInput(f, S.values[f.id], v => { S.values[f.id] = v; changed(); });
  wrap.append(cb, el('div', { class: 'fbody' }, lab, input, guideIn));
  return wrap;
}

function renderCustom(c, i) {
  const row = el('div', { class: 'customRow', 'data-id': 'custom_' + c.id });
  row.append(
    el('input', { type: 'checkbox', checked: !!c.checked, title: 'Generate this field', onchange: e => { c.checked = e.target.checked; renderNav(); refreshSectionBoxes(); autosave(); } }),
    el('input', { type: 'text', placeholder: 'Label', value: c.label, oninput: e => { c.label = e.target.value; changed(); } }),
    (() => { const t = el('textarea', { rows: 2, placeholder: 'Value', oninput: e => { c.value = e.target.value; changed(); } }); t.value = c.value || ''; return t; })(),
    el('button', { class: 'btn small danger', text: '✕', title: 'Remove', onclick: () => { S.custom.splice(i, 1); renderSections(); renderNav(); changed(); } }));
  return row;
}

function labelled(label, input, extra) { return el('label', { class: 'lbl' }, label, input, extra || null); }
function bindInput(obj, key, attrs = {}, cast) {
  const i = el('input', Object.assign({ type: 'text', value: obj[key] ?? '' }, attrs));
  i.addEventListener('input', () => { obj[key] = cast ? cast(i.value) : i.value; changed(); });
  return i;
}
function bindSelect(obj, key, options, cast, after) {
  const s = el('select', {}, options.map(([v, t]) => el('option', { value: String(v), text: t })));
  s.value = String(obj[key]);
  s.addEventListener('change', () => { obj[key] = cast ? cast(s.value) : s.value; changed(); after && after(); });
  return s;
}
const FORMATS = [['markdown', 'Markdown headings and bullets'], ['plain', 'Plain "Label: value" lines'], ['brackets', 'Compact [brackets] (W++-like)']];

function stSettingsCard() {
  const st = S.st;
  const depthWrap = el('div', { class: 'grid2' },
    labelled('Depth', bindInput(st, 'depth', { type: 'number', min: 0 }, v => parseInt(v || '0', 10))),
    labelled('Role', bindSelect(st, 'role', window.ST_ROLES, v => +v)));
  depthWrap.hidden = st.position !== 4;
  const override = el('textarea', { rows: 6, placeholder: 'Optional. If filled, this text is exported instead of the compiled description.' });
  override.value = st.override || '';
  override.addEventListener('input', () => { st.override = override.value; changed(); });
  const body = el('div', { class: 'secBody' },
    el('div', {},
      labelled('Title (shown under the name in Persona Management)', bindInput(st, 'title')),
      labelled('Description position', bindSelect(st, 'position', window.ST_POSITIONS, v => +v, () => { depthWrap.hidden = st.position !== 4; })),
      depthWrap,
      labelled('Linked lorebook (World Info name, optional)', bindInput(st, 'lorebook')),
      labelled('Avatar file name (keeps backup JSON and PNG matched)', bindInput(st, 'avatarFile', { placeholder: stAvatarFile() }))),
    el('div', {},
      labelled('Description format', bindSelect(st, 'format', FORMATS)),
      el('label', { class: 'chk' }, (() => { const c = el('input', { type: 'checkbox', checked: st.useMacro }); c.onchange = () => { st.useMacro = c.checked; changed(); }; return c; })(), 'Replace the persona\'s name with {{user}} in the description'),
      el('label', { class: 'chk' }, (() => { const c = el('input', { type: 'checkbox', checked: st.includeSpicy }); c.onchange = () => { st.includeSpicy = c.checked; changed(); }; return c; })(), 'Include the Spicy / Intimate section in the description'),
      el('div', { class: 'row gap' }, el('button', { class: 'btn small', text: '✦ Rewrite as prose with AI', onclick: rewriteProse }), el('button', { class: 'btn small', text: 'Clear override', onclick: () => { st.override = ''; override.value = ''; changed(); } }))),
    el('div', { class: 'field full' }, el('span'), el('div', { class: 'fbody' }, el('div', { class: 'flabel', text: 'Description override' }), override)));
  return sectionCard('fe', '⚙ SillyTavern export settings', 'Persona Management options. Not generated.', body, { feOnly: true });
}

function marSettingsCard() {
  const m = S.mar;
  const bars = el('div');
  const drawBars = () => {
    bars.textContent = '';
    m.bars.forEach((b, i) => bars.append(el('div', { class: 'statRow' },
      bindInput(b, 'name', { placeholder: 'Stat name, e.g. Energy' }),
      bindInput(b, 'value', { type: 'number', title: 'Value' }, v => +v || 0),
      bindInput(b, 'max', { type: 'number', title: 'Max' }, v => +v || 1),
      bindInput(b, 'color', { type: 'color' }),
      el('button', { class: 'btn small danger', text: '✕', onclick: () => { m.bars.splice(i, 1); drawBars(); changed(); } }))));
  };
  drawBars();
  const colorInput = key => { const w = el('div', { class: 'row', style: 'gap:6px' }); const t = bindInput(m, key, { placeholder: '#ff88cc or a CSS gradient' }); const c = el('input', { type: 'color', style: 'width:44px;padding:2px;height:34px', value: /^#[0-9a-f]{6}$/i.test(m[key]) ? m[key] : '#c792ea' }); c.oninput = () => { m[key] = c.value; t.value = c.value; changed(); }; w.append(t, c); return w; };
  const body = el('div', { class: 'secBody' },
    el('div', {},
      labelled('Comment (shown under the name)', bindInput(m, 'comment')),
      labelled('Creator', bindInput(m, 'creator')),
      labelled('Version', bindInput(m, 'version')),
      labelled('Tags (comma-separated)', bindInput(m, 'tags')),
      labelled('Phonetic name (TTS pronunciation)', bindInput(m, 'phonetic')),
      labelled('Conversation display name', bindInput(m, 'convoName'))),
    el('div', {},
      labelled('Name colour', colorInput('nameColor')),
      labelled('Dialogue colour', colorInput('dialogueColor')),
      labelled('Chat box colour', colorInput('boxColor')),
      labelled('Field text format', bindSelect(m, 'format', FORMATS)),
      labelled('Spicy / Intimate section goes into', bindSelect(m, 'spicyTarget', [['personality', 'Personality'], ['description', 'Description'], ['omit', 'Leave it out']]))),
    el('div', { class: 'field full' }, el('span'), el('div', { class: 'fbody' },
      labelled('Creator notes (private, not sent to the model)', (() => { const t = el('textarea', { rows: 2 }); t.value = m.creatorNotes; t.oninput = () => { m.creatorNotes = t.value; changed(); }; return t; })()),
      el('label', { class: 'chk' }, (() => { const c = el('input', { type: 'checkbox', checked: m.statsEnabled }); c.onchange = () => { m.statsEnabled = c.checked; changed(); }; return c; })(), 'Persona status bars (tracker)'),
      bars,
      el('div', { class: 'row gap' }, el('button', { class: 'btn small', text: '+ Add stat bar', onclick: () => { m.bars.push({ name: '', value: 100, max: 100, color: '#6fd3a0' }); drawBars(); changed(); } }),
        el('button', { class: 'btn small', text: 'Add Satiety / Energy / Hygiene / Morale', onclick: () => { m.bars.push({ name: 'Satiety', value: 80, max: 100, color: '#f0a050' }, { name: 'Energy', value: 80, max: 100, color: '#60c0f0' }, { name: 'Hygiene', value: 80, max: 100, color: '#70d0a0' }, { name: 'Morale', value: 80, max: 100, color: '#e070c0' }); m.statsEnabled = true; renderSections(); changed(); } })))));
  return sectionCard('fe', '⚙ Marinara Engine export settings', 'Persona card metadata. Not generated.', body, { feOnly: true });
}

function sectionFieldIds(secId) {
  if (secId === 'custom') return S.custom.map(c => 'custom_' + c.id);
  const s = SECTIONS.find(x => x.id === secId);
  return s ? s.fields.filter(isVisible).map(f => f.id) : [];
}
function isChecked(key) { if (key.startsWith('custom_')) { const c = S.custom.find(c => 'custom_' + c.id === key); return !!(c && c.checked); } return !!S.checked[key]; }
function setChecked(key, v) { if (key.startsWith('custom_')) { const c = S.custom.find(c => 'custom_' + c.id === key); if (c) c.checked = v; } else S.checked[key] = v; }
function getVal(key) { if (key.startsWith('custom_')) { const c = S.custom.find(c => 'custom_' + c.id === key); return c ? c.value : ''; } return S.values[key] || ''; }
function setVal(key, v) { if (key.startsWith('custom_')) { const c = S.custom.find(c => 'custom_' + c.id === key); if (c) c.value = v; } else S.values[key] = v; }
function refreshSectionBoxes() {
  for (const sec of $$('#sections .section')) {
    const id = sec.id.slice(4); const cb = $('.secHead > input[type=checkbox]', sec); if (!cb) continue;
    const vals = sectionFieldIds(id).map(isChecked);
    cb.checked = vals.length > 0 && vals.every(Boolean); cb.indeterminate = vals.some(Boolean) && !cb.checked;
  }
}
function clearSection(id) {
  sectionFieldIds(id).filter(isChecked).forEach(k => setVal(k, ''));
  renderSections(); changed();
}

function renderNav() {
  const nav = $('#sidenav'); nav.textContent = '';
  const mk = (id, title, cls) => {
    const ids = sectionFieldIds(id);
    const filled = ids.filter(k => getVal(k).trim()).length;
    const checked = ids.filter(isChecked).length;
    return el('a', { href: '#sec-' + id, class: cls || '', title: `${filled} filled, ${checked} checked`, onclick: e => { e.preventDefault(); $('#sec-' + id)?.scrollIntoView({ behavior: 'smooth' }); } },
      title, el('span', { class: 'cnt', text: ids.length ? `${filled}/${ids.length}` : '' }));
  };
  nav.append(mk('lore', '📚 Lore context'));
  for (const s of SECTIONS) if (sectionOn(s)) nav.append(mk(s.id, s.icon + ' ' + s.title, s.adult ? 'spicy' : ''));
  nav.append(mk('custom', '✚ Custom'), mk('fe', S.fe === 'st' ? '⚙ ST settings' : '⚙ Marinara settings'));
}

function renderBanner() {
  const b = $('#importBanner');
  b.textContent = '';
  b.hidden = !S.sourceText;
  if (!S.sourceText) return;
  b.append(el('span', { text: `Imported text (${S.sourceText.length.toLocaleString()} characters) is waiting to be sorted into fields.` }),
    el('div', { class: 'spacer' }),
    el('button', { class: 'btn small primary', text: '✦ Sort into fields', title: 'Extract into empty fields without inventing', onclick: () => sortImported(false) }),
    el('button', { class: 'btn small', text: '✦ Sort and fill gaps', onclick: () => sortImported(true) }),
    el('button', { class: 'btn small', text: 'Put in custom field', onclick: () => { S.custom.push({ id: uid(), label: 'Imported description', value: S.sourceText, checked: false }); S.sourceText = ''; renderAll(); changed(); } }),
    el('button', { class: 'btn small ghost', text: 'Dismiss', onclick: () => { S.sourceText = ''; renderBanner(); changed(); } }));
}

const changed = () => { autosave(); updatePreviewSoon(); updateNavSoon(); };
const updateNavSoon = debounce(() => renderNav(), 300);

/* ───────────── Compile output ───────────── */
function filledFields(secId, { excludeSpecial = false, excludeName = false } = {}) {
  if (secId === 'custom') return S.custom.filter(c => c.label.trim() && (c.value || '').trim()).map(c => ({ label: c.label.trim(), value: c.value.trim(), type: 'area' }));
  const s = SECTIONS.find(x => x.id === secId);
  return s.fields.filter(f => isVisible(f) && (S.values[f.id] || '').trim() && !(excludeSpecial && f.special) && !(excludeName && f.id === 'name'))
    .map(f => ({ label: f.label.replace(/\s*\(.*\)$/, ''), value: S.values[f.id].trim(), type: f.type }));
}
function formatBlock(title, items, fmt) {
  if (!items.length) return '';
  if (fmt === 'brackets') {
    const inner = items.map(i => `${i.label}: ${i.value.replace(/\s*\n+\s*/g, ' ')}`).join('; ');
    return title ? `[${title}: ${inner}]` : `[${inner}]`;
  }
  if (fmt === 'plain') {
    const lines = items.map(i => i.type === 'long' || i.value.includes('\n') ? `${i.label}:\n${i.value}` : `${i.label}: ${i.value}`);
    return (title ? title + ':\n' : '') + lines.join('\n');
  }
  const lines = items.map(i => i.type === 'long' || i.value.includes('\n') ? `**${i.label}:**\n${i.value}` : `- **${i.label}:** ${i.value}`);
  return (title ? `## ${title}\n` : '') + lines.join('\n');
}
const SEC_TITLE = id => id === 'custom' ? 'Other' : SECTIONS.find(s => s.id === id).title;
function compile(secIds, fmt, { headers = true, excludeSpecial = false, excludeName = false } = {}) {
  return secIds.map(id => formatBlock(headers ? SEC_TITLE(id) : '', filledFields(id, { excludeSpecial, excludeName }), fmt)).filter(Boolean).join('\n\n');
}
function applyMacro(text) {
  const name = (S.values.name || '').trim();
  if (!S.st.useMacro || !name) return text;
  return text.replace(new RegExp(`(^|[^\\w])${esc(name)}(?=$|[^\\w])`, 'g'), '$1{{user}}');
}
function stDescription() {
  if (S.st.override.trim()) return S.st.override.trim();
  const ids = ['identity', 'appearance', 'personality'];
  if (S.st.includeSpicy) ids.push('spicy');
  ids.push('background', 'roleplay', 'custom');
  return applyMacro(compile(ids, S.st.format));
}
const splitList = s => (s || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
function marinaraData() {
  const m = S.mar, fmt = m.format, v = k => (S.values[k] || '').trim();
  const spicy = m.spicyTarget !== 'omit' ? compile(['spicy'], fmt) : '';
  const desc = [compile(['identity'], fmt, { headers: false, excludeSpecial: true, excludeName: true }), compile(['custom'], fmt)];
  if (spicy && m.spicyTarget === 'description') desc.push(spicy);
  const pers = [compile(['personality'], fmt, { headers: false })];
  if (spicy && m.spicyTarget === 'personality') pers.push(spicy);
  const d = {
    name: v('name') || 'Unnamed Persona',
    comment: m.comment, creator: m.creator, personaVersion: m.version, creatorNotes: m.creatorNotes,
    summary: v('tagline'),
    description: desc.filter(Boolean).join('\n\n'),
    personality: pers.filter(Boolean).join('\n\n'),
    appearance: compile(['appearance'], fmt, { headers: false, excludeSpecial: true }),
    backstory: compile(['background'], fmt, { headers: false }),
    scenario: compile(['roleplay'], fmt, { headers: false, excludeSpecial: true }),
    mes_example: v('mes_example'),
    publicFace: v('publicFace'),
    aboutMe: v('aboutMe'),
    imageAppearanceEnabled: !!v('imageAppearance'),
    imageAppearance: v('imageAppearance'),
    tags: splitList(m.tags),
    nameAliases: splitList(v('aliases')),
    savedStatusOptions: splitList(v('statusOptions')),
  };
  if (m.phonetic.trim()) d.phoneticName = m.phonetic.trim();
  if (m.convoName.trim()) d.convoDisplayName = m.convoName.trim();
  for (const k of ['nameColor', 'dialogueColor', 'boxColor']) if (m[k].trim()) d[k] = m[k].trim();
  if (m.statsEnabled || m.bars.length) d.personaStats = { enabled: !!m.statsEnabled, bars: m.bars.filter(b => b.name.trim()).map(b => ({ name: b.name.trim(), value: +b.value || 0, max: Math.max(1, +b.max || 100), color: b.color || '#6fd3a0' })) };
  return d;
}
function stAvatarFile() { return (S.st.avatarFile || '').trim() || `${slug(S.values.name)}_${S.id.slice(0, 6)}.png`; }
function stBackup() {
  const file = stAvatarFile();
  return {
    personas: { [file]: (S.values.name || '').trim() || 'Unnamed Persona' },
    persona_descriptions: { [file]: { description: stDescription(), position: S.st.position, depth: S.st.depth, role: S.st.role, lorebook: S.st.lorebook, title: S.st.title, connections: [] } },
  };
}

let previewTab = 'text';
function updatePreview() {
  const tabs = $('#previewTabs'); tabs.textContent = '';
  for (const [k, t] of [['text', 'Text'], ['json', 'Export JSON']]) tabs.append(el('button', { class: previewTab === k ? 'on' : '', text: t, onclick: () => { previewTab = k; updatePreview(); } }));
  $('#preview').textContent = previewText();
}
function previewText() {
  if (S.fe === 'st') {
    if (previewTab === 'json') return JSON.stringify(stBackup(), null, 2);
    return `Name: ${S.values.name || ''}\n${S.st.title ? 'Title: ' + S.st.title + '\n' : ''}\n${stDescription()}`;
  }
  const d = marinaraData();
  if (previewTab === 'json') return JSON.stringify({ type: 'marinara_persona', version: 1, exportedAt: '…', data: Object.assign({}, d, S.avatar ? { avatar: '(data URL)' } : {}) }, null, 2);
  return ['name', 'summary', 'description', 'personality', 'appearance', 'backstory', 'scenario', 'mes_example', 'aboutMe', 'publicFace', 'imageAppearance']
    .filter(k => d[k]).map(k => `═══ ${k} ═══\n${d[k]}`).join('\n\n');
}
const updatePreviewSoon = debounce(updatePreview, 250);

/* ───────────── LLM ───────────── */
function trimBase(u) { return (u || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, ''); }
async function chat(messages, { maxTokens, temperature, json } = {}) {
  const t = CFG.text;
  if (!t.base) { openSettings('text'); throw new Error('Set a text API base URL first.'); }
  const headers = { 'Content-Type': 'application/json' };
  if (t.key) headers.Authorization = 'Bearer ' + t.key;
  if (/openrouter\.ai/.test(t.base)) { headers['HTTP-Referer'] = location.origin === 'null' ? 'https://localhost' : location.origin; headers['X-Title'] = 'Persona Forge'; }
  if (/anthropic\.com/.test(t.base)) { headers['x-api-key'] = t.key; headers['anthropic-version'] = '2023-06-01'; headers['anthropic-dangerous-direct-browser-access'] = 'true'; }
  const body = { model: t.model || undefined, messages, temperature: temperature ?? +t.temp, max_tokens: maxTokens || +t.max || 4096 };
  if (json && t.json === 'on') body.response_format = { type: 'json_object' };
  let res;
  try {
    res = await fetch(trimBase(t.base) + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: abortCtl?.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(`Could not reach ${t.base}. Check the URL, and that the server allows browser requests (CORS). ${e.message}`);
  }
  const txt = await res.text();
  if (!res.ok) throw new Error(`API error ${res.status}: ${txt.slice(0, 400)}`);
  let data; try { data = JSON.parse(txt); } catch { throw new Error('API returned non-JSON: ' + txt.slice(0, 200)); }
  if (data.error) throw new Error('API error: ' + (data.error.message || JSON.stringify(data.error)));
  const ch = data.choices && data.choices[0];
  const out = ch && (ch.message?.content ?? ch.text);
  if (out == null || out === '') throw new Error('The model returned an empty reply' + (ch?.finish_reason ? ` (finish_reason: ${ch.finish_reason})` : '') + '. Try a higher max tokens value.');
  if (ch.finish_reason === 'length') console.warn('Reply was cut off at max tokens');
  return { text: Array.isArray(out) ? out.map(p => p.text || '').join('') : String(out), finish: ch.finish_reason };
}

function extractJson(text) {
  let t = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1];
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0) throw new Error('No JSON object in the reply.');
  let body = b > a ? t.slice(a, b + 1) : t.slice(a);
  const tries = [body, body.replace(/,\s*([}\]])/g, '$1')];
  // Repair a truncated object: close an open string and the object
  tries.push(body.replace(/,\s*"[^"]*"?\s*:?\s*"?[^"]*$/, '') + '}');
  for (const c of tries) { try { return JSON.parse(c); } catch {} }
  throw new Error('Could not parse the model\'s JSON. Try again, lower temperature, or turn on JSON mode in settings.');
}

const LEN = { text: 'a short phrase', area: '1-3 sentences', long: '2-4 paragraphs' };
const DETAIL = { brief: 'Keep every value concise.', standard: 'Use a natural amount of detail.', rich: 'Be rich, specific and evocative; favour concrete details over generic adjectives.' };
const SPICE = { suggestive: 'Keep intimate fields suggestive and non-graphic.', frank: 'Write intimate fields frankly and specifically, without graphic prose.', explicit: 'Intimate fields may be explicit and anatomically frank.' };

function targetDefs(scope) {
  const out = [];
  for (const s of SECTIONS) {
    if (!sectionOn(s) || (scope && scope !== 'all' && scope !== s.id)) continue;
    for (const f of s.fields) if (isVisible(f) && S.checked[f.id]) out.push({ key: f.id, label: f.label, hint: f.hint, type: f.type, section: s.id, adult: !!s.adult });
  }
  if (!scope || scope === 'all' || scope === 'custom') for (const c of S.custom) if (c.checked && c.label.trim()) out.push({ key: 'custom_' + c.id, label: c.label.trim(), hint: 'custom field', type: 'area', section: 'custom' });
  return out;
}
function contextBlock(excludeKeys) {
  const parts = [];
  for (const s of SECTIONS) {
    if (!sectionOn(s)) continue;
    const items = s.fields.filter(f => isVisible(f) && !excludeKeys.has(f.id) && (S.values[f.id] || '').trim()).map(f => `${f.label}: ${S.values[f.id].trim()}`);
    if (items.length) parts.push(`[${s.title}]\n` + items.join('\n'));
  }
  const cust = S.custom.filter(c => !excludeKeys.has('custom_' + c.id) && c.label.trim() && (c.value || '').trim()).map(c => `${c.label}: ${c.value.trim()}`);
  if (cust.length) parts.push('[Custom]\n' + cust.join('\n'));
  return parts.join('\n\n');
}
function adultAgeProblem() {
  const a = (S.values.age || '').trim();
  if (!a) return null;
  const n = parseInt(a.match(/\d+/)?.[0] || '', 10);
  if (!isNaN(n) && n < 18) return `Age is "${a}". The Spicy / Intimate section is only for adult personas (18+).`;
  if (/\b(child|kid|teen|minor|underage|loli|shota)\b/i.test(a)) return 'The Spicy / Intimate section is only for adult personas (18+).';
  return null;
}

function buildMessages(batch, allTargetKeys, guided, extract) {
  const g = guided || (S.guidance.remember ? S.guidance : null);
  const hasAdult = batch.some(t => t.adult);
  const sys = [
    'You are an expert character writer who builds USER PERSONAS for AI roleplay front-ends such as SillyTavern and Marinara Engine.',
    'A user persona is the character the human player embodies. The AI roleplay partner is referred to as {{char}}; the persona can be referred to as {{user}} only inside example dialogue.',
  ];
  if (S.lore.use && loreCharName()) sys.push(`In this setup {{char}} is ${loreCharName()} (from the lore below). Keep writing "{{char}}" as the placeholder in field values.`);
  sys.push(
    'Write in third person (except where a field asks for first person), present tense, with concrete, vivid, internally consistent details. Avoid clichés and filler.',
    'Every value must be a plain string (no nested objects or arrays). Do not repeat the field label inside the value.',
    'Reply with ONE JSON object and nothing else: no markdown fences, no commentary.',
  );
  if (hasAdult || spicyFilled()) sys.push('This persona is a fictional adult aged 18 or older; any age you write must be 18+. Intimate fields describe consensual adult preferences for fiction. ' + SPICE[(g && g.spice) || 'frank']);
  if (CFG.text.sys.trim()) sys.push(CFG.text.sys.trim());
  const ctx = contextBlock(new Set(allTargetKeys));
  const drafts = batch.filter(t => getVal(t.key).trim()).map(t => `- ${t.key}: ${getVal(t.key).trim()}`);
  const fg = k => ((S.fieldGuide || {})[k] || '').trim();
  const list = batch.map(t => `- "${t.key}" — ${t.label}${t.hint && t.hint !== t.label.toLowerCase() ? ` (${t.hint})` : ''}; length: ${LEN[t.type] || LEN.area}${fg(t.key) ? `; USER'S GUIDANCE FOR THIS FIELD (follow it): ${fg(t.key)}` : ''}`);
  let user = '';
  if (S.sourceText && extract != null) {
    user += `SOURCE TEXT (an existing persona/character description):\n"""\n${S.sourceText}\n"""\n\n`;
    user += extract ? 'Use the source text as the main reference. Where it says nothing about a field, invent something consistent with it.\n\n'
      : 'Extract information from the source text only. If the source text says nothing relevant for a field, return an empty string "" for it. Rephrase cleanly; do not invent.\n\n';
  }
  const lore = loreBlock();
  if (lore) user += `SETTING LORE (background only: the world and the character card(s) this persona will be played with. Make the persona fit this setting: plausible names, species, places, factions, occupations, history and a believable connection to {{char}}. Do not copy {{char}}'s own traits, backstory or role onto the persona, and do not contradict the lore):\n"""\n${lore}\n"""\n\n`;
  if (ctx) user += `ESTABLISHED FACTS (keep consistent, do not contradict):\n${ctx}\n\n`;
  if (drafts.length) user += `ROUGH NOTES for some fields you are writing (expand and refine them, keep their intent):\n${drafts.join('\n')}\n\n`;
  const main = ((g && g.main != null ? g.main : S.guidance.main) || '').trim();
  if (main) user += `WRITING GUIDANCE (applies to everything you write):\n${main}\n\n`;
  if (g && g.text && g.text.trim()) user += `THE USER'S DIRECTION for this persona:\n${g.text.trim()}\n\n`;
  if (g && g.tone) user += `Tone: ${g.tone}.\n`;
  user += DETAIL[(g && g.detail) || 'standard'] + '\n';
  if (S.fe === 'marinara') user += 'Target front-end: Marinara Engine.\n'; else user += 'Target front-end: SillyTavern.\n';
  if (!ctx && !(g && g.text) && !S.sourceText && !lore) user += 'No details are established yet: invent an original, interesting persona.\n';
  user += `\nFILL THESE FIELDS:\n${list.join('\n')}\n\nReturn a JSON object with exactly these keys: ${JSON.stringify(batch.map(t => t.key))}`;
  return [{ role: 'system', content: sys.join('\n') }, { role: 'user', content: user }];
}

function planBatches(targets) {
  if (targets.length <= 22) return [targets];
  const by = new Map();
  for (const t of targets) { if (!by.has(t.section)) by.set(t.section, []); by.get(t.section).push(t); }
  const out = [];
  for (const arr of by.values()) {
    const last = out[out.length - 1];
    if (last && last.length + arr.length <= 16) last.push(...arr); else out.push([...arr]);
  }
  return out;
}

async function runGenerate(scope, guided, extract = null) {
  let targets = targetDefs(scope);
  if (extract != null) targets = targets.filter(t => !getVal(t.key).trim());
  if (!targets.length) { toast(extract != null ? 'No empty checked fields to fill.' : 'Nothing is checked to generate.', 'err'); return; }
  if (targets.some(t => t.adult)) { const p = adultAgeProblem(); if (p) { toast(p, 'err'); return; } }
  abortCtl = new AbortController();
  const allKeys = targets.map(t => t.key);
  const batches = planBatches(targets);
  let done = 0;
  try {
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      const secs = [...new Set(b.map(t => SEC_TITLE(t.section)))].join(', ');
      busy(true, batches.length > 1 ? `Generating ${secs} (${i + 1}/${batches.length})…` : `Generating ${b.length} field${b.length > 1 ? 's' : ''}…`);
      const remaining = new Set(batches.slice(i).flat().map(t => t.key));
      const msgs = buildMessages(b, [...remaining], guided, extract);
      const { text, finish } = await chat(msgs, { json: true });
      const obj = extractJson(text);
      for (const t of b) {
        let v = obj[t.key];
        if (v == null) continue;
        if (Array.isArray(v)) v = v.join(t.type === 'text' ? ', ' : '\n');
        else if (typeof v === 'object') v = Object.entries(v).map(([k, x]) => `${k}: ${x}`).join('\n');
        v = String(v).trim();
        if (extract === false && !v) continue;
        setVal(t.key, v); done++;
      }
      if (spicyFilled() && adultAgeProblem()) { S.values.age = ''; toast('The model returned an age under 18. Age was cleared; set an adult age.', 'err'); }
      if (finish === 'length') toast('A reply was cut off at the max tokens limit; some fields may be missing.', 'err');
      renderSections(); flash(b.map(t => t.key));
    }
    if (extract != null && done) { S.sourceText = ''; }
    toast(`Filled ${done} field${done === 1 ? '' : 's'}.`, 'ok');
  } catch (e) {
    if (e.name === 'AbortError') toast('Cancelled.'); else { console.error(e); toast(e.message, 'err'); }
  } finally {
    busy(false); renderAll(); changed();
  }
}
function flash(keys) {
  for (const k of keys) { const n = $(`[data-id="${k}"]`); if (n) { n.classList.add('justGen'); setTimeout(() => n.classList.remove('justGen'), 1300); } }
}

let pendingScope = 'all';
function onGenerateClick(e, scope = 'all') {
  if (e.shiftKey) openGuided(scope); else runGenerate(scope, null);
}
function openGuided(scope) {
  pendingScope = scope;
  const n = targetDefs(scope).length;
  $('#guidedScope').textContent = `${n} checked field${n === 1 ? '' : 's'} ${scope === 'all' ? 'across all sections' : 'in ' + SEC_TITLE(scope)} will be generated. Unchecked fields with text are kept as fixed facts.`;
  $('#guidedText').value = S.guidance.text || '';
  $('#guidedMain').value = S.guidance.main || '';
  $('#guidedDetail').value = S.guidance.detail; $('#guidedTone').value = S.guidance.tone; $('#guidedSpice').value = S.guidance.spice;
  $('#guidedRemember').checked = S.guidance.remember;
  $('#guidedLore').checked = S.lore.use;
  $('#guidedLoreInfo').textContent = S.lore.items.some(i => i.enabled) ? `(${S.lore.items.filter(i => i.enabled).map(i => i.name).join(', ')})` : '(none added yet)';
  $$('#dlgGuided .spicyOnly').forEach(x => x.hidden = false);
  $('#dlgGuided').showModal();
  setTimeout(() => $('#guidedText').focus(), 50);
}
$('#dlgGuided').addEventListener('close', () => {
  if ($('#dlgGuided').returnValue !== 'go') return;
  S.lore.use = $('#guidedLore').checked;
  Object.assign(S.guidance, { text: $('#guidedText').value, main: $('#guidedMain').value, detail: $('#guidedDetail').value, tone: $('#guidedTone').value, spice: $('#guidedSpice').value, remember: $('#guidedRemember').checked });
  autosave();
  runGenerate(pendingScope, S.guidance);
});
$('#guidedMainReset').addEventListener('click', () => { $('#guidedMain').value = DEFAULT_MAIN_GUIDANCE; });
$('#guidedText').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#dlgGuided').close('go'); } });

function sortImported(fillGaps) {
  for (const t of targetDefs('all')) if (!getVal(t.key).trim()) setChecked(t.key, true);
  runGenerate('all', null, fillGaps);
}

async function rewriteProse() {
  const base = compile(['identity', 'appearance', 'personality', ...(S.st.includeSpicy ? ['spicy'] : []), 'background', 'roleplay', 'custom'], 'plain');
  if (!base.trim()) { toast('Fill in some fields first.', 'err'); return; }
  abortCtl = new AbortController(); busy(true, 'Rewriting as prose…');
  try {
    const { text } = await chat([
      { role: 'system', content: 'You rewrite persona sheets into polished SillyTavern persona descriptions. Write flowing third-person prose in short themed paragraphs, keeping every fact. Refer to the persona by name' + (S.st.useMacro ? ' as {{user}}' : '') + '. Output only the description.' + (spicyFilled() ? ' The persona is a fictional adult (18+); keep intimate details frank but concise.' : '') },
      { role: 'user', content: base },
    ]);
    S.st.override = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    renderSections(); changed(); toast('Description override written. Clear it to go back to the compiled version.', 'ok');
  } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); } finally { busy(false); }
}

/* ───────────── Portrait ───────────── */
function renderAvatar() {
  const img = $('#avatarImg');
  img.hidden = !S.avatar; $('#avatarEmpty').hidden = !!S.avatar;
  if (S.avatar) img.src = S.avatar; else img.removeAttribute('src');
}
function fileToDataUrl(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); }); }
async function setAvatarFromFile(file) { S.avatar = await fileToDataUrl(file); renderAvatar(); changed(); renderWizard(); }
function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load image')); i.src = src; }); }

function appearancePrompt() {
  const v = k => (S.values[k] || '').trim();
  if (v('imageAppearance') && S.fe === 'marinara') return [CFG.image.style, v('imageAppearance')].filter(Boolean).join(', ');
  const who = [v('age') && /\d/.test(v('age')) ? `${v('age').match(/\d+/)[0]}-year-old` : v('age'), v('species'), v('gender')].filter(Boolean).join(' ');
  const bits = [CFG.image.style, 'portrait of ' + (who || 'a person'), v('build'), v('skin') && v('skin') + ' skin', v('hair') && v('hair') + ' hair', v('eyes') && v('eyes') + ' eyes', v('face'), v('marks'), v('outfit') || v('style'), v('accessories'), v('presence')];
  return bits.filter(Boolean).map(s => s.replace(/\s*\n+\s*/g, ' ').replace(/\.$/, '')).join(', ');
}
async function llmImagePrompt() {
  const app = compile(['identity', 'appearance'], 'plain');
  if (!app.trim()) { toast('Fill in identity or appearance first.', 'err'); return; }
  abortCtl = new AbortController(); busy(true, 'Writing image prompt…');
  try {
    const tags = CFG.image.promptStyle === 'tags';
    const { text } = await chat([
      { role: 'system', content: 'You write prompts for image generation models. Produce a single SFW character portrait prompt (head and shoulders or upper body) from the description. ' + (tags ? 'Use comma-separated Danbooru-style tags, most important first, about 30-50 tags.' : 'Use one dense natural-language paragraph of 60-110 words describing subject, features, clothing, expression, pose, lighting and background.') + ' The subject is an adult. Output only the prompt.' },
      { role: 'user', content: app + (CFG.image.style ? `\n\nStyle to apply: ${CFG.image.style}` : '') },
    ], { maxTokens: 600 });
    S.imgPrompt = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().replace(/^["']|["']$/g, '');
    $('#imgPrompt').value = S.imgPrompt; changed();
  } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); } finally { busy(false); }
}
async function generateImage() {
  const c = CFG.image;
  if (!c.base) { openSettings('image'); toast('Set an image API base URL first.', 'err'); return; }
  const prompt = (S.imgPrompt || '').trim() || appearancePrompt();
  if (!S.imgPrompt) { S.imgPrompt = prompt; $('#imgPrompt').value = prompt; }
  const [w, h] = (c.size || '1024x1024').split('x').map(n => parseInt(n, 10) || 1024);
  abortCtl = new AbortController(); busy(true, 'Generating portrait…');
  try {
    let dataUrl;
    if (c.provider === 'a1111') {
      const r = await fetch(trimBase(c.base) + '/sdapi/v1/txt2img', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abortCtl.signal,
        body: JSON.stringify({ prompt, negative_prompt: c.neg, steps: +c.steps || 28, width: w, height: h, cfg_scale: 6, sampler_name: 'Euler a' }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.images) throw new Error(`Image API error ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
      dataUrl = 'data:image/png;base64,' + j.images[0];
    } else {
      const key = c.key || CFG.text.key;
      const body = { model: c.model || undefined, prompt, n: 1, size: c.size || '1024x1024' };
      if (!/^gpt-image/i.test(c.model || '')) body.response_format = 'b64_json';
      const r = await fetch(trimBase(c.base) + '/images/generations', { method: 'POST', signal: abortCtl.signal, headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}), body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Image API error ${r.status}: ${(j.error && j.error.message) || JSON.stringify(j).slice(0, 300)}`);
      const d = j.data && j.data[0];
      if (d && d.b64_json) dataUrl = 'data:image/png;base64,' + d.b64_json;
      else if (d && d.url) {
        try { const b = await (await fetch(d.url)).blob(); dataUrl = await fileToDataUrl(b); }
        catch { throw new Error('The image was created but could not be downloaded from ' + d.url + ' (CORS). Open it, save it, and upload it.'); }
      } else throw new Error('No image in the API response.');
    }
    S.avatar = dataUrl; renderAvatar(); changed(); toast('Portrait generated.', 'ok');
  } catch (e) { if (e.name !== 'AbortError') toast(e.name === 'TypeError' ? `Could not reach ${c.base}. Check the URL and CORS (A1111 needs --api --cors-allow-origins=*).` : e.message, 'err'); }
  finally { busy(false); }
}

/** Avatar as PNG bytes (cropped); placeholder card if no avatar. */
async function avatarPngBytes() {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  if (S.avatar) {
    const img = await loadImage(S.avatar);
    let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
    const ratio = S.avatarCrop === 'square' ? 1 : S.avatarCrop === 'portrait' ? 2 / 3 : null;
    if (ratio) {
      if (sw / sh > ratio) { const nw = sh * ratio; sx = (sw - nw) / 2; sw = nw; } else { const nh = sw / ratio; sy = Math.max(0, (sh - nh) * 0.2); sh = nh; }
    }
    canvas.width = Math.round(sw); canvas.height = Math.round(sh);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  } else {
    canvas.width = 400; canvas.height = 600;
    const g = ctx.createLinearGradient(0, 0, 400, 600); g.addColorStop(0, '#3b2a6b'); g.addColorStop(1, '#a04b7a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 400, 600);
    const name = (S.values.name || '?').trim();
    const initials = name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 150px system-ui, sans-serif'; ctx.fillText(initials, 200, 270);
    ctx.font = '28px system-ui, sans-serif'; ctx.fillText(name.slice(0, 24), 200, 430);
  }
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

/* ───────────── Export ───────────── */
function charaCard() {
  const name = (S.values.name || '').trim() || 'Unnamed Persona';
  const desc = S.fe === 'marinara' ? [marinaraData().description, marinaraData().appearance, marinaraData().personality, marinaraData().backstory].filter(Boolean).join('\n\n') : stDescription();
  const data = {
    name, description: desc, personality: '', scenario: S.fe === 'marinara' ? marinaraData().scenario : '', first_mes: '', mes_example: S.values.mes_example || '',
    creator_notes: 'User persona made with Persona Forge. In SillyTavern: import as a character, then use "Convert to Persona".',
    system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: ['persona', ...splitList(S.mar.tags)],
    creator: S.mar.creator || '', character_version: S.mar.version || '', extensions: {},
  };
  return {
    v2: { spec: 'chara_card_v2', spec_version: '2.0', data, name, description: desc, personality: '', scenario: data.scenario, first_mes: '', mes_example: data.mes_example },
    v3: { spec: 'chara_card_v3', spec_version: '3.0', data: Object.assign({}, data, { group_only_greetings: [], creator_notes_multilingual: {}, source: [], assets: [] }) },
  };
}
function projectJson() { return Object.assign({}, S, { exportedAt: new Date().toISOString() }); }

async function personaPng() {
  const png = await avatarPngBytes();
  const card = charaCard();
  const proj = projectJson(); delete proj.avatar; // the PNG itself is the avatar
  return window.PNGMeta.writeText(png, {
    chara: window.PNGMeta.b64encodeUtf8(JSON.stringify(card.v2)),
    ccv3: window.PNGMeta.b64encodeUtf8(JSON.stringify(card.v3)),
    persona_forge: window.PNGMeta.b64encodeUtf8(JSON.stringify(proj)),
  });
}
async function avatarDataUrlForExport() { const b = await avatarPngBytes(); return fileToDataUrl(new Blob([b], { type: 'image/png' })); }

const EXPORTS = {
  st: [
    ['SillyTavern', [
      ['stBackup', 'Persona backup + avatar', 'Downloads .json and .png. Persona Management → Restore, then Change Persona Image with the PNG.'],
      ['stPng', 'Card PNG', 'Character → Import, then Convert to Persona. Also re-opens here with every field.'],
      ['stJson', 'Persona backup only (.json)', 'Restore in Persona Management. ST uses a default avatar until you change it.'],
    ]],
  ],
  marinara: [
    ['Marinara Engine', [
      ['marJson', 'Persona file (.json)', 'Personas → Import. Includes the avatar and every Marinara field.'],
      ['marPng', 'Avatar PNG with embedded data', 'Use as the persona image. Also re-opens here with every field.'],
    ]],
  ],
  common: [
    ['Other', [
      ['txt', 'Description as text (.txt)', 'Plain text to paste anywhere.'],
      ['project', 'Persona Forge project (.json)', 'Full backup of this form, including the portrait.'],
    ]],
  ],
};
function renderExportMenu() {
  const m = $('#exportMenu'); m.textContent = '';
  const other = S.fe === 'st' ? 'marinara' : 'st';
  const groups = [...EXPORTS[S.fe], ...EXPORTS.common, ...EXPORTS[other].map(([t, items]) => ['Also: ' + t, items])];
  for (const [title, items] of groups) {
    m.append(el('div', { class: 'mh', text: title }));
    for (const [k, t, d] of items) m.append(el('button', { onclick: () => { m.hidden = true; doExport(k); } }, t, el('small', { text: d })));
  }
}
async function doExport(kind) {
  const name = slug(S.values.name);
  try {
    if (!(S.values.name || '').trim()) toast('Tip: the persona has no name yet.', '');
    if (kind === 'stBackup' || kind === 'stJson') {
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      download(`personas_${name}_${stamp}.json`, JSON.stringify(stBackup(), null, 2), 'application/json');
      if (kind === 'stBackup') setTimeout(async () => download(stAvatarFile(), new Blob([await personaPng()], { type: 'image/png' })), 600);
    } else if (kind === 'stPng' || kind === 'marPng') {
      download(kind === 'stPng' ? `${name}.card.png` : `${name}.png`, new Blob([await personaPng()], { type: 'image/png' }));
    } else if (kind === 'marJson') {
      const data = marinaraData();
      data.avatar = S.avatar ? await avatarDataUrlForExport() : undefined;
      download(`${name}.marinara.json`, JSON.stringify({ type: 'marinara_persona', version: 1, exportedAt: new Date().toISOString(), data }, null, 2), 'application/json');
    } else if (kind === 'txt') {
      download(`${name}.txt`, S.fe === 'st' ? `${S.values.name || ''}\n\n${stDescription()}` : previewTextFor('text'), 'text/plain');
    } else if (kind === 'project') {
      download(`${name}.persona-forge.json`, JSON.stringify(projectJson(), null, 2), 'application/json');
    }
  } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'err'); }
}
function previewTextFor(tab) { const p = previewTab; previewTab = tab; const t = previewText(); previewTab = p; return t; }

/* ───────────── Import ───────────── */
function labelledSource(obj, keys) {
  return keys.filter(([k]) => typeof obj[k] === 'string' && obj[k].trim()).map(([k, l]) => `${l}:\n${obj[k].trim()}`).join('\n\n');
}
async function importFile(file) {
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    if (window.PNGMeta.isPng(buf)) return importPng(buf, file);
    if (/^image\//.test(file.type)) { await setAvatarFromFile(file); toast('Image set as portrait.', 'ok'); return; }
    const json = JSON.parse(new TextDecoder().decode(buf));
    await importJson(json);
  } catch (e) { console.error(e); toast('Import failed: ' + e.message, 'err'); }
}
async function importPng(buf, file) {
  const meta = window.PNGMeta.readText(buf);
  const dataUrl = await fileToDataUrl(new Blob([buf], { type: 'image/png' }));
  if (meta.persona_forge) {
    const proj = JSON.parse(window.PNGMeta.b64decodeUtf8(meta.persona_forge));
    S = mergeState(proj); S.avatar = dataUrl; S.avatarCrop = 'none';
    renderAll(); changed(); toast(`Loaded "${S.values.name || 'persona'}" with all fields.`, 'ok'); return;
  }
  const raw = meta.ccv3 || meta.chara;
  if (raw) {
    const card = JSON.parse(window.PNGMeta.b64decodeUtf8(raw));
    newPersona(false);
    loadCard(card); S.avatar = dataUrl; S.avatarCrop = 'none';
    renderAll(); changed(); toast('Character card imported. Sort the text into fields with the banner above.', 'ok'); return;
  }
  await setAvatarFromFile(file); toast('No persona data in that PNG, so it was set as the portrait.', 'ok');
}
function loadCard(card) {
  const d = card.data || card;
  S.values.name = d.name || d.char_name || '';
  if (d.mes_example) S.values.mes_example = d.mes_example;
  if (Array.isArray(d.tags)) S.mar.tags = d.tags.filter(t => t !== 'persona').join(', ');
  if (d.creator) S.mar.creator = d.creator;
  S.sourceText = labelledSource(d, [['description', 'Description'], ['char_persona', 'Description'], ['personality', 'Personality'], ['scenario', 'Scenario'], ['world_scenario', 'Scenario']]);
}
async function importJson(j) {
  if (j.app === 'persona-forge') { S = mergeState(j); renderAll(); changed(); toast(`Loaded "${S.values.name || 'persona'}".`, 'ok'); return; }
  if (j.type === 'marinara_persona' || (j.data && j.type && String(j.type).startsWith('marinara_'))) return importMarinara(j.data || {});
  if (j.personas && j.persona_descriptions) return importStBackup(j);
  if (j.spec || j.char_name || (j.data && j.data.name)) { newPersona(false); loadCard(j); renderAll(); changed(); toast('Character card imported.', 'ok'); return; }
  if (j.name && (j.description != null || j.personality != null || j.appearance != null)) return importMarinara(j);
  throw new Error('Unrecognised JSON. Supported: Persona Forge project, Marinara persona export, SillyTavern persona backup, character card.');
}
function importMarinara(d) {
  newPersona(false);
  S.fe = 'marinara';
  const v = S.values, m = S.mar;
  v.name = d.name || '';
  if (Array.isArray(d.nameAliases)) v.aliases = d.nameAliases.join(', ');
  for (const [src, dst] of [['summary', 'tagline'], ['mes_example', 'mes_example'], ['aboutMe', 'aboutMe'], ['publicFace', 'publicFace'], ['imageAppearance', 'imageAppearance']]) if (typeof d[src] === 'string') v[dst] = d[src];
  if (Array.isArray(d.savedStatusOptions)) v.statusOptions = d.savedStatusOptions.join(', ');
  for (const [src, dst] of [['comment', 'comment'], ['creator', 'creator'], ['personaVersion', 'version'], ['creatorNotes', 'creatorNotes'], ['phoneticName', 'phonetic'], ['convoDisplayName', 'convoName'], ['nameColor', 'nameColor'], ['dialogueColor', 'dialogueColor'], ['boxColor', 'boxColor']]) if (typeof d[src] === 'string') m[dst] = d[src];
  if (Array.isArray(d.tags)) m.tags = d.tags.join(', ');
  if (d.personaStats && Array.isArray(d.personaStats.bars)) { m.statsEnabled = !!d.personaStats.enabled; m.bars = d.personaStats.bars.map(b => ({ name: b.name || '', value: +b.value || 0, max: +b.max || 100, color: b.color || '#6fd3a0' })); }
  if (typeof d.avatar === 'string' && d.avatar.startsWith('data:image')) { S.avatar = d.avatar; S.avatarCrop = 'none'; }
  S.sourceText = labelledSource(d, [['description', 'Description'], ['personality', 'Personality'], ['appearance', 'Appearance'], ['backstory', 'Backstory'], ['scenario', 'Scenario']]);
  renderAll(); changed(); toast(`Imported Marinara persona "${v.name}".`, 'ok');
}
async function importStBackup(j) {
  const keys = Object.keys(j.personas);
  if (!keys.length) throw new Error('The backup has no personas.');
  const build = key => {
    const s = blankState(); const pd = j.persona_descriptions[key] || {};
    s.fe = 'st'; s.values.name = j.personas[key] || '';
    Object.assign(s.st, { title: pd.title || '', position: pd.position ?? 0, depth: pd.depth ?? 2, role: pd.role ?? 0, lorebook: pd.lorebook || '', avatarFile: key });
    s.sourceText = (pd.description || '').trim();
    return s;
  };
  if (keys.length > 1) {
    for (const k of keys.slice(1)) await DB.libPut(Object.assign(build(k), { id: uid() }));
    toast(`${keys.length} personas found. The first is open; the rest are in the Library.`, 'ok');
  } else toast(`Imported "${j.personas[keys[0]]}".`, 'ok');
  S = build(keys[0]); renderAll(); changed();
}

/* ───────────── Lore context (cards / lorebooks the AI reads, never loaded into the form) ───────────── */
const CARD_PARTS = [['description', 'Description', true], ['personality', 'Personality', true], ['scenario', 'Scenario', true], ['first_mes', 'First message', true], ['mes_example', 'Example dialogue', false], ['creator_notes', 'Creator notes', false], ['system_prompt', 'System prompt', false]];
const asArr = v => Array.isArray(v) ? v : typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean) : [];
function loreEntriesFrom(list) {
  const arr = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list) : [];
  return arr.filter(e => e && typeof e === 'object' && (e.content || '').trim()).map(e => ({
    id: uid(), title: e.comment || e.name || asArr(e.key ?? e.keys)[0] || 'Entry', keys: asArr(e.key ?? e.keys).join(', '),
    content: String(e.content).trim(), constant: !!e.constant, enabled: !(e.disable === true || e.enabled === false),
  }));
}
function loreFromCard(card, fallbackName) {
  const d = card.data && typeof card.data === 'object' && (card.data.name || card.data.description) ? card.data : card;
  const name = d.name || d.char_name || fallbackName || 'Character';
  const parts = {};
  for (const [k, , on] of CARD_PARTS) { const v = d[k] ?? (k === 'description' ? d.char_persona : k === 'scenario' ? d.world_scenario : k === 'first_mes' ? d.char_greeting : k === 'mes_example' ? d.example_dialogue : undefined); if (typeof v === 'string' && v.trim()) parts[k] = { text: v.trim(), on }; }
  const items = [{ id: uid(), kind: 'card', name, enabled: true, parts }];
  const book = d.character_book || (d.extensions && d.extensions.character_book);
  if (book && book.entries) { const entries = loreEntriesFrom(book.entries); if (entries.length) items.push({ id: uid(), kind: 'lorebook', name: book.name || `${name}'s lorebook`, enabled: true, entries }); }
  return items;
}
async function loreItemsFromFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const base = file.name.replace(/\.(png|json|txt|md)$/i, '').replace(/\.marinara$/i, '');
  if (window.PNGMeta.isPng(buf)) {
    const meta = window.PNGMeta.readText(buf);
    const raw = meta.ccv3 || meta.chara;
    if (!raw) throw new Error(`${file.name} has no character card data.`);
    return loreFromCard(JSON.parse(window.PNGMeta.b64decodeUtf8(raw)), base);
  }
  const text = new TextDecoder().decode(buf);
  let j; try { j = JSON.parse(text); } catch { return [{ id: uid(), kind: 'notes', name: file.name, enabled: true, text: text.trim() }]; }
  if (j.type === 'marinara_lorebook' && j.data) return [{ id: uid(), kind: 'lorebook', name: (j.data.lorebook && j.data.lorebook.name) || base, enabled: true, entries: loreEntriesFrom(j.data.entries) }];
  if (j.type === 'marinara_character' && j.data) return loreFromCard(j.data, base);
  if (j.entries && !j.spec && !j.description) return [{ id: uid(), kind: 'lorebook', name: j.name || j.originalData?.name || base, enabled: true, entries: loreEntriesFrom(j.entries) }];
  if (j.spec || j.char_name || j.description != null || (j.data && (j.data.name || j.data.description))) return loreFromCard(j, base);
  throw new Error(`${file.name}: not a character card or lorebook.`);
}
async function addLoreFiles(files) {
  let n = 0;
  for (const f of files) {
    try { const items = await loreItemsFromFile(f); S.lore.items.push(...items); n += items.length; }
    catch (e) { console.error(e); toast(e.message, 'err'); }
  }
  if (n) { S.collapsed.lore = false; renderSections(); renderNav(); changed(); toast(`Added ${n} lore item${n === 1 ? '' : 's'}. They guide generation and are never exported.`, 'ok'); renderWizard(); }
}
function loreCharName() { const c = S.lore.items.find(i => i.kind === 'card' && i.enabled); return c ? c.name : ''; }
function loreText(item) {
  if (item.kind === 'card') return Object.entries(item.parts).filter(([, p]) => p.on).map(([k, p]) => `${CARD_PARTS.find(c => c[0] === k)[1]}:\n${p.text}`).join('\n\n');
  if (item.kind === 'lorebook') return item.entries.filter(e => e.enabled).map(e => `• ${e.title}${e.keys ? ` (${e.keys})` : ''}: ${e.content}`).join('\n');
  return item.text || '';
}
/** Lore for the prompt, cards first, then notes, then lorebooks, cut to the budget. */
function loreBlock() {
  if (!S.lore.use) return '';
  const order = { card: 0, notes: 1, lorebook: 2 };
  const items = S.lore.items.filter(i => i.enabled).sort((a, b) => order[a.kind] - order[b.kind]);
  let budget = Math.max(1000, +S.lore.budget || 24000), out = [];
  for (const it of items) {
    let t = loreText(it).trim(); if (!t) continue;
    const head = it.kind === 'card' ? `[Character card: ${it.name}]` : it.kind === 'lorebook' ? `[Lorebook: ${it.name}]` : `[Notes: ${it.name}]`;
    if (t.length + head.length > budget) { t = t.slice(0, Math.max(0, budget - head.length - 20)) + '\n…(truncated)'; }
    if (budget < 200) break;
    out.push(head + '\n' + t); budget -= t.length + head.length;
  }
  return out.join('\n\n');
}
function loreChars() { return S.lore.items.filter(i => i.enabled).reduce((n, i) => n + loreText(i).length, 0); }

function loreCard() {
  const L = S.lore;
  const body = el('div', { class: 'secBody loreBody' + (S.collapsed.lore ? ' collapsed' : '') });
  const useCb = el('input', { type: 'checkbox', checked: L.use, onchange: e => { L.use = e.target.checked; changed(); } });
  const total = loreChars();
  body.append(el('div', { class: 'field full' }, el('span'), el('div', { class: 'fbody' },
    el('div', { class: 'muted', text: 'Add the character card(s) and lorebooks your persona will be used with. The AI reads them as background so names, places, factions and the relationship to {{char}} fit that setting. Nothing here is copied into the form or the export.' }),
    el('div', { class: 'row gap' },
      el('button', { class: 'btn small primary', text: '+ Add card / lorebook files', onclick: () => $('#fileLore').click() }),
      el('button', { class: 'btn small', text: '+ Paste notes', onclick: () => { L.items.push({ id: uid(), kind: 'notes', name: 'Notes', enabled: true, text: '' }); renderSections(); changed(); } }),
      el('label', { class: 'chk', style: 'margin:0 0 0 8px' }, useCb, 'Use lore when generating'),
      el('div', { class: 'spacer' }),
      el('label', { class: 'muted', style: 'display:flex;gap:6px;align-items:center' }, 'Max lore sent (characters)', bindInput(L, 'budget', { type: 'number', min: 1000, step: 1000, style: 'width:110px' }, v => parseInt(v, 10) || 24000))),
    el('div', { class: 'muted', text: L.items.length ? `${total.toLocaleString()} characters enabled (about ${Math.round(total / 4).toLocaleString()} tokens)${total > L.budget ? `; the first ${(+L.budget).toLocaleString()} are sent (cards first, then notes, then lorebooks)` : ''}.` : 'Accepts SillyTavern / V2 / V3 card PNG or JSON, Marinara character and lorebook exports, SillyTavern World Info JSON, and .txt / .md notes. Lorebooks embedded in cards are added too.' }))));
  for (const it of L.items) body.append(loreItemRow(it));
  const card = sectionCard('lore', '📚 Lore Context', 'Cards and lorebooks the AI uses for context. Not exported.', body, {});
  card.classList.add('lore');
  card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('dragover'); });
  card.addEventListener('dragleave', () => card.classList.remove('dragover'));
  return card;
}
function loreItemRow(it) {
  const L = S.lore;
  const wrap = el('div', { class: 'loreItem' + (it.enabled ? '' : ' off') });
  const open = !!S.collapsed['lore_' + it.id];
  const badge = { card: 'Card', lorebook: 'Lorebook', notes: 'Notes' }[it.kind];
  const count = it.kind === 'lorebook' ? `${it.entries.filter(e => e.enabled).length}/${it.entries.length} entries` : `${loreText(it).length.toLocaleString()} chars`;
  wrap.append(el('div', { class: 'loreHead' },
    el('input', { type: 'checkbox', checked: it.enabled, title: 'Send to the AI', onchange: e => { it.enabled = e.target.checked; renderSections(); changed(); } }),
    el('span', { class: 'tag', text: badge }),
    (() => { const n = bindInput(it, 'name', { class: 'loreName' }); return n; })(),
    el('span', { class: 'muted', text: count }),
    el('button', { class: 'btn small ghost', text: open ? 'Hide' : 'Details', onclick: () => { S.collapsed['lore_' + it.id] = !open; renderSections(); } }),
    el('button', { class: 'btn small danger', text: '✕', title: 'Remove', onclick: () => { L.items.splice(L.items.indexOf(it), 1); renderSections(); renderNav(); changed(); } })));
  if (it.kind === 'notes' && (open || !it.text)) {
    const t = el('textarea', { rows: 5, placeholder: 'Paste setting notes, a world summary, the character\'s description…' }); t.value = it.text || '';
    t.oninput = () => { it.text = t.value; changed(); };
    wrap.append(t);
  }
  if (it.kind === 'card') {
    const parts = el('div', { class: 'row gap' });
    for (const [k, label] of CARD_PARTS) if (it.parts[k]) parts.append(el('label', { class: 'chk', style: 'margin:0' }, el('input', { type: 'checkbox', checked: it.parts[k].on, onchange: e => { it.parts[k].on = e.target.checked; changed(); } }), `${label} (${it.parts[k].text.length.toLocaleString()})`));
    wrap.append(parts);
    if (open) wrap.append(el('pre', { class: 'preview', text: loreText(it) }));
  }
  if (it.kind === 'lorebook' && open) {
    const list = el('div', { class: 'loreEntries' });
    list.append(el('div', { class: 'row gap' },
      el('button', { class: 'btn small', text: 'Enable all', onclick: () => { it.entries.forEach(e => e.enabled = true); renderSections(); changed(); } }),
      el('button', { class: 'btn small', text: 'Disable all', onclick: () => { it.entries.forEach(e => e.enabled = false); renderSections(); changed(); } }),
      el('button', { class: 'btn small', text: 'Only always-on (constant)', onclick: () => { it.entries.forEach(e => e.enabled = e.constant); renderSections(); changed(); } })));
    for (const e of it.entries) list.append(el('label', { class: 'loreEntry', title: e.content.slice(0, 600) },
      el('input', { type: 'checkbox', checked: e.enabled, onchange: ev => { e.enabled = ev.target.checked; changed(); } }),
      el('b', { text: e.title }), e.constant ? el('span', { class: 'tag', text: 'constant' }) : null,
      el('span', { class: 'muted', text: ` ${e.keys ? '[' + e.keys + '] ' : ''}${e.content.slice(0, 140).replace(/\s+/g, ' ')}${e.content.length > 140 ? '…' : ''}` })));
    wrap.append(list);
  }
  return wrap;
}

/* ───────────── Library ───────────── */
async function openLibrary() {
  const list = $('#libList'); list.textContent = '';
  const items = (await DB.libAll()).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!items.length) list.append(el('p', { class: 'muted', text: 'No saved personas yet.' }));
  for (const it of items) {
    list.append(el('div', { class: 'libItem' },
      el('div', { class: 'thumb', style: it.avatar ? `background-image:url("${it.avatar}")` : '' }),
      el('div', { class: 'meta' }, (it.values && it.values.name) || 'Unnamed', el('small', { text: `${it.fe === 'st' ? 'SillyTavern' : 'Marinara'} · ${new Date(it.updatedAt).toLocaleString()}` })),
      el('div', { class: 'acts' },
        el('button', { type: 'button', class: 'btn small', text: 'Open', onclick: () => { S = mergeState(it); renderAll(); changed(); $('#dlgLibrary').close(); } }),
        el('button', { type: 'button', class: 'btn small danger', text: 'Delete', onclick: async () => { await DB.libDel(it.id); openLibrary(); } }))));
  }
  if (!$('#dlgLibrary').open) $('#dlgLibrary').showModal();
}
$('#btnSaveLib').onclick = async () => { S.updatedAt = Date.now(); await DB.libPut(JSON.parse(JSON.stringify(S))); toast('Saved to library.', 'ok'); openLibrary(); };

function newPersona(render = true) {
  const fe = S.fe, adult = S.adult, st = S.st, mar = S.mar, lore = S.lore, main = S.guidance.main;
  S = blankState(); S.fe = fe; S.adult = adult; S.lore = lore; // lore carries over to the next persona
  S.guidance.main = main; // so does the main guidance prompt
  // keep reusable export preferences
  Object.assign(S.st, { format: st.format, useMacro: st.useMacro, includeSpicy: st.includeSpicy, position: st.position, depth: st.depth, role: st.role });
  Object.assign(S.mar, { creator: mar.creator, format: mar.format, spicyTarget: mar.spicyTarget });
  if (render) { renderAll(); changed(); }
}

/* ───────────── Settings dialog ───────────── */
function openSettings(tab = 'text') {
  const t = CFG.text, i = CFG.image;
  $('#textBase').value = t.base; $('#textKey').value = t.key; $('#textModel').value = t.model; $('#textTemp').value = t.temp; $('#textMax').value = t.max; $('#textJson').value = t.json; $('#textSys').value = t.sys;
  $('#textPreset').value = [...$('#textPreset').options].some(o => o.value === t.base) ? t.base : '';
  $('#imgProvider').value = i.provider; $('#imgBase').value = i.base; $('#imgKey').value = i.key; $('#imgModel').value = i.model; $('#imgSize').value = i.size; $('#imgSteps').value = i.steps; $('#imgStyle').value = i.style; $('#imgNeg').value = i.neg; $('#imgPromptStyle').value = i.promptStyle;
  $('#rememberKeys').checked = CFG.rememberKeys;
  showSettingsTab(tab); syncImgProvider();
  if (!$('#dlgSettings').open) $('#dlgSettings').showModal();
}
function readSettings() {
  Object.assign(CFG.text, { base: $('#textBase').value.trim(), key: $('#textKey').value.trim(), model: $('#textModel').value.trim(), temp: parseFloat($('#textTemp').value) || 0.9, max: parseInt($('#textMax').value, 10) || 4096, json: $('#textJson').value, sys: $('#textSys').value });
  Object.assign(CFG.image, { provider: $('#imgProvider').value, base: $('#imgBase').value.trim(), key: $('#imgKey').value.trim(), model: $('#imgModel').value.trim(), size: $('#imgSize').value.trim(), steps: parseInt($('#imgSteps').value, 10) || 28, style: $('#imgStyle').value.trim(), neg: $('#imgNeg').value, promptStyle: $('#imgPromptStyle').value });
  CFG.rememberKeys = $('#rememberKeys').checked;
  saveSettings();
}
function showSettingsTab(tab) { $$('#settingsTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); $$('#dlgSettings .tab').forEach(x => x.hidden = x.dataset.tab !== tab); }
function syncImgProvider() { const a = $('#imgProvider').value === 'a1111'; $$('.a1111Img').forEach(x => x.hidden = !a); $$('.openaiImg').forEach(x => x.hidden = a); }
$('#settingsTabs').addEventListener('click', e => { if (e.target.dataset.tab) showSettingsTab(e.target.dataset.tab); });
$('#imgProvider').addEventListener('change', () => {
  syncImgProvider();
  if ($('#imgProvider').value === 'a1111') { if (!$('#imgBase').value) $('#imgBase').value = 'http://127.0.0.1:7860'; if ($('#imgSize').value === '1024x1536') $('#imgSize').value = '832x1216'; }
});
$('#textPreset').addEventListener('change', () => { if ($('#textPreset').value) $('#textBase').value = $('#textPreset').value; });
$('#dlgSettings').addEventListener('input', debounce(readSettings, 300));
$('#dlgSettings').addEventListener('close', () => { readSettings(); renderWizard(); });
$('#btnFetchModels').onclick = async () => {
  readSettings();
  try {
    const headers = CFG.text.key ? { Authorization: 'Bearer ' + CFG.text.key } : {};
    if (/anthropic\.com/.test(CFG.text.base)) Object.assign(headers, { 'x-api-key': CFG.text.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
    const r = await fetch(trimBase(CFG.text.base) + '/models', { headers });
    const j = await r.json();
    const ids = (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).sort();
    $('#textModels').textContent = ''; ids.forEach(id => $('#textModels').append(el('option', { value: id })));
    toast(ids.length ? `${ids.length} models found. Click the Model box to pick one.` : 'No models returned.', ids.length ? 'ok' : 'err');
  } catch (e) { toast('Could not fetch models: ' + e.message, 'err'); }
};
$('#btnTestText').onclick = async () => {
  readSettings(); $('#testTextOut').textContent = 'Testing…';
  abortCtl = new AbortController();
  try { const { text } = await chat([{ role: 'user', content: 'Reply with the single word: ready' }], { maxTokens: 400, temperature: 0 }); $('#testTextOut').textContent = '✓ ' + text.trim().slice(0, 80); }
  catch (e) { $('#testTextOut').textContent = '✕ ' + e.message; }
};

$('#helpText').innerHTML = `
<h4>Generating</h4>
<p>Tick the box beside every field you want written, then press <b>✦ Generate</b>. Unchecked fields that already have text are sent as fixed facts, so the AI stays consistent with them. Text already in a checked field is treated as rough notes to expand. <b>Shift+click</b> Generate (or a section's ✦ button) to describe what you want first and edit the <b>main guidance prompt</b>, which is sent with every generation. Click <b>✎ guide</b> on any field to tell the AI how to write that one field. Large requests are split into several calls by section.</p>
<h4>SillyTavern</h4>
<p>ST personas have a name, a title, one description, a position (prompt, Author's Note, or in-chat at a depth and role), an optional linked lorebook, and an avatar image. Every section is compiled into that one description using the format in the ST settings card.</p>
<p><b>Persona backup + avatar</b>: in Persona Management, click <i>Restore</i> and pick the .json. ST creates the persona with a default picture, so then click <i>Change Persona Image</i> and pick the downloaded .png.<br>
<b>Card PNG</b>: import it on the character list, open it, and use <i>Convert to Persona</i> (copies name and description). You can delete the character afterwards.</p>
<h4>Marinara Engine</h4>
<p>Marinara personas have separate description, personality, appearance, backstory, scenario, example dialogue, summary, public face, about me, image appearance, aliases, tags, colours and status bars. Sections map onto those fields. <b>Persona file (.json)</b> imports through Personas → Import and carries the avatar.</p>
<h4>PNG</h4>
<p>Exported PNGs carry three text chunks: <code>chara</code> (character card V2), <code>ccv3</code> (V3) and <code>persona_forge</code> (this whole form). Importing a Persona Forge PNG restores every field. Importing any other character card PNG puts its text in a banner so the AI can sort it into fields.</p>
<h4>APIs and CORS</h4>
<p>Requests go straight from your browser to the API. Hosted APIs such as OpenRouter and OpenAI accept that. Local servers need cross-origin requests enabled: KoboldCpp and LM Studio allow it by default; text-generation-webui needs <code>--api</code>; Ollama needs <code>OLLAMA_ORIGINS=*</code>; Stable Diffusion WebUI needs <code>--api --cors-allow-origins=*</code>. If the page is opened as a file and a server rejects it, serve the folder instead: <code>python -m http.server 8000</code> then open <code>http://localhost:8000</code>.</p>
<p>Everything is stored in this browser only (IndexedDB and local storage): your personas, API addresses, models and, by default, your API keys, so you only enter them once. Nothing is sent anywhere except to the APIs you set. Untick the box below on a shared computer, and the keys are forgotten when you close the tab.</p>`;

/* ───────────── Wizard ───────────── */
/* A step-by-step walkthrough for new users. It writes straight into S, so the full editor
 * always shows the same persona, and every export keeps working unchanged. */
const WIZ_ESSENTIALS = {
  identity: ['name', 'age', 'gender', 'pronouns', 'species', 'occupation', 'tagline'],
  appearance: ['height', 'build', 'hair', 'eyes', 'face', 'style', 'voice', 'imageAppearance'],
  personality: ['traits', 'strengths', 'flaws', 'likes', 'dislikes', 'goals', 'speech'],
  spicy: ['orientation', 'flirting', 'dynamic', 'experience', 'turnons', 'turnoffs', 'kinks', 'hardlimits'],
  background: ['history', 'current', 'skills'],
  roleplay: ['scenario', 'charrel', 'howmet', 'rprole', 'aboutMe', 'publicFace'],
};
const WIZ_CHIPS = {
  gender: ['Woman', 'Man', 'Non-binary', 'Genderfluid'],
  pronouns: ['she/her', 'he/him', 'they/them'],
  species: ['Human', 'Elf', 'Demon', 'Vampire', 'Android', 'Beastkin'],
  build: ['Slim', 'Athletic', 'Average', 'Curvy', 'Muscular', 'Stocky'],
  traits: ['Kind', 'Sarcastic', 'Shy', 'Confident', 'Curious', 'Stubborn', 'Loyal', 'Playful', 'Calm', 'Hot-headed', 'Cunning', 'Optimistic', 'Brooding', 'Protective', 'Flirty', 'Awkward'],
  flaws: ['Jealous', 'Reckless', 'Arrogant', 'Insecure', 'Lazy', 'Secretive', 'Impatient', 'Self-destructive'],
  rprole: ['Love interest', 'Friend', 'Rival', 'Partner in crime', 'Stranger', 'Boss / employee', 'Roommate'],
  orientation: ['Straight', 'Gay', 'Lesbian', 'Bisexual', 'Pansexual', 'Asexual'],
  dynamic: ['Dominant', 'Submissive', 'Switch'],
  experience: ['Inexperienced', 'Some experience', 'Very experienced'],
};
const WIZ_TONES = ['Grounded and realistic', 'Dark and gritty', 'Lighthearted', 'Romantic', 'Epic fantasy', 'Sci-fi', 'Slice of life', 'Horror'];
const W = { open: false, step: 0, spice: 'frank', scope: 'essentials', generated: 0 };

const wizHasAI = () => !!(CFG.text.base && CFG.text.model);
const wizCharName = () => loreCharName() || '{{char}}';
const spicyIds = () => SECTIONS.find(s => s.adult).fields.map(f => f.id);
const listOf = v => (v || '').split(',').map(x => x.trim()).filter(Boolean);

function wizChips(id, { multi = false, max = 6 } = {}) {
  const opts = WIZ_CHIPS[id]; if (!opts) return null;
  const cur = multi ? listOf(S.values[id]).map(x => x.toLowerCase()) : [(S.values[id] || '').trim().toLowerCase()];
  return el('div', { class: 'chips' }, opts.map(o => {
    const on = cur.includes(o.toLowerCase());
    return el('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), text: o, onclick: () => {
      if (multi) {
        let l = listOf(S.values[id]);
        if (on) l = l.filter(x => x.toLowerCase() !== o.toLowerCase());
        else if (l.length < max) l.push(o); else { toast(`Pick up to ${max}. You can type more in the box.`); return; }
        S.values[id] = l.join(', ');
      } else S.values[id] = on ? '' : o;
      changed(); renderWizard();
    } });
  }));
}
function wizField(id, { label, multi, placeholder, rows } = {}) {
  const f = FI[id];
  if (!f || !isVisible(f)) return null;
  const input = fieldInput(Object.assign({}, f, rows ? { type: 'area' } : {}), S.values[id], v => { S.values[id] = v; changed(); });
  if (placeholder) input.placeholder = placeholder;
  if (rows && input.tagName === 'TEXTAREA') input.rows = rows;
  input.dataset.wiz = id;
  return el('div', { class: 'lbl wizField' + (f.type === 'text' ? '' : ' full') }, el('span', { text: label || f.label }), wizChips(id, { multi }), input);
}
function wizChoice(items, current, onPick) {
  return el('div', { class: 'wizChoices' }, items.map(([v, title, desc, extra]) => el('button', {
    type: 'button', class: 'wizChoice' + (current === v ? ' on' : '') + (extra || ''), disabled: false, onclick: () => onPick(v),
  }, el('b', { text: title }), desc ? el('small', { text: desc }) : null)));
}
const wizNote = (text, cls = '') => el('p', { class: 'muted wizNote ' + cls, text });

const WIZ_STEPS = [
  {
    id: 'start', nav: 'Start', title: 'Where will you use this persona?',
    intro: 'A persona is the character you play in a roleplay chat. This wizard asks a few things at a time. Every question is optional: leave something blank and the AI can fill it in later.',
    render() {
      const out = [wizChoice([
        ['st', 'SillyTavern', 'Exports a persona backup you restore in Persona Management, plus the avatar.'],
        ['marinara', 'Marinara Engine', 'Exports one persona file you import under Personas.'],
      ], S.fe, fe => { if (fe !== S.fe) { S.fe = fe; renderAll(); renderExportMenu(); changed(); } renderWizard(); })];
      out.push(el('div', { class: 'wizBox' },
        wizHasAI()
          ? el('div', {}, el('b', { class: 'okText', text: '✓ AI connected' }), el('span', { class: 'muted', text: `  ${CFG.text.model}` }))
          : el('div', {}, el('b', { text: 'No AI model connected yet. ' }), el('span', { class: 'muted', text: 'You can still answer the questions. To have the AI write the rest of the persona, connect any OpenAI-compatible text model (OpenRouter, OpenAI, KoboldCpp, Ollama…).' })),
        el('div', { class: 'row gap' }, el('button', { type: 'button', class: 'btn small', text: wizHasAI() ? 'Change model' : 'Connect a text model', onclick: () => openSettings('text') }))));
      if (Object.values(S.values).some(v => (v || '').trim())) {
        out.push(el('div', { class: 'wizBox' },
          el('span', { text: `You already have a persona in progress${S.values.name ? ` (${S.values.name})` : ''}. The wizard will build on it.` }),
          el('div', { class: 'row gap' }, el('button', { type: 'button', class: 'btn small', text: 'Start a fresh persona instead', onclick: async () => {
            await DB.libPut(JSON.parse(JSON.stringify(Object.assign(S, { updatedAt: Date.now() }))));
            newPersona(); W.spice = 'frank'; toast('The previous persona was saved to the Library.'); renderWizard();
          } }))));
      }
      return out;
    },
  },
  {
    id: 'lore', nav: 'Setting', title: () => 'Who will you be roleplaying with?',
    intro: 'Add the character card and any lorebooks you will chat with. The AI reads them so your persona fits that world and has a believable link to the character. They are never copied into your persona or exported.',
    render() {
      const L = S.lore;
      const drop = el('div', { class: 'wizDrop', id: 'wizLoreDrop', onclick: () => $('#fileLore').click() },
        el('b', { text: '+ Add a character card or lorebook' }),
        el('small', { text: 'Click or drop files: card PNG/JSON (SillyTavern, V2/V3, Marinara), World Info JSON, or .txt/.md notes' }));
      const list = el('div', { class: 'wizList' }, L.items.map(it => el('div', { class: 'wizItem' },
        el('span', { class: 'tag', text: { card: 'Card', lorebook: 'Lorebook', notes: 'Notes' }[it.kind] }),
        el('span', { class: 'grow', text: it.name || 'Untitled' }),
        el('button', { type: 'button', class: 'btn small danger', text: '✕', title: 'Remove', onclick: () => { L.items.splice(L.items.indexOf(it), 1); renderSections(); renderNav(); changed(); renderWizard(); } }))));
      let notes = L.items.find(i => i.kind === 'notes' && i.wiz);
      const ta = el('textarea', { rows: 3, placeholder: 'Or describe the setting in your own words, e.g. "A modern-day college campus. {{char}} is the captain of the fencing team."' });
      ta.value = notes ? notes.text : '';
      ta.oninput = () => {
        if (!notes) { notes = { id: uid(), kind: 'notes', name: 'Setting notes', enabled: true, text: '', wiz: true }; L.items.push(notes); }
        notes.text = ta.value; changed();
      };
      ta.onblur = () => { if (notes && !notes.text.trim()) { L.items.splice(L.items.indexOf(notes), 1); notes = null; changed(); } renderSections(); renderNav(); };
      return [drop, L.items.filter(i => !i.wiz).length ? list : null, el('label', { class: 'lbl' }, 'Setting notes (optional)', ta),
        L.items.length ? null : wizNote('No card yet? That is fine. Skip this step and the AI will invent an original setting.')];
    },
  },
  {
    id: 'basics', nav: 'Basics', title: 'The basics',
    intro: 'Who is your persona at a glance? Click a suggestion or type your own.',
    render() {
      const age = adultAgeProblem();
      return [el('div', { class: 'wizGrid' },
        wizField('name', { placeholder: 'Leave blank to let the AI pick a name' }),
        wizField('age', { placeholder: 'e.g. 27' }),
        wizField('gender'), wizField('pronouns'), wizField('species'), wizField('occupation', { placeholder: 'e.g. bartender, knight, grad student' })),
        age ? wizNote(age + ' The Spicy step will be turned off.', 'warnText') : null];
    },
  },
  {
    id: 'concept', nav: 'Idea', title: 'Describe your idea',
    intro: 'In a sentence or two, what kind of person do you want to play? This is the most useful thing you can give the AI.',
    render() {
      const ta = el('textarea', { rows: 4, placeholder: `e.g. A sardonic ship mechanic on a frontier space station who secretly writes poetry and owes ${wizCharName()} a favour.` });
      ta.value = S.guidance.text || '';
      ta.oninput = () => { S.guidance.text = ta.value; autosave(); };
      const tones = el('div', { class: 'chips' }, WIZ_TONES.map(t => el('button', { type: 'button', class: 'chip' + (S.guidance.tone === t ? ' on' : ''), text: t, onclick: () => { S.guidance.tone = S.guidance.tone === t ? '' : t; autosave(); renderWizard(); } })));
      return [el('label', { class: 'lbl' }, 'Your idea', ta), el('div', { class: 'lbl' }, el('span', { text: 'Tone (optional)' }), tones), wizField('tagline', { label: 'One-line summary (optional)', rows: 2 })];
    },
  },
  {
    id: 'personality', nav: 'Personality', title: 'Personality',
    intro: 'Pick a few traits that fit. You can add your own words in the boxes.',
    render() {
      return [wizField('traits', { label: 'Core traits (pick up to 6)', multi: true, rows: 2 }), wizField('flaws', { label: 'Flaws (pick up to 3)', multi: true, rows: 2 }),
        wizField('speech', { label: 'How do they talk? (optional)', rows: 2, placeholder: 'e.g. Dry one-liners, swears a lot, avoids eye contact' })];
    },
  },
  {
    id: 'looks', nav: 'Looks', title: 'Appearance',
    intro: 'Just the highlights. The AI can fill in the rest, and these feed the portrait prompt too.',
    render() {
      return [el('div', { class: 'wizGrid' }, wizField('height', { placeholder: 'e.g. 5\'8" / 173 cm' }), wizField('build'), wizField('hair', { placeholder: 'e.g. Messy copper bob' }), wizField('eyes', { placeholder: 'e.g. Grey, always tired' })),
        wizField('style', { label: 'How do they dress?', rows: 2 })];
    },
  },
  {
    id: 'spicy', nav: '🔥 Spicy', spicy: true, title: '🔥 Spicy / Intimate (18+)',
    intro: 'Romantic and sexual traits for adult personas. Choose how frank it should be, or leave it out entirely.',
    render() {
      const age = adultAgeProblem();
      if (age) { W.spice = 'off'; return [wizNote(age + ' Change the age in the Basics step to unlock this section.', 'warnText')]; }
      const out = [wizChoice([
        ['off', 'Leave it out', 'No intimate details.'],
        ['suggestive', 'Suggestive', 'Romance and chemistry, nothing graphic.'],
        ['frank', 'Frank', 'Clear about preferences and kinks.'],
        ['explicit', 'Explicit', 'Anything goes, anatomically frank.'],
      ].map(c => c.concat(c[0] === 'off' ? '' : ' spice')), W.spice, v => { W.spice = v; if (v !== 'off') S.guidance.spice = v; autosave(); renderWizard(); })];
      if (W.spice !== 'off') out.push(wizNote('The persona will be written as an adult (18+).'), el('div', { class: 'wizGrid' }, wizField('orientation'), wizField('dynamic'), wizField('experience')),
        wizField('turnons', { label: 'Turn-ons (optional)', rows: 2 }), wizField('hardlimits', { label: 'Hard limits (optional)', rows: 2 }));
      return out;
    },
  },
  {
    id: 'relation', nav: 'Connection', title: () => `You and ${wizCharName()}`,
    intro: 'How does your persona fit into the story?',
    render() {
      return [wizField('rprole', { label: 'Role in the story' }), wizField('charrel', { label: `Relationship to ${wizCharName()}`, rows: 2 }),
        wizField('howmet', { label: 'How do they know each other?', rows: 2 })];
    },
  },
  {
    id: 'generate', nav: 'Write', title: 'Let the AI write the rest',
    intro: 'Your answers are kept exactly as you wrote them. The AI only fills in what is still empty.',
    render() {
      const out = [wizChoice([
        ['essentials', 'Quick', 'The key fields (about 30): identity, looks, personality, backstory, roleplay' + (W.spice !== 'off' ? ', spicy' : '') + '.'],
        ['full', 'Everything', 'Every field in every section. Slower and uses more tokens.'],
        ['none', 'I\'ll write it myself', 'Skip the AI and finish in the full editor.'],
      ], W.scope, v => { W.scope = v; renderWizard(); })];
      if (W.scope !== 'none') {
        out.push(el('label', { class: 'lbl' }, 'Detail level', bindSelect(S.guidance, 'detail', [['brief', 'Brief'], ['standard', 'Standard'], ['rich', 'Rich and detailed']])));
        const main = el('textarea', { rows: 4 }); main.value = S.guidance.main || '';
        main.oninput = () => { S.guidance.main = main.value; autosave(); };
        out.push(el('div', { class: 'lbl' }, el('div', { class: 'row' }, el('span', { text: 'Main guidance prompt (sent with everything the AI writes)' }), el('div', { class: 'spacer' }),
          el('button', { type: 'button', class: 'linkBtn', text: 'Reset to default', onclick: () => { S.guidance.main = DEFAULT_MAIN_GUIDANCE; autosave(); renderWizard(); } })), main));
        out.push(wizFieldGuides());
        const n = wizTargets().length;
        const lore = S.lore.use && S.lore.items.some(i => i.enabled);
        out.push(wizNote(`${n} empty field${n === 1 ? '' : 's'} will be written${lore ? ', using your lore as background' : ''}.`));
        if (!wizHasAI()) out.push(el('div', { class: 'wizBox' }, el('span', { text: 'Connect a text model first. ' }), el('button', { type: 'button', class: 'btn small', text: 'Connect a text model', onclick: () => openSettings('text') })));
        else out.push(el('div', { class: 'row gap' }, el('button', { type: 'button', class: 'btn primary big', text: W.generated ? '✦ Write it again' : '✦ Write my persona', onclick: wizGenerate }),
          W.generated ? el('span', { class: 'okText', text: `✓ ${W.generated} fields written. Press Next to review.` }) : null));
      }
      return out;
    },
  },
  {
    id: 'finish', nav: 'Finish', title: 'Portrait and export',
    intro: 'Add a picture, then download the files for your front-end. You can fine-tune any field in the full editor first.',
    render() {
      const img = el('div', { class: 'wizAvatar', onclick: () => $('#fileAvatar').click(), title: 'Click, drop or paste an image' },
        S.avatar ? el('img', { src: S.avatar, alt: '' }) : el('span', { class: 'muted', text: 'Click, drop or paste an image' }));
      const pic = el('div', { class: 'wizPic' }, img, el('div', { class: 'row gap' },
        el('button', { type: 'button', class: 'btn small', text: 'Upload', onclick: () => $('#fileAvatar').click() }),
        el('button', { type: 'button', class: 'btn small', text: 'Generate', title: CFG.image.base ? 'Generate with your image API' : 'Set up an image API first', onclick: async () => { await generateImage(); renderWizard(); } })));
      const name = (S.values.name || '').trim() || 'Unnamed persona';
      const prev = previewTextFor('text');
      const sum = el('div', { class: 'wizSummary' }, el('h3', { text: name }), S.values.tagline ? el('p', { text: S.values.tagline }) : null,
        el('pre', { class: 'preview', text: prev.length > 1600 ? prev.slice(0, 1600) + '\n…' : prev }));
      const exp = el('div', { class: 'wizExports' }, el('h3', { text: S.fe === 'st' ? 'Download for SillyTavern' : 'Download for Marinara Engine' }),
        EXPORTS[S.fe][0][1].map(([k, t, d], i) => el('button', { type: 'button', class: 'wizChoice' + (i === 0 ? ' on' : ''), onclick: () => doExport(k) }, el('b', { text: t }), el('small', { text: d }))));
      return [el('div', { class: 'wizFinish' }, pic, sum), exp,
        el('div', { class: 'row gap' }, el('button', { type: 'button', class: 'btn small', text: 'Save to Library', onclick: async () => { S.updatedAt = Date.now(); await DB.libPut(JSON.parse(JSON.stringify(S))); toast('Saved to library.', 'ok'); } }),
          el('span', { class: 'muted', text: 'More formats (card PNG, text, project file) are in the Export menu.' }))];
    },
  },
];

function wizFieldGuides() {
  const keys = wizTargets().filter(k => !k.startsWith('custom_'));
  const guided = keys.filter(k => (S.fieldGuide[k] || '').trim()).length;
  const d = el('details', { class: 'wizGuides', open: !!W.guidesOpen, ontoggle: () => { W.guidesOpen = d.open; } },
    el('summary', { text: `Guide individual fields (optional)${guided ? ` · ${guided} guided` : ''}` }),
    el('p', { class: 'muted', text: 'Add a note to any field the AI is about to write, like "make it tragic" or "she hates the sea". Leave the rest blank.' }));
  let sec = null;
  for (const k of keys) {
    const f = FI[k];
    if (f.section !== sec) { sec = f.section; const s = SECTIONS.find(x => x.id === sec); d.append(el('h4', { class: s.adult ? 'spicyText' : '', text: s.icon + ' ' + s.title })); }
    const i = el('input', { type: 'text', value: S.fieldGuide[k] || '', placeholder: 'No guidance: the AI decides', oninput: e => { S.fieldGuide[k] = e.target.value; autosave(); } });
    i.dataset.wiz = 'guide_' + k;
    d.append(el('label', { class: 'wizGuideRow' }, el('span', { text: f.label }), i));
  }
  if (!keys.length) d.append(el('p', { class: 'muted', text: 'Nothing left to write in this choice.' }));
  return d;
}
function wizTargets() {
  if (W.scope === 'none') return [];
  const out = [];
  for (const s of SECTIONS) {
    if (s.adult && W.spice === 'off') continue;
    const ess = WIZ_ESSENTIALS[s.id] || [];
    for (const f of s.fields) if (isVisible(f) && !getVal(f.id).trim() && (W.scope === 'full' || ess.includes(f.id))) out.push(f.id);
  }
  if (W.scope === 'full') for (const c of S.custom) if (c.label.trim() && !(c.value || '').trim()) out.push('custom_' + c.id);
  return out;
}
async function wizGenerate() {
  const keys = new Set(wizTargets());
  if (!keys.size) { toast('Every field in this choice already has text.'); return; }
  // Check only the wizard's targets for this run, then put the user's own checkboxes back.
  const saved = JSON.parse(JSON.stringify(S.checked)), savedCustom = S.custom.map(c => c.checked);
  for (const id in FI) S.checked[id] = keys.has(id);
  S.custom.forEach(c => { c.checked = keys.has('custom_' + c.id); });
  const guided = Object.assign({}, S.guidance, { spice: W.spice === 'off' ? 'suggestive' : W.spice, remember: false });
  const before = [...keys].filter(k => getVal(k).trim()).length;
  try { await runGenerate('all', guided); }
  finally {
    S.checked = saved; S.custom.forEach((c, i) => { c.checked = savedCustom[i]; });
    renderSections(); renderNav(); autosave();
  }
  W.generated = [...keys].filter(k => getVal(k).trim()).length - before;
  if (W.generated && !S.imgPrompt) S.imgPrompt = appearancePrompt();
  renderWizard();
}

function renderWizard() {
  if (!W.open) return;
  const root = $('#wizard'), step = WIZ_STEPS[W.step];
  const sc = $('.wizBody', root)?.scrollTop || 0, focusId = document.activeElement?.dataset?.wiz;
  root.textContent = '';
  const nav = el('ol', { class: 'wizSteps' }, WIZ_STEPS.map((s, i) => el('li', { class: (i === W.step ? 'on' : i < W.step ? 'done' : '') + (s.spicy ? ' spicy' : '') },
    el('button', { type: 'button', text: s.nav, onclick: () => { W.step = i; renderWizard(); } }))));
  const title = typeof step.title === 'function' ? step.title() : step.title;
  const last = W.step === WIZ_STEPS.length - 1;
  root.append(el('div', { class: 'wizCard' + (step.spicy ? ' spicy' : '') },
    el('div', { class: 'wizTop' }, el('span', { class: 'muted', text: `Step ${W.step + 1} of ${WIZ_STEPS.length}` }), el('div', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn small ghost', text: 'Open full editor ✕', title: 'Close the wizard. Your answers stay in the editor.', onclick: closeWizard })),
    nav,
    el('div', { class: 'wizBody' }, el('h2', { text: title }), el('p', { class: 'wizIntro', text: step.intro }), step.render()),
    el('div', { class: 'wizFoot' },
      el('button', { type: 'button', class: 'btn', text: '← Back', disabled: W.step === 0, onclick: () => { W.step--; renderWizard(); } }),
      el('div', { class: 'spacer' }),
      !last && step.id !== 'start' && step.id !== 'generate' ? el('button', { type: 'button', class: 'btn ghost', text: 'Skip', onclick: () => { W.step++; renderWizard(); } }) : null,
      el('button', { type: 'button', class: 'btn primary', text: last ? 'Done: open full editor' : 'Next →', onclick: () => { if (last) closeWizard(); else { W.step++; renderWizard(); } } }))));
  const body = $('.wizBody', root); body.scrollTop = step === W._lastStep ? sc : 0; W._lastStep = step;
  if (focusId) $(`[data-wiz="${focusId}"]`, root)?.focus();
}
function openWizard(step = 0) {
  W.open = true; W.step = step; W.generated = 0;
  const sp = spicyIds();
  W.spice = adultAgeProblem() ? 'off' : sp.every(id => !S.checked[id]) && !sp.some(id => getVal(id).trim()) ? 'off' : (S.guidance.spice || 'frank');
  $('#wizard').hidden = false; document.body.classList.add('wizOpen');
  try { localStorage.setItem('pf_wizard_seen', '1'); } catch {}
  renderWizard();
}
function closeWizard() {
  W.open = false; $('#wizard').hidden = true; document.body.classList.remove('wizOpen');
  // "Leave it out" unchecks the spicy fields so a later Generate in the editor skips them too.
  if (W.spice === 'off') for (const id of spicyIds()) if (!getVal(id).trim()) S.checked[id] = false;
  renderAll(); renderExportMenu(); changed();
}

/* ───────────── Wiring ───────────── */
$('#feSwitch').addEventListener('click', e => { const fe = e.target.dataset.fe; if (!fe || fe === S.fe) return; S.fe = fe; renderAll(); changed(); renderExportMenu(); });
$('#btnGenerate').addEventListener('click', e => onGenerateClick(e, 'all'));
$('#btnSettings').onclick = () => openSettings('text');
$('#btnWizard').onclick = () => openWizard(0);
$('#linkWizard').onclick = () => openWizard(0);
$('#btnLibrary').onclick = openLibrary;
$('#btnNew').onclick = async () => {
  if (Object.values(S.values).some(v => (v || '').trim())) { await DB.libPut(JSON.parse(JSON.stringify(Object.assign(S, { updatedAt: Date.now() })))); toast('The previous persona was saved to the Library.'); }
  newPersona();
};
$('#btnImport').onclick = () => $('#fileImport').click();
$('#fileLore').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) addLoreFiles(fs); };
$('#fileImport').onchange = e => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
$('#btnExport').onclick = e => { e.stopPropagation(); renderExportMenu(); $('#exportMenu').hidden = !$('#exportMenu').hidden; };
document.addEventListener('click', e => { if (!e.target.closest('.menuwrap')) $('#exportMenu').hidden = true; });
$('#checkAll').onclick = () => { for (const t of allKeys()) setChecked(t, true); renderSections(); renderNav(); autosave(); };
$('#checkNone').onclick = () => { for (const t of allKeys()) setChecked(t, false); renderSections(); renderNav(); autosave(); };
$('#checkEmpty').onclick = () => { for (const t of allKeys()) setChecked(t, !getVal(t).trim()); renderSections(); renderNav(); autosave(); };
function allKeys() { return [...SECTIONS.filter(sectionOn).flatMap(s => s.fields.filter(isVisible).map(f => f.id)), ...S.custom.map(c => 'custom_' + c.id)]; }
$('#btnCancel').onclick = () => { abortCtl && abortCtl.abort(); busy(false); };
$('#btnCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#preview').textContent); toast('Copied.', 'ok'); } catch { toast('Copy failed; select the text manually.', 'err'); } };

// Portrait
$('#avatarBox').onclick = () => $('#fileAvatar').click();
$('#btnUploadAvatar').onclick = () => $('#fileAvatar').click();
$('#fileAvatar').onchange = e => { const f = e.target.files[0]; if (f) setAvatarFromFile(f); e.target.value = ''; };
$('#btnClearAvatar').onclick = () => { S.avatar = null; renderAvatar(); changed(); };
$('#btnGenAvatar').onclick = generateImage;
$('#btnBuildPrompt').onclick = () => { S.imgPrompt = appearancePrompt(); $('#imgPrompt').value = S.imgPrompt; changed(); };
$('#btnLLMPrompt').onclick = llmImagePrompt;
$('#imgPrompt').oninput = e => { S.imgPrompt = e.target.value; changed(); };
$('#avatarCrop').onchange = e => { S.avatarCrop = e.target.value; changed(); };

// Paste image → avatar
document.addEventListener('paste', e => {
  if (e.target.closest('input, textarea')) return;
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) { setAvatarFromFile(item.getAsFile()); toast('Pasted image set as portrait.', 'ok'); }
});
// Drag and drop
let dragDepth = 0;
document.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('#dropHint').hidden = false; } });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropHint').hidden = true; } });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => {
  e.preventDefault(); dragDepth = 0; $('#dropHint').hidden = true;
  const f = e.dataTransfer.files[0]; if (!f) return;
  if (e.target.closest('#sec-lore') || (W.open && WIZ_STEPS[W.step].id === 'lore')) { $('#sec-lore')?.classList.remove('dragover'); addLoreFiles([...e.dataTransfer.files]); return; }
  if (W.open && e.target.closest('.wizAvatar') && f.type.startsWith('image/')) { setAvatarFromFile(f); return; }
  if (e.target.closest('#avatarBox') && f.type.startsWith('image/')) { setAvatarFromFile(f); return; }
  await importFile(f); renderWizard();
});
document.addEventListener('keydown', e => {
  if (W.open) { if (e.key === 'Escape' && !document.querySelector('dialog[open]') && $('#busy').hidden) closeWizard(); return; }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !document.querySelector('dialog[open]')) { e.preventDefault(); onGenerateClick({ shiftKey: e.shiftKey }, 'all'); }
});

/* ───────────── Boot ───────────── */
(async () => {
  loadSettings();
  try { const cur = await DB.get('current'); if (cur && cur.app === 'persona-forge') S = mergeState(cur); } catch (e) { console.warn(e); }
  renderAll(); renderExportMenu();
  let seen = true; try { seen = !!localStorage.getItem('pf_wizard_seen'); } catch {}
  const empty = !Object.values(S.values).some(v => (v || '').trim());
  if (!seen && empty) openWizard(0);
  else if (!CFG.text.base) setTimeout(() => toast('Open ⚙ settings to connect a text model before generating.'), 600);
})();

// Exposed for tests
window.__pf = { get state() { return S; }, set state(v) { S = mergeState(v); renderAll(); }, stDescription, marinaraData, loreBlock, addLoreFiles, stBackup, charaCard, personaPng, importFile, extractJson, buildMessages, targetDefs, planBatches, runGenerate, doExport, CFG, DEFAULT_MAIN_GUIDANCE, openWizard, closeWizard, wiz: W, wizTargets };
})();
