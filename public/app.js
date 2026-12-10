// Screenshot Mockups — client-side compositing.
// Pipeline: upload screenshot -> extract palette -> pick frame -> detect the
// frame's transparent screen window -> draw background + screenshot (behind
// frame) + optional text -> export at App Store preset sizes.
'use strict';

/* ---------- constants & state ---------- */

const PRESETS = [
  { name: 'iPhone 6.9" — 1320×2868', w: 1320, h: 2868 },
  { name: 'iPhone 6.9" Pro — 1290×2796', w: 1290, h: 2796 },
  { name: 'iPhone 6.5" — 1284×2778', w: 1284, h: 2778 },
  { name: 'iPad 13" — 2064×2752', w: 2064, h: 2752 },
  { name: 'iPad 13" alt — 2048×2732', w: 2048, h: 2732 },
  { name: 'Mac — 1440×900', w: 1440, h: 900 },
  { name: 'Mac — 2560×1600', w: 2560, h: 1600 },
  { name: 'Mac — 2880×1800', w: 2880, h: 1800 },
  { name: 'Custom…', custom: true },
];

// Neutral base used before any screenshot (and its palette) exists.
const DEFAULT_BASE = '#8aa2c8';

const state = {
  mode: 'mockup',   // 'mockup' | 'flatten'
  frame: null,      // { img, w, h, screenRect: {x,y,w,h,radius}, url }
  screenshot: null, // active queue item's image: { img, w, h, name }
  palette: [],      // hex strings, dominant first (active screenshot's)
  queue: [],        // { img, w, h, name, thumb, palette }
  activeIdx: -1,
  orientation: 'portrait',
  deviceSizePct: 78,
  varyFrames: false,
  batchAllModels: false,
  bg: { variant: 0, override: false, color: '#d7dfe9' },
  text: { value: '', pos: 'above', sizePct: 4.5, autoColor: true, color: '#3a4353' },
};

const $ = (id) => document.getElementById(id);
const els = {
  familySel: $('familySel'), modelSel: $('modelSel'), variantSel: $('variantSel'),
  orientSeg: $('orientSeg'), dropzone: $('dropzone'), browseBtn: $('browseBtn'),
  browseFolderBtn: $('browseFolderBtn'), folderInput: $('folderInput'),
  fileInput: $('fileInput'), msg: $('msg'), queue: $('queue'), swatches: $('swatches'),
  varyFramesChk: $('varyFramesChk'),
  batchAllModelsChk: $('batchAllModelsChk'),
  bgOverrideChk: $('bgOverrideChk'), bgOverrideColor: $('bgOverrideColor'),
  deviceSize: $('deviceSize'), rescanBtn: $('rescanBtn'),
  textInput: $('textInput'), textPosSeg: $('textPosSeg'), textSize: $('textSize'),
  textAutoColor: $('textAutoColor'), textColor: $('textColor'),
  presetSel: $('presetSel'), customSize: $('customSize'),
  customW: $('customW'), customH: $('customH'), exportBtn: $('exportBtn'),
  copyBtn: $('copyBtn'), exportAllBtn: $('exportAllBtn'),
  preview: $('preview'),
  modeSeg: $('modeSeg'), flattenDrop: $('flattenDrop'), flattenBrowse: $('flattenBrowse'),
  flattenInput: $('flattenInput'), flattenMsg: $('flattenMsg'), flattenColor: $('flattenColor'),
  flattenBtn: $('flattenBtn'), flattenInfo: $('flattenInfo'), flattenPreview: $('flattenPreview'),
  flattenPanel: $('flattenPanel'), flattenResize: $('flattenResize'),
};

let manifest = []; // [{ name, models: [{ name, variants: [{ label, url, w, h, orientation }] }] }]

/* ---------- helpers ---------- */

function msg(text, kind) {
  els.msg.textContent = text;
  els.msg.className = 'msg' + (kind ? ' ' + kind : '');
  if (kind === 'ok') setTimeout(() => { if (els.msg.textContent === text) msg(''); }, 4000);
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}

function hexToHsl(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l: l * 100 };
  const d = mx - mn;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: s * 100, l: l * 100 };
}

const hsl = (h, s, l, a) =>
  `hsl(${((h % 360) + 360) % 360} ${clamp(s, 0, 100)}% ${clamp(l, 0, 100)}%` +
  (a != null ? ` / ${a}` : '') + ')';

function colorDistHex(a, b) {
  const [r1, g1, b1] = hexToRgb(a), [r2, g2, b2] = hexToRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

/* ---------- manifest / device pickers ---------- */

function currentFamily() { return manifest.find((f) => f.name === els.familySel.value); }
function currentModel() { return currentFamily()?.models.find((m) => m.name === els.modelSel.value); }
function currentVariant() {
  const url = els.variantSel.value;
  return currentModel()?.variants.find((v) => v.url === url);
}

/* ---------- settings memory (localStorage) ---------- */

const SAVE_KEY = 'mockup-settings-v1';

function saveSettings() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      family: els.familySel.value,
      model: els.modelSel.value,
      variantUrl: els.variantSel.value,
      orientation: state.orientation,
      bg: state.bg,
      text: state.text,
      deviceSizePct: state.deviceSizePct,
      varyFrames: state.varyFrames,
      batchAllModels: state.batchAllModels,
      preset: els.presetSel.value,
      customW: els.customW.value,
      customH: els.customH.value,
    }));
  } catch { /* private mode etc. — settings just won't persist */ }
}

// Restore state + control values before the pickers are built; returns the
// saved family/model/variant so init() can try to reselect them.
function applySavedSettings() {
  let s;
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
  if (!s) return null;
  if (s.bg && [0, 1, 2].includes(s.bg.variant)) state.bg = { ...state.bg, ...s.bg };
  if (s.text) state.text = { ...state.text, ...s.text };
  if (s.deviceSizePct >= 60 && s.deviceSizePct <= 100) state.deviceSizePct = s.deviceSizePct;
  if (typeof s.varyFrames === 'boolean') {
    state.varyFrames = s.varyFrames;
    els.varyFramesChk.checked = s.varyFrames;
  }
  if (typeof s.batchAllModels === 'boolean') {
    state.batchAllModels = s.batchAllModels;
    els.batchAllModelsChk.checked = s.batchAllModels;
  }
  if (s.orientation === 'portrait' || s.orientation === 'landscape') {
    state.orientation = s.orientation;
    setOrientationSeg(s.orientation);
  }
  els.textInput.value = state.text.value || '';
  els.textSize.value = state.text.sizePct;
  els.textAutoColor.checked = state.text.autoColor;
  els.textColor.disabled = !state.text.autoColor;
  els.textColor.value = state.text.color;
  els.bgOverrideChk.checked = !!state.bg.override;
  els.bgOverrideColor.disabled = !state.bg.override;
  els.bgOverrideColor.value = state.bg.color;
  els.deviceSize.value = state.deviceSizePct;
  if (s.preset && [...els.presetSel.options].some((o) => o.value === s.preset)) {
    els.presetSel.value = s.preset;
    els.customSize.hidden = s.preset !== 'custom';
  }
  if (s.customW) els.customW.value = s.customW;
  if (s.customH) els.customH.value = s.customH;
  return s;
}

/* ---------- init ---------- */

async function init() {
  manifest = (await (await fetch('/api/frames')).json()).families;
  buildPresets();
  const saved = applySavedSettings();
  fillFamilies();
  if (saved?.family && manifest.some((f) => f.name === saved.family)) els.familySel.value = saved.family;
  fillModels();
  if (saved?.model && currentFamily()?.models.some((m) => m.name === saved.model)) els.modelSel.value = saved.model;
  buildVariantOptions();
  if (saved?.variantUrl && [...els.variantSel.options].some((o) => o.value === saved.variantUrl)) {
    els.variantSel.value = saved.variantUrl;
  }
  buildSwatches();
  loadVariant();
  renderPreview();
}

function fillFamilies() {
  els.familySel.innerHTML = '';
  for (const f of manifest) els.familySel.append(new Option(f.name, f.name));
}

function fillModels() {
  els.modelSel.innerHTML = '';
  for (const m of currentFamily()?.models || []) els.modelSel.append(new Option(m.name, m.name));
}

// The variant dropdown's list for the current model+orientation — also the
// assignment order for "vary frame colour per screenshot".
function orderedVariants() {
  const model = currentModel();
  if (!model) return [];
  const matching = model.variants.filter((v) => v.orientation === state.orientation);
  return matching.length ? matching : model.variants;
}

function buildVariantOptions() {
  if (!currentModel()) return;
  const variants = orderedVariants();
  if (!variants.some((v) => v.orientation === state.orientation)) {
    setOrientationSeg(variants[0].orientation);
    state.orientation = variants[0].orientation;
  }
  const prev = els.variantSel.value;
  els.variantSel.innerHTML = '';
  for (const v of variants) els.variantSel.append(new Option(v.label, v.url));
  if ([...els.variantSel.options].some((o) => o.value === prev)) els.variantSel.value = prev;
}

// Frame finish for queue item i on model m (defaults to the selected model):
// starts from the selected finish's colour on that model — first variant if
// the model doesn't have it — and cycles through that model's finishes in
// vary mode. Vary off: every item uses the colour-matched finish.
function variantForItem(i, m = currentModel()) {
  if (!m) return null;
  const sel = currentVariant();
  const colour = sel ? sel.label.split(' - ')[0] : null;
  const list = m.variants.filter((v) => v.orientation === state.orientation);
  const pool = list.length ? list : m.variants;
  let start = pool.findIndex((v) => colour && v.label.startsWith(colour + ' - '));
  if (start === -1) start = 0;
  return state.varyFrames ? pool[(start + i) % pool.length] : pool[start];
}

function setOrientationSeg(o) {
  for (const b of els.orientSeg.children) b.classList.toggle('active', b.dataset.o === o);
}

function setOrientation(o, { reload = true } = {}) {
  if (state.orientation === o) return;
  state.orientation = o;
  setOrientationSeg(o);
  buildVariantOptions();
  if (reload) loadVariant();
}

els.familySel.addEventListener('change', () => {
  fillModels();
  buildVariantOptions();
  loadVariant();
  renderPreview();
  saveSettings();
});
els.modelSel.addEventListener('change', () => {
  buildVariantOptions();
  loadVariant();
  renderPreview();
  saveSettings();
});
els.variantSel.addEventListener('change', () => { loadVariant(); renderPreview(); saveSettings(); });
els.orientSeg.addEventListener('click', (e) => {
  const o = e.target.dataset?.o;
  if (o) setOrientation(o);
  saveSettings();
});
els.deviceSize.addEventListener('input', () => {
  state.deviceSizePct = +els.deviceSize.value;
  renderPreview();
  saveSettings();
});
els.varyFramesChk.addEventListener('change', () => {
  state.varyFrames = els.varyFramesChk.checked;
  renderPreview();
  saveSettings();
});
els.batchAllModelsChk.addEventListener('change', () => {
  state.batchAllModels = els.batchAllModelsChk.checked;
  buildQueueUI();
  saveSettings();
});
// Re-walk frames/ without a server restart, keeping the current selection
// where the frame still exists.
els.rescanBtn.addEventListener('click', async () => {
  els.rescanBtn.disabled = true;
  msg('Rescanning frames…');
  try {
    manifest = (await (await fetch('/api/rescan')).json()).families;
    const keepF = els.familySel.value, keepM = els.modelSel.value, keepV = els.variantSel.value;
    fillFamilies();
    if (manifest.some((f) => f.name === keepF)) els.familySel.value = keepF;
    fillModels();
    if (currentFamily()?.models.some((m) => m.name === keepM)) els.modelSel.value = keepM;
    buildVariantOptions();
    if ([...els.variantSel.options].some((o) => o.value === keepV)) els.variantSel.value = keepV;
    loadVariant();
    renderPreview();
    const n = manifest.reduce((a, f) => a + f.models.reduce((b, m) => b + m.variants.length, 0), 0);
    msg(`Frames rescanned — ${n} found`, 'ok');
  } catch {
    msg('Rescan failed — is the server running?', 'error');
  }
  els.rescanBtn.disabled = false;
});

/* ---------- frame loading + screen detection ---------- */

const rectCache = new Map(); // frame url -> screen rect

// Frame cache: url -> { img, w, h, screenRect, url }. Each frame is fetched
// and analyzed once; batch mode with varied colours reuses these.
const frameCache = new Map();
const frameWaiters = new Map(); // url -> pending callbacks

function getFrame(url) {
  const hit = frameCache.get(url);
  if (hit) return Promise.resolve(hit);
  let waiters = frameWaiters.get(url);
  if (!waiters) {
    waiters = [];
    frameWaiters.set(url, waiters);
    const img = new Image();
    img.onload = () => {
      const f = {
        img,
        w: img.naturalWidth,
        h: img.naturalHeight,
        screenRect: detectScreenRect(img, url),
        url,
      };
      frameCache.set(url, f);
      frameWaiters.delete(url);
      for (const cb of waiters) cb(f);
    };
    img.onerror = () => {
      frameWaiters.delete(url);
      for (const cb of waiters) cb(null);
    };
    img.src = url;
  }
  return new Promise((resolve) => waiters.push(resolve));
}

async function loadVariant() {
  const v = currentVariant();
  if (!v) return;
  const f = await getFrame(v.url);
  if (f) {
    state.frame = f;
    renderPreview();
  } else {
    msg('Could not load frame: ' + v.url, 'error');
  }
}

// The screen window is the large transparent region containing the image
// center. Flood fill from the center, take its bounding box. Fallback: the
// longest transparent run through the center row/column.
function detectScreenRect(img, url) {
  if (rectCache.has(url)) return rectCache.get(url);
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  const T = 16;
  const alpha = (x, y) => data[(y * w + x) * 4 + 3];

  let rect = null;
  if (alpha(w >> 1, h >> 1) < T) rect = floodRect(w, h, alpha);
  if (!rect) rect = centerLineRect(w, h, alpha, T);
  if (rect) {
    rect.radius = cornerRadius(rect, alpha, T);
    rectCache.set(url, rect);
  }
  return rect;
}

// Corner radius of the screen window, measured from the frame's alpha: scan
// one row `d` px below the rect top, find how far the window starts inset
// from the rect edge (m), then solve the circle equation r = (d+m)+sqrt(2dm).
function cornerRadius(rect, alpha, T) {
  const d = Math.max(2, Math.round(rect.h * 0.004));
  const y = rect.y + d;
  let x = Math.max(0, rect.x - 2);
  while (x < rect.x + rect.w * 0.3 && alpha(x, y) >= T) x++;
  const m = x - rect.x;
  if (m <= 0 || m > rect.w * 0.3) return rect.w * 0.06; // scan failed → sane default
  return clamp((d + m) + Math.sqrt(2 * d * m), rect.w * 0.02, rect.w * 0.25);
}

function floodRect(w, h, alpha) {
  const T = 16;
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const cx = w >> 1, cy = h >> 1;
  stack[sp++] = cy * w + cx;
  visited[cy * w + cx] = 1;
  let minX = w, minY = h, maxX = 0, maxY = 0, n = 0;
  while (sp > 0) {
    const idx = stack[--sp];
    const x = idx % w, y = (idx / w) | 0;
    n++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (x > 0 && !visited[idx - 1] && alpha(x - 1, y) < T) { visited[idx - 1] = 1; stack[sp++] = idx - 1; }
    if (x < w - 1 && !visited[idx + 1] && alpha(x + 1, y) < T) { visited[idx + 1] = 1; stack[sp++] = idx + 1; }
    if (y > 0 && !visited[idx - w] && alpha(x, y - 1) < T) { visited[idx - w] = 1; stack[sp++] = idx - w; }
    if (y < h - 1 && !visited[idx + w] && alpha(x, y + 1) < T) { visited[idx + w] = 1; stack[sp++] = idx + w; }
  }
  return saneRect(minX, minY, maxX - minX + 1, maxY - minY + 1, w, h, n / (w * h));
}

function centerLineRect(w, h, alpha, T) {
  let x0 = -1, x1 = -1, run = 0, best = 0;
  for (let x = 0; x < w; x++) {
    if (alpha(x, h >> 1) < T) {
      if (run === 0) x0 = x;
      run++;
      if (run > best) { best = run; x1 = x0; }
    } else run = 0;
  }
  let y0 = -1, y1 = -1;
  run = 0;
  let bestY = 0;
  for (let y = 0; y < h; y++) {
    if (alpha(w >> 1, y) < T) {
      if (run === 0) y0 = y;
      run++;
      if (run > bestY) { bestY = run; y1 = y0; }
    } else run = 0;
  }
  if (best < 10 || bestY < 10) return null;
  return saneRect(x1, y1, best, bestY, w, h, (best * bestY) / (w * h));
}

function saneRect(x, y, rw, rh, w, h, areaFrac) {
  const ok = rw > w * 0.2 && rh > h * 0.2 && areaFrac > 0.02 && areaFrac < 0.95;
  return ok ? { x, y, w: rw, h: rh } : null;
}

/* ---------- palette extraction ---------- */

// Downscale to 48x48, bucket pixels at 4 bits/channel, weight saturated
// colors up and near-white/near-black down, merge near-duplicates.
function extractPalette(img) {
  const S = 48;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, S, S);
  const d = ctx.getImageData(0, 0, S, S).data;
  const buckets = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    const weight = (lum > 232 || lum < 28 ? 0.2 : 1) * (1 + sat * 2);
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    e.n += weight; e.r += r * weight; e.g += g * weight; e.b += b * weight;
    buckets.set(key, e);
  }
  const sorted = [...buckets.values()]
    .map((e) => ({ hex: rgbToHex(e.r / e.n, e.g / e.n, e.b / e.n), n: e.n }))
    .sort((a, b) => b.n - a.n);
  const out = [];
  for (const c2 of sorted) {
    if (out.length >= 5) break;
    if (out.every((o) => colorDistHex(o, c2.hex) > 55)) out.push(c2.hex);
  }
  return out;
}

/* ---------- screenshot queue ---------- */

// Load image files into the queue (PNG/JPEG only — browsers can't decode
// anything else, e.g. HEIC). The first item added to an empty queue becomes
// active and sets the frame orientation to match its aspect.
async function addFiles(fileList) {
  if (!fileList || !fileList.length) return;
  const files = [...fileList].filter((f) => /image\/(png|jpeg)/.test(f.type));
  const skipped = fileList.length - files.length;
  if (!files.length) {
    msg('No PNG/JPEG files found — other formats (e.g. HEIC) are skipped.', 'error');
    return;
  }
  const items = (await Promise.all([...files].map(loadQueueItem))).filter(Boolean);
  const wasEmpty = state.queue.length === 0;
  state.queue.push(...items);
  msg(
    `Added ${items.length} screenshot${items.length === 1 ? '' : 's'}` +
    (skipped ? ` — skipped ${skipped} unsupported` : ''),
    skipped ? 'error' : 'ok'
  );
  if (wasEmpty) {
    setActive(0);
    const want = items[0].h >= items[0].w ? 'portrait' : 'landscape';
    if (want !== state.orientation) setOrientation(want); // reloads frame + renders
  }
  buildQueueUI();
  renderPreview();
  saveSettings();
}

function loadQueueItem(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      resolve({ img, w: img.naturalWidth, h: img.naturalHeight, name: file.name, thumb: url, palette: extractPalette(img) });
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

function setActive(i) {
  state.activeIdx = i;
  const it = state.queue[i];
  state.screenshot = it ? { img: it.img, w: it.w, h: it.h, name: it.name } : null;
  state.palette = it ? it.palette : [];
  buildQueueUI();
  renderPreview();
}

function removeItem(i) {
  URL.revokeObjectURL(state.queue[i].thumb);
  state.queue.splice(i, 1);
  if (!state.queue.length) {
    state.activeIdx = -1;
    state.screenshot = null;
    state.palette = [];
  } else if (i <= state.activeIdx) {
    state.activeIdx = Math.max(0, state.activeIdx - 1);
  }
  setActive(state.activeIdx);
}

function buildQueueUI() {
  els.queue.innerHTML = '';
  state.queue.forEach((it, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'qitem' + (i === state.activeIdx ? ' active' : '');
    b.title = it.name;
    const img = document.createElement('img');
    img.src = it.thumb;
    b.append(img);
    b.addEventListener('click', () => setActive(i));
    const x = document.createElement('span');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Remove';
    x.addEventListener('click', (e) => { e.stopPropagation(); removeItem(i); });
    b.append(x);
    els.queue.append(b);
  });
  const perShot = state.batchAllModels ? currentFamily()?.models.length || 1 : 1;
  els.exportAllBtn.hidden = state.queue.length < 2;
  els.exportAllBtn.textContent = `Export all (${state.queue.length * perShot})`;
}

els.browseBtn.addEventListener('click', () => els.fileInput.click());
els.browseFolderBtn.addEventListener('click', () => els.folderInput.click());
els.fileInput.addEventListener('change', () => { addFiles(els.fileInput.files); els.fileInput.value = ''; });
els.folderInput.addEventListener('change', () => { addFiles(els.folderInput.files); els.folderInput.value = ''; });
for (const zone of [els.dropzone, $('stage')]) {
  zone.addEventListener('dragover', (e) => {
    if (state.mode !== 'mockup') return;
    e.preventDefault();
    els.dropzone.classList.add('drag');
  });
  zone.addEventListener('dragleave', () => els.dropzone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => {
    if (state.mode !== 'mockup') return;
    e.preventDefault();
    els.dropzone.classList.remove('drag');
    addFiles(e.dataTransfer.files);
  });
}

/* ---------- flatten PNG mode ---------- */

const flatten = { img: null, w: 0, h: 0, name: '' };

function setMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('flatten', mode === 'flatten');
  for (const b of els.modeSeg.children) b.classList.toggle('active', b.dataset.mode === mode);
  els.flattenPanel.hidden = mode !== 'flatten';
  els.preview.hidden = mode === 'flatten';
  els.flattenPreview.hidden = mode !== 'flatten';
}

els.modeSeg.addEventListener('click', (e) => {
  const m = e.target.dataset?.mode;
  if (m) setMode(m);
});

function setFlattenImage(file) {
  if (!file) return;
  if (file.type !== 'image/png') {
    els.flattenMsg.textContent = 'Only PNG files carry an alpha channel — flatten is for PNGs.';
    els.flattenMsg.className = 'msg error';
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    flatten.img = img;
    flatten.w = img.naturalWidth;
    flatten.h = img.naturalHeight;
    flatten.name = file.name;
    els.flattenBtn.disabled = false;
    els.flattenMsg.textContent = `Loaded ${file.name}`;
    els.flattenMsg.className = 'msg ok';
    renderFlattenPreview();
  };
  img.onerror = () => {
    els.flattenMsg.textContent = 'Could not decode that image.';
    els.flattenMsg.className = 'msg error';
  };
  img.src = url;
}

// Target dims for the optional ASC resize. Values may be prefixed "p:" or
// "l:" to force portrait/landscape output regardless of the image; unprefixed
// values match the image orientation.
function flattenTargetDims() {
  const raw = els.flattenResize.value;
  if (!raw) return null;
  const forced = /^[pl]:/.test(raw);
  let [w, h] = raw.replace(/^[pl]:/, '').split('x').map(Number);
  if (!forced) {
    const landscapeImg = flatten.w > flatten.h;
    if (landscapeImg && w < h) [w, h] = [h, w];
    if (!landscapeImg && w > h) [w, h] = [h, w];
  }
  return { w, h };
}

function updateFlattenInfo(ow, oh) {
  els.flattenInfo.textContent = flatten.w
    ? `${flatten.w} × ${flatten.h} px source → ${ow} × ${oh} px output, no alpha channel`
    : 'The saved file has no alpha channel.';
}

function renderFlattenPreview() {
  const cv = els.flattenPreview;
  if (!flatten.img) return;
  const t = flattenTargetDims();
  const ow = t ? t.w : flatten.w;
  const oh = t ? t.h : flatten.h;
  const k = Math.min(1, 1000 / Math.max(ow, oh));
  cv.width = Math.round(ow * k);
  cv.height = Math.round(oh * k);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = els.flattenColor.value;
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (t) {
    // Scale to fit the target and centre; the tiny remainder is padding in
    // the background colour (aspect differences between specs are <1%).
    const s = Math.min(cv.width / flatten.w, cv.height / flatten.h);
    const dw = flatten.w * s;
    const dh = flatten.h * s;
    ctx.drawImage(flatten.img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
  } else {
    ctx.drawImage(flatten.img, 0, 0, cv.width, cv.height);
  }
  updateFlattenInfo(ow, oh);
}

els.flattenBrowse.addEventListener('click', () => els.flattenInput.click());
els.flattenInput.addEventListener('change', () => {
  setFlattenImage(els.flattenInput.files[0]);
  els.flattenInput.value = '';
});
els.flattenDrop.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.flattenDrop.classList.add('drag');
});
els.flattenDrop.addEventListener('dragleave', () => els.flattenDrop.classList.remove('drag'));
els.flattenDrop.addEventListener('drop', (e) => {
  e.preventDefault();
  els.flattenDrop.classList.remove('drag');
  setFlattenImage(e.dataTransfer.files[0]);
});
els.flattenColor.addEventListener('input', renderFlattenPreview);
els.flattenResize.addEventListener('change', renderFlattenPreview);

// Merge onto the background colour (optionally resizing to an exact ASC
// spec size), strip the alpha bytes, and let the server re-encode as
// truecolor PNG — canvas exports are always RGBA, so this is the only way
// the saved file is truly alpha-free.
els.flattenBtn.addEventListener('click', async () => {
  if (!flatten.img) return;
  els.flattenBtn.disabled = true;
  els.flattenMsg.textContent = 'Flattening…';
  els.flattenMsg.className = 'msg';
  try {
    const t = flattenTargetDims();
    const ow = t ? t.w : flatten.w;
    const oh = t ? t.h : flatten.h;
    const c = document.createElement('canvas');
    c.width = ow;
    c.height = oh;
    const ctx = c.getContext('2d');
    ctx.fillStyle = els.flattenColor.value;
    ctx.fillRect(0, 0, ow, oh);
    if (t) {
      const s = Math.min(ow / flatten.w, oh / flatten.h);
      const dw = flatten.w * s;
      const dh = flatten.h * s;
      ctx.drawImage(flatten.img, (ow - dw) / 2, (oh - dh) / 2, dw, dh);
    } else {
      ctx.drawImage(flatten.img, 0, 0);
    }
    const d = ctx.getImageData(0, 0, ow, oh).data;
    const rgb = new Uint8Array(ow * oh * 3);
    for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
      rgb[j] = d[i];
      rgb[j + 1] = d[i + 1];
      rgb[j + 2] = d[i + 2];
    }
    let bin = '';
    for (let i = 0; i < rgb.length; i += 8192) {
      bin += String.fromCharCode(...rgb.subarray(i, i + 8192));
    }
    const res = await fetch('/api/png', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ width: ow, height: oh, data: btoa(bin) }),
    });
    if (!res.ok) throw new Error('server responded ' + res.status);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const base = flatten.name.replace(/\.png$/i, '');
    a.download = t ? `${base}-${ow}x${oh}-flattened.png` : `${base}-flattened.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    els.flattenMsg.textContent = 'Flattened PNG downloaded — alpha channel removed';
    els.flattenMsg.className = 'msg ok';
  } catch {
    els.flattenMsg.textContent = 'Flatten failed — is the server running?';
    els.flattenMsg.className = 'msg error';
  }
  els.flattenBtn.disabled = false;
});

/* ---------- background ---------- */

function baseColor() {
  return state.bg.override ? state.bg.color : state.palette[0] || DEFAULT_BASE;
}

function drawBackground(ctx, W, H) {
  const { h, s } = hexToHsl(baseColor());
  const v = state.bg.variant;
  let fill;
  if (v === 0) {
    // Mist: soft vertical gradient
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, hsl(h, s * 0.5, 95));
    g.addColorStop(1, hsl(h, s * 0.8, 86));
    fill = g;
  } else if (v === 1) {
    // Glow: light solid + radial glow behind the device
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.55);
    g.addColorStop(0, hsl(h, s * 0.6, 97, 0.9));
    g.addColorStop(1, hsl(h, s * 0.6, 97, 0));
    ctx.fillStyle = hsl(h, s * 0.35, 93);
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    return;
  } else {
    // Duo: diagonal gradient between the second palette color and the base
    const { h: h2, s: s2 } = hexToHsl(state.palette[1] || baseColor());
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, hsl(h2, s2 * 0.45, 94));
    g.addColorStop(1, hsl(h, s * 0.75, 84));
    fill = g;
  }
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, W, H);
}

function buildSwatches() {
  const names = ['Mist', 'Glow', 'Duo'];
  names.forEach((n, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = n;
    b.classList.toggle('active', i === state.bg.variant);
    b.addEventListener('click', () => {
      state.bg.variant = i;
      for (const o of els.swatches.children) o.classList.toggle('active', o === b);
      renderPreview();
      saveSettings();
    });
    els.swatches.append(b);
  });
}

els.bgOverrideChk.addEventListener('change', () => {
  state.bg.override = els.bgOverrideChk.checked;
  els.bgOverrideColor.disabled = !state.bg.override;
  renderPreview();
  saveSettings();
});
els.bgOverrideColor.addEventListener('input', () => {
  state.bg.color = els.bgOverrideColor.value;
  renderPreview();
  saveSettings();
});

/* ---------- text overlay ---------- */

function autoTextColor() {
  const { h, s } = hexToHsl(baseColor());
  return hsl(h, Math.min(s, 45), 27);
}

els.textInput.addEventListener('input', () => {
  state.text.value = els.textInput.value;
  renderPreview();
  saveSettings();
});
els.textPosSeg.addEventListener('click', (e) => {
  const p = e.target.dataset?.p;
  if (!p) return;
  state.text.pos = p;
  for (const b of els.textPosSeg.children) b.classList.toggle('active', b.dataset.p === p);
  renderPreview();
  saveSettings();
});
els.textSize.addEventListener('input', () => {
  state.text.sizePct = +els.textSize.value;
  renderPreview();
  saveSettings();
});
els.textAutoColor.addEventListener('change', () => {
  state.text.autoColor = els.textAutoColor.checked;
  els.textColor.disabled = !state.text.autoColor;
  renderPreview();
  saveSettings();
});
els.textColor.addEventListener('input', () => {
  state.text.color = els.textColor.value;
  renderPreview();
  saveSettings();
});

function drawText(ctx, W, y, fontSize) {
  const txt = state.text.value.trim();
  if (!txt) return;
  const font = (s) => (ctx.font = `600 ${s}px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif`);
  let fs = fontSize;
  font(fs);
  // Shrink long lines to fit instead of overflowing.
  while (ctx.measureText(txt).width > W * 0.86 && fs > fontSize * 0.4) {
    fs *= 0.92;
    font(fs);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = state.text.autoColor ? autoTextColor() : state.text.color;
  ctx.fillText(txt, W / 2, y);
}

/* ---------- composite + preview + export ---------- */

function drawDevice(ctx, f, dx, dy, fw, fh) {
  const s = fw / f.w;
  // Screenshot goes BEHIND the frame through the transparent screen window.
  // It's drawn slightly larger than the window so its edges hide under the
  // opaque bezel (no seams), and clipped to the window's rounded shape so the
  // overhang can't bleed through the bezel's anti-aliased edge.
  if (state.screenshot) {
    const o = Math.max(2, 4 * s);
    const x = dx + (f.screenRect.x - o) * s;
    const y = dy + (f.screenRect.y - o) * s;
    const w = (f.screenRect.w + 2 * o) * s;
    const h = (f.screenRect.h + 2 * o) * s;
    // Drop shadow: cast by a window-shaped black block on an offscreen canvas
    // (a square caster's corners would poke past the frame silhouette through
    // the asset's soft semi-transparent edges).
    const caster = document.createElement('canvas');
    caster.width = Math.ceil(w);
    caster.height = Math.ceil(h);
    const cctx = caster.getContext('2d');
    roundedRectPath(cctx, 0, 0, w, h, (f.screenRect.radius + o) * s);
    cctx.fillStyle = '#000';
    cctx.fill();
    ctx.save();
    ctx.shadowColor = 'rgba(20, 28, 45, 0.28)';
    ctx.shadowBlur = 30 * s;
    ctx.shadowOffsetY = 14 * s;
    ctx.drawImage(caster, x, y);
    ctx.restore();
    // Screenshot itself: clipped to the window's rounded shape so the overhang
    // can't bleed through the bezel's anti-aliased edge.
    ctx.save();
    roundedRectPath(ctx, x, y, w, h, (f.screenRect.radius + o) * s);
    ctx.clip();
    ctx.drawImage(state.screenshot.img, x, y, w, h);
    ctx.restore();
  }
  ctx.drawImage(f.img, dx, dy, fw, fh);
}

function roundedRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderComposite(ctx, W, H, frame = state.frame) {
  drawBackground(ctx, W, H);
  const txt = state.text.value.trim();
  const fontSize = Math.max(W, H) * (state.text.sizePct / 100);
  const textBlock = txt ? fontSize * 1.1 + fontSize * 0.9 : 0; // text height + gap
  const f = frame;
  if (!f) {
    if (txt) drawText(ctx, W, fontSize * 1.1 + (H - fontSize) / 2, fontSize);
    return;
  }
  const margin = Math.max(W, H) * 0.07;
  // Full-fit scale for the device, then the user's size slider (100% = fills
  // the margins exactly). Scale derives from the screen rect's long side,
  // clamped so the whole frame body (plus text block) stays inside.
  const availLong = Math.max(W, H) - 2 * margin - textBlock;
  const screenLong = Math.max(f.screenRect.w, f.screenRect.h);
  const scale = Math.min(
    (availLong / screenLong) * (state.deviceSizePct / 100),
    (W - 2 * margin) / f.w,
    (H - 2 * margin - textBlock) / f.h
  );
  const fw = f.w * scale, fh = f.h * scale;
  const top = (H - textBlock - fh) / 2;
  const dy = top + (txt && state.text.pos === 'above' ? textBlock : 0);
  drawDevice(ctx, f, (W - fw) / 2, dy, fw, fh);
  if (txt) {
    const ty = state.text.pos === 'above'
      ? top + fontSize * 1.0
      : dy + fh + fontSize * 0.9 + fontSize * 0.95;
    drawText(ctx, W, ty, fontSize);
  }
}

function exportDims() {
  let w, h;
  if (els.presetSel.value === 'custom') {
    w = clamp(+els.customW.value || 0, 16, 6000);
    h = clamp(+els.customH.value || 0, 16, 6000);
  } else {
    const p = PRESETS[+els.presetSel.value];
    w = p.w; h = p.h;
  }
  if (state.orientation === 'landscape' && h > w) [w, h] = [h, w];
  return { w, h };
}

async function renderPreview() {
  const { w, h } = exportDims();
  const k = Math.min(1, 1000 / Math.max(w, h));
  els.preview.width = Math.round(w * k);
  els.preview.height = Math.round(h * k);
  // Vary mode: the preview shows the active item's assigned colour (falls
  // back to the selected finish until that frame has loaded).
  let frame = state.frame;
  if (state.varyFrames && state.activeIdx >= 0) {
    const v = variantForItem(state.activeIdx);
    if (v) frame = (await getFrame(v.url)) || state.frame;
  }
  renderComposite(els.preview.getContext('2d'), els.preview.width, els.preview.height, frame);
}

function buildPresets() {
  PRESETS.forEach((p, i) => {
    els.presetSel.append(new Option(p.name, p.custom ? 'custom' : String(i)));
  });
}

function renderExportCanvas(frame = state.frame) {
  const { w, h } = exportDims();
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  renderComposite(c.getContext('2d'), w, h, frame);
  return c;
}

function mockupFilename(w, h, variant, model = currentModel()) {
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'frame';
  const parts = ['mockup', slug(model?.name || '')];
  if (variant) parts.push(slug(variant.label)); // vary/multi-model: colour in the filename
  if (state.screenshot) parts.push(slug(state.screenshot.name.replace(/\.(png|jpe?g)$/i, '')));
  else parts.push(slug(currentVariant()?.label || ''));
  return `${parts.join('-')}-${w}x${h}.png`;
}

function downloadCanvas(c, filename) {
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}

els.presetSel.addEventListener('change', () => {
  els.customSize.hidden = els.presetSel.value !== 'custom';
  renderPreview();
  saveSettings();
});
for (const input of [els.customW, els.customH]) {
  input.addEventListener('input', () => {
    if (els.presetSel.value === 'custom') renderPreview();
    saveSettings();
  });
}

els.exportBtn.addEventListener('click', () => {
  const { w, h } = exportDims();
  downloadCanvas(renderExportCanvas(), mockupFilename(w, h));
  msg(`Exported ${w}×${h} PNG`, 'ok');
});

// One download per queued screenshot — per selected model, or per every
// model in the family with multi-model batch on. Settings stay locked while
// each screenshot's own colors drive the background; vary mode also cycles
// each model's finishes. Small delay between downloads so browsers treat
// them as separate files.
els.exportAllBtn.addEventListener('click', async () => {
  const { w, h } = exportDims();
  els.exportAllBtn.disabled = true;
  const models = state.batchAllModels
    ? currentFamily()?.models || []
    : [currentModel()].filter(Boolean);
  let n = 0;
  for (const m of models) {
    for (let i = 0; i < state.queue.length; i++) {
      setActive(i);
      const variant = variantForItem(i, m);
      const frame = (await getFrame(variant.url)) || state.frame;
      const nameVariant = state.varyFrames || state.batchAllModels ? variant : undefined;
      downloadCanvas(renderExportCanvas(frame), mockupFilename(w, h, nameVariant, m));
      n++;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  els.exportAllBtn.disabled = false;
  msg(`Exported ${n} PNGs at ${w}×${h}`, 'ok');
});

els.copyBtn.addEventListener('click', async () => {
  try {
    const blob = await new Promise((r) => renderExportCanvas().toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    msg('Copied PNG to clipboard', 'ok');
  } catch {
    msg('Copy failed — use Export PNG instead.', 'error');
  }
});

init();
