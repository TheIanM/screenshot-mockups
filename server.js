// Zero-dependency static server for the Screenshot Mockups tool.
// Serves public/, the frames/ library, and a /api/frames manifest built by
// walking frames/ at startup — new PNGs dropped into frames/ are picked up
// on the next server start with no code changes.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const FRAMES_DIR = path.join(ROOT, 'frames');
const PORT = process.env.PORT || 4173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json',
};

// Read width/height straight from the PNG IHDR chunk (always the first chunk,
// fixed layout) so orientation comes from the actual image, not the filename.
function pngSize(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(24);
  fs.readSync(fd, head, 0, 24, 0);
  fs.closeSync(fd);
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

function buildManifest() {
  const familyOrder = ['Phones', 'Watches', 'iPads'];
  const familyDisplay = { ipads: 'iPads', phones: 'Phones', watches: 'Watches' };
  const models = new Map(); // family -> Map(model -> variants[])

  const all = fs.readdirSync(FRAMES_DIR, { recursive: true });
  for (const rel of all) {
    if (!rel.toLowerCase().endsWith('.png')) continue;
    const full = path.join(FRAMES_DIR, rel);
    if (!fs.statSync(full).isFile()) continue;

    // Filename layout: "<Model> - <variant description>.png"
    const base = path.basename(rel, '.png');
    const dash = base.indexOf(' - ');
    const model = dash === -1 ? base : base.slice(0, dash);
    const label = dash === -1 ? base : base.slice(dash + 3);
    const { w, h } = pngSize(full);

    const topDir = rel.split(path.sep)[0];
    const family = familyDisplay[topDir.toLowerCase()] || topDir;
    if (!models.has(family)) models.set(family, new Map());
    if (!models.get(family).has(model)) models.get(family).set(model, []);
    models.get(family).get(model).push({
      label,
      url: '/frames/' + rel.split(path.sep).map(encodeURIComponent).join('/'),
      w,
      h,
      orientation: w === h ? 'square' : w > h ? 'landscape' : 'portrait',
    });
  }

  const families = [...models.entries()].map(([name, mmap]) => ({
    name,
    models: [...mmap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([model, variants]) => ({
        name: model,
        variants: variants.sort((a, b) => a.label.localeCompare(b.label)),
      })),
  }));
  families.sort((a, b) => {
    const ia = familyOrder.indexOf(a.name), ib = familyOrder.indexOf(b.name);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return { families };
}

let MANIFEST = buildManifest();

// --- minimal PNG encoder for truecolor (colour type 2, NO alpha channel) ---
// Canvas exports are always RGBA, so the browser sends raw RGB pixels here
// and gets back a PNG with the alpha channel physically absent from the file.

const CRC_TABLE = [...Array(256)].map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodeRgbPng(rgb, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolor, no alpha
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);

  if (url === '/api/frames') {
    return send(res, 200, JSON.stringify(MANIFEST), MIME['.json']);
  }

  // Re-walk frames/ (new PNGs dropped in are picked up without a restart).
  if (url === '/api/rescan') {
    MANIFEST = buildManifest();
    console.log('Frames rescanned:', MANIFEST.families.reduce(
      (n, f) => n + f.models.reduce((m, mod) => m + mod.variants.length, 0), 0), 'frames');
    return send(res, 200, JSON.stringify(MANIFEST), MIME['.json']);
  }

  // Flatten endpoint: browser sends raw RGB pixels (base64) after merging a
  // PNG onto a background colour; we re-encode as truecolor PNG (no alpha).
  if (url === '/api/png' && req.method === 'POST') {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 96 * 1024 * 1024) req.destroy(); // ~64MP worth of RGB
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const { width, height, data } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const bytes = Buffer.byteLength(data || '', 'base64');
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
            || width * height > 64e6 || bytes !== width * height * 3) {
          throw new Error('dimensions/payload mismatch');
        }
        const body = encodeRgbPng(Buffer.from(data, 'base64'), width, height);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': body.length });
        res.end(body);
      } catch (e) {
        send(res, 400, 'Bad request: ' + e.message, 'text/plain');
      }
    });
    return;
  }

  if (url.startsWith('/frames/')) {
    // Resolve inside FRAMES_DIR only; anything else is a 404.
    const file = path.normalize(path.join(FRAMES_DIR, url.slice('/frames/'.length)));
    if (!file.startsWith(FRAMES_DIR + path.sep) || !file.toLowerCase().endsWith('.png')) {
      return send(res, 404, 'Not found', 'text/plain');
    }
    return serveFile(res, file);
  }

  const publicFile = path.normalize(
    path.join(PUBLIC_DIR, url === '/' ? 'index.html' : url.slice(1))
  );
  if (publicFile.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(publicFile)) {
    return serveFile(res, publicFile);
  }
  send(res, 404, 'Not found', 'text/plain');
});

server.listen(PORT, () => {
  const count = MANIFEST.families.reduce(
    (n, f) => n + f.models.reduce((m, mod) => m + mod.variants.length, 0), 0);
  console.log(`Screenshot Mockups running → http://localhost:${PORT}  (${count} frames)`);
});
