// Zero-dependency static server for the Screenshot Mockups tool.
// Serves public/, the frames/ library, and a /api/frames manifest built by
// walking frames/ at startup — new PNGs dropped into frames/ are picked up
// on the next server start with no code changes.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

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
