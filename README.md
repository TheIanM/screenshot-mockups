# Screenshot Mockups

Internal tool with two modes:

- **Mockups** — drop in an app screenshot, get back an App Store-ready mockup:
  screenshot composited into a real device frame over an auto-generated
  minimalist background derived from the screenshot's own colors. Batch
  export across the queue and across every model in a device family.
  Optional text overlay.
- **Flatten PNG** — drops a PNG's alpha channel: transparent areas are merged
  onto a colour of your choice and the file is re-encoded as truecolor RGB
  (colour type 2 — the alpha channel is physically absent from the output,
  which is what App Store Connect requires; a canvas-exported PNG would still
  be RGBA).

Zero dependencies, no build step.

AI agents: see **[AGENTS.md](AGENTS.md)** for run instructions, the HTTP API
contracts, and UI element IDs for browser automation.

## Run

```sh
node server.js
# → http://localhost:4173
```

Requires Node (any recent version). Frames are served from the local `frames/`
folder; new frame PNGs dropped in there are picked up via the "Rescan frames
folder" button (filenames are parsed as `Model - Colour - Orientation.png`).

## Notes

- Mockup screenshots must be **PNG or JPEG** — browsers cannot decode HEIC, so
  export your screenshots (or set the simulator to save PNGs) before uploading.
- All compositing happens in the browser via Canvas; uploaded screenshots never
  leave your machine. Flatten mode sends raw pixels to the local server only
  (localhost → localhost) for alpha-free PNG re-encoding.
- Published privately at
  [github.com/TheIanM/screenshot-mockups](https://github.com/TheIanM/screenshot-mockups).
