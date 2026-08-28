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
  { name: 'Custom…', custom: true },
];

// Neutral base used before any screenshot (and its palette) exists.
const DEFAULT_BASE = '#8aa2c8';

const state = {
  frame: null,      // { img, w, h, screenRect: {x,y,w,h}, url }
  screenshot: null, // { img, w, h, name }
  palette: [],      // hex strings, dominant first
  orientation: 'portrait',
  bg: { variant: 0, override: false, color: '#d7dfe9' },
  text: { value: '', pos: 'above', sizePct: 4.5, autoColor: true, color: '#3a4353' },
};

const $ = (id) => document.getElementById(id);
const els = {
  familySel: $('familySel'), modelSel: $('modelSel'), variantSel: $('variantSel'),
  orientSeg: $('orientSeg'), dropzone: $('dropzone'), browseBtn: $('browseBtn'),
  fileInput: $('fileInput'), msg: $('msg'), swatches: $('swatches'),
  bgOverrideChk: $('bgOverrideChk'), bgOverrideColor: $('bgOverrideColor'),
  textInput: $('textInput'), textPosSeg: $('textPosSeg'), textSize: $('textSize'),
  textAutoColor: $('textAutoColor'), textColor: $('textColor'),
  presetSel: $('presetSel'), customSize: $('customSize'),
  customW: $('customW'), customH: $('customH'), exportBtn: $('exportBtn'),
  preview: $('preview'),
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

async function init() {
  manifest = (await (await fetch('/api/frames')).json()).families;
  for (const f of manifest) {
    els.familySel.append(new Option(f.name, f.name));
  }
  fillModels();
  buildVariantOptions();
  buildPresets();
  buildSwatches();
  loadVariant();
  renderPreview();
}

function fillModels() {
  els.modelSel.innerHTML = '';
  for (const m of currentFamily()?.models || []) els.modelSel.append(new Option(m.name, m.name));
}

// Variant list filtered by orientation; if the model has no frames in the
// chosen orientation (e.g. watch + landscape), fall back to all and correct
// the orientation toggle.
function buildVariantOptions() {
  const model = currentModel();
  if (!model) return;
  let variants = model.variants.filter((v) => v.orientation === state.orientation);
  if (!variants.length) {
    variants = model.variants;
    setOrientationSeg(variants[0].orientation);
    state.orientation = variants[0].orientation;
  }
  const prev = els.variantSel.value;
  els.variantSel.innerHTML = '';
  for (const v of variants) els.variantSel.append(new Option(v.label, v.url));
  if ([...els.variantSel.options].some((o) => o.value === prev)) els.variantSel.value = prev;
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
});
els.modelSel.addEventListener('change', () => {
  buildVariantOptions();
  loadVariant();
  renderPreview();
});
els.variantSel.addEventListener('change', () => { loadVariant(); renderPreview(); });
els.orientSeg.addEventListener('click', (e) => {
  const o = e.target.dataset?.o;
  if (o) setOrientation(o);
});

/* ---------- frame loading + screen detection ---------- */

const rectCache = new Map(); // frame url -> screen rect

function loadVariant() {
  const v = currentVariant();
  if (!v) return;
  const img = new Image();
  img.onload = () => {
    state.frame = {
      img,
      w: img.naturalWidth,
      h: img.naturalHeight,
      screenRect: detectScreenRect(img, v.url),
      url: v.url,
    };
    renderPreview();
  };
  img.onerror = () => msg('Could not load frame: ' + v.url, 'error');
  img.src = v.url;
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

/* ---------- screenshot upload + palette ---------- */

function loadScreenshot(file) {
  if (!file) return;
  const isHeic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
  if (isHeic) {
    msg("HEIC can't be decoded by browsers — export the screenshot as PNG or JPEG first.", 'error');
    return;
  }
  if (!/image\/(png|jpeg)/.test(file.type)) {
    msg('Please use a PNG or JPEG screenshot.', 'error');
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    state.screenshot = { img, w: img.naturalWidth, h: img.naturalHeight, name: file.name };
    state.palette = extractPalette(img);
    msg(`Loaded ${file.name}`, 'ok');
    // Match frame orientation to the screenshot unless the model has no such frames.
    const want = img.naturalHeight >= img.naturalWidth ? 'portrait' : 'landscape';
    if (want !== state.orientation) setOrientation(want);
    else renderPreview();
  };
  img.onerror = () => msg('Could not decode that image.', 'error');
  img.src = url;
}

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

els.browseBtn.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', () => loadScreenshot(els.fileInput.files[0]));
for (const zone of [els.dropzone, $('stage')]) {
  zone.addEventListener('dragover', (e) => { e.preventDefault(); els.dropzone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => els.dropzone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropzone.classList.remove('drag');
    loadScreenshot(e.dataTransfer.files[0]);
  });
}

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
    });
    els.swatches.append(b);
  });
}

els.bgOverrideChk.addEventListener('change', () => {
  state.bg.override = els.bgOverrideChk.checked;
  els.bgOverrideColor.disabled = !state.bg.override;
  renderPreview();
});
els.bgOverrideColor.addEventListener('input', () => {
  state.bg.color = els.bgOverrideColor.value;
  renderPreview();
});

/* ---------- text overlay ---------- */

function autoTextColor() {
  const { h, s } = hexToHsl(baseColor());
  return hsl(h, Math.min(s, 45), 27);
}

els.textInput.addEventListener('input', () => {
  state.text.value = els.textInput.value;
  renderPreview();
});
els.textPosSeg.addEventListener('click', (e) => {
  const p = e.target.dataset?.p;
  if (!p) return;
  state.text.pos = p;
  for (const b of els.textPosSeg.children) b.classList.toggle('active', b.dataset.p === p);
  renderPreview();
});
els.textSize.addEventListener('input', () => {
  state.text.sizePct = +els.textSize.value;
  renderPreview();
});
els.textAutoColor.addEventListener('change', () => {
  state.text.autoColor = els.textAutoColor.checked;
  els.textColor.disabled = !state.text.autoColor;
  renderPreview();
});
els.textColor.addEventListener('input', () => {
  state.text.color = els.textColor.value;
  renderPreview();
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

function renderComposite(ctx, W, H) {
  drawBackground(ctx, W, H);
  const txt = state.text.value.trim();
  const fontSize = Math.max(W, H) * (state.text.sizePct / 100);
  const textBlock = txt ? fontSize * 1.1 + fontSize * 0.9 : 0; // text height + gap
  const f = state.frame;
  if (!f) {
    if (txt) drawText(ctx, W, fontSize * 1.1 + (H - fontSize) / 2, fontSize);
    return;
  }
  const margin = Math.max(W, H) * 0.07;
  // Fit the device: scale from the screen rect's long side, then clamp so the
  // whole frame body (plus text block) stays inside the margins.
  const availLong = Math.max(W, H) - 2 * margin - textBlock;
  const screenLong = Math.max(f.screenRect.w, f.screenRect.h);
  const scale = Math.min(
    availLong / screenLong,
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

function renderPreview() {
  const { w, h } = exportDims();
  const k = Math.min(1, 1000 / Math.max(w, h));
  els.preview.width = Math.round(w * k);
  els.preview.height = Math.round(h * k);
  renderComposite(els.preview.getContext('2d'), els.preview.width, els.preview.height);
}

function buildPresets() {
  PRESETS.forEach((p, i) => {
    els.presetSel.append(new Option(p.name, p.custom ? 'custom' : String(i)));
  });
}

els.presetSel.addEventListener('change', () => {
  els.customSize.hidden = els.presetSel.value !== 'custom';
  renderPreview();
});
for (const input of [els.customW, els.customH]) {
  input.addEventListener('input', () => { if (els.presetSel.value === 'custom') renderPreview(); });
}

els.exportBtn.addEventListener('click', () => {
  const { w, h } = exportDims();
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  renderComposite(c.getContext('2d'), w, h);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'frame';
    const v = currentVariant();
    a.download = `mockup-${slug(currentModel()?.name || '')}-${slug(v?.label || '')}-${w}x${h}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    msg(`Exported ${w}×${h} PNG`, 'ok');
  }, 'image/png');
});

init();
