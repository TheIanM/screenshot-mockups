# AGENTS.md — Screenshot Mockups

Instructions for AI agents running or driving this tool. Humans: see `README.md`.

## What this is

A zero-dependency local web tool with two modes:

- **Mockups** — composites app screenshots into real device frames (PNGs in
  `frames/`) over auto-generated backgrounds derived from each screenshot's
  own colors, with optional captions, batch export across a queue and across
  every model in a device family, at App Store Connect sizes. **All
  compositing is client-side Canvas (`public/app.js`)** — generating mockups
  requires driving a real browser; there is no server-side renderer.
- **Flatten PNG** — removes a PNG's alpha channel (transparent areas merged
  onto a chosen color) and re-encodes as truecolor RGB PNG. The re-encode is
  server-side because canvas exports are always RGBA-encoded, and App Store
  Connect wants alpha-free files.

No npm install, no build step. Requires only Node.

## Run it

```sh
node server.js        # → http://localhost:4173  (PORT env var overrides)
```

Smoke test:

```sh
curl -s http://localhost:4173/api/frames | head -c 200   # JSON manifest, expect {"families":[...
```

Stop: kill the `node server.js` process listening on port 4173.

## HTTP API

### GET /api/frames

Frame manifest, built by walking `frames/` at server start. Shape:

```json
{"families":[{"name":"Phones","models":[{"name":"iPhone 16","variants":[
  {"label":"Black - Portrait","url":"/frames/Phones/iphone16/iPhone%2016/iPhone%2016%20-%20Black%20-%20Portrait.png","w":1359,"h":2736,"orientation":"portrait"}]}]}]}
```

`orientation` is `portrait` | `landscape` | `square`, read from the PNG IHDR,
not the filename. `url` values are already URL-encoded — use them as-is.

### GET /api/rescan

Re-walks `frames/` (picks up newly dropped frames without a server restart)
and returns the fresh manifest.

### GET /frames/&lt;path&gt;

Serves frame PNGs from `frames/` only (path-sanitized, `.png` only, 404 otherwise).

### POST /api/png  (flatten)

Request body: JSON `{"width": <int>, "height": <int>, "data": "<base64>"}` where
`data` base64-decodes to exactly `width * height * 3` bytes of row-major RGB.

Limits: ≤ 64,000,000 pixels, request body ≤ 96 MB; violations and dimension/
payload mismatches get a 400.

Response: the same image as a PNG — 8-bit truecolor, colour type 2, **no alpha
channel present in the file**.

Caveat: the caller must decode its PNG to raw RGB first. The UI's Flatten mode
does that in the browser and is the easy path; use this endpoint directly only
if you already have (or can produce) raw RGB.

## Driving the UI (browser-capable agents)

Open `http://localhost:4173`. Switch modes with the `#modeSeg` buttons
(`data-mode="mockup" | "flatten"`). All element IDs live in `public/index.html`.

Mockups mode — key controls:

- Upload: `#fileInput` (multiple PNG/JPEG) or `#folderInput` (whole folder).
  Headless-friendly: build a `DataTransfer` with `File` objects, assign to
  `input.files`, dispatch a `change` event — the page fills the queue itself.
- Device: `#familySel`, `#modelSel`, `#variantSel` (option values are frame
  URLs), `#orientSeg button[data-o="portrait|landscape"]`, `#deviceSize`
  (range 60–100, % of available space), `#varyFramesChk` (cycle frame colors
  per queued screenshot), `#batchAllModelsChk` (Export all covers every model
  in the family), `#rescanBtn`.
- Background: `#swatches button` (Mist / Glow / Duo), `#bgOverrideChk` +
  `#bgOverrideColor` for a fixed color.
- Text overlay: `#textInput`, `#textPosSeg button[data-p="above|below"]`,
  `#textSize` (range 2–10, % of canvas long edge), `#textAutoColor` +
  `#textColor`.
- Export: `#presetSel` (values `"0"`–`"4"`, or `"custom"` with `#customW` /
  `#customH`), `#exportBtn` (downloads one PNG), `#exportAllBtn` (one download
  per queued screenshot × model; browser may ask permission for multiple
  downloads), `#copyBtn` (clipboard).
- Live preview canvas: `#preview` — WYSIWYG with what exports produce.

Export presets: 1320×2868, 1290×2796, 1284×2778, 2064×2752, 2048×2732,
Mac: 1440×900, 2560×1600, 2880×1800 (+ custom). Orientation follows the
selected frame. Filenames:
`mockup-<model>-[<color>-]<screenshot>-<WxH>.png` (color appears when vary
mode or multi-model batch is on).

Flatten mode: `#flattenInput` (single PNG) → `#flattenColor` (merge color) →
optional `#flattenResize` (exact ASC sizes; option values may be prefixed
`p:` / `l:` to force portrait/landscape output) → `#flattenBtn` downloads
`<name>[-<WxH>]-flattened.png`.

## Adding device frames

Drop PNGs anywhere under `frames/` — the first folder level becomes the
device family (Phones, Watches, iPads, Macs, …). Name files
`<Model> - <variant> - <Orientation>.png`
(the manifest parser splits the filename on the first `" - "`), then
`curl http://localhost:4173/api/rescan` (or click "Rescan frames folder").

Frame PNGs must have a **transparent screen window** — the app detects it at
runtime (flood fill from the image center over alpha < 16) and measures the
window's corner radius from the alpha channel. No per-frame configuration
exists or is needed.

## Gotchas

- Screenshots must be PNG or JPEG; browsers cannot decode HEIC (the UI skips
  such files with a message).
- Mockup compositing is browser-only. Agents without browser automation can
  still use `/api/frames`, `/api/rescan`, `/frames/*`, and `/api/png`.
- App Store Connect IAP review screenshots: alpha is **not** what gets
  rejected in practice (accepted files had alpha channels); dimension-set
  matching per app and orientation are the sharp edges. Full diagnosis
  history: `task-list.md`, Rounds 6–7.

## Repo state

Work happens on branch `screenshot-mockups-app`; `main` does not exist yet —
everything is on the task branch. Remote: `origin` →
`https://github.com/TheIanM/screenshot-mockups.git`
(**private**; pushes use the `gh` credential helper — `gh auth setup-git`).
`task-list.md` documents every feature round and decision; read it before
changing the compositing or detection logic.
