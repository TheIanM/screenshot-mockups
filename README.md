# Screenshot Mockups

Internal tool: drop in an app screenshot, get back an App Store-ready mockup —
screenshot composited into a real device frame over an auto-generated minimalist
background derived from the screenshot's own colors. Optional text overlay.
Zero dependencies, no build step.

## Run

```sh
node server.js
# → http://localhost:4173
```

Requires Node (any recent version). Frames are served from the local `frames/`
folder; new frame PNGs dropped in there are picked up automatically (filenames
are parsed as `Model - Color - Orientation.png`).

## Notes

- Screenshots must be **PNG or JPEG** — browsers cannot decode HEIC, so export
  your screenshots (or set the simulator to save PNGs) before uploading.
- All compositing happens in the browser via Canvas; uploaded screenshots never
  leave your machine.
- No remote is configured yet. When you want one:
  `git remote add origin <url> && git push -u origin screenshot-mockups-app`
