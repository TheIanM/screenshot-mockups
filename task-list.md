# Task List — Screenshot Mockups web app

Goal: internal web app that composites an uploaded screenshot into a device
frame over an auto-generated minimalist background (colors from the screenshot),
with optional text overlay, exported at App Store Connect resolutions.
Zero dependencies: Node static server + client-side Canvas.

## Steps

- [x] 1. New git repo (`git init`) + task branch `screenshot-mockups-app`,
      `.gitignore`, `README.md` → verify: `git branch --show-current`
- [x] 2. Verified frame transparency: all sampled frames have alpha 0 at
      center (transparent screen window). Bonus: flood-fill screen rects equal
      each device's native screenshot resolution (iPhone 16: 1179×2556,
      17 Pro Max: 1320×2868, iPad Air 13": 2048×2732, Watch 46mm: 416×496),
      so screenshots composite 1:1.
- [x] 3. `server.js` verified: `node --check`, 134 frames in manifest,
      PNG serving 200, path traversal guarded (404).
- [x] 4. UI + composite pipeline verified in-browser (IAB): upload through
      real file-input path, manifest-driven pickers, flood-fill detection
      matches Node-side reference exactly.
- [x] 5. Palette extraction picks dominant colors correctly (test image:
      indigo #346cca, white cards #f6f6f6, coral accent #ff6f61 all found);
      Mist / Glow / Duo variants render.
- [x] 6. Optional text overlay: caption renders above/below device,
      auto-derived dark color or manual, shrink-to-fit, included in export.
- [x] 7. Export verified: PNG written at exact preset dimensions
      (1320×2868 confirmed with `file`); custom W×H supported.
- [x] 8. End-to-end browser test done; committed on task branch.

## Round 2 (batch + QoL)

- [x] Batch mode: multi-file input + folder browse (`webkitdirectory`) +
      multi-file drop; queue filmstrip (activate / remove); Export all
      renders each item at full preset size with settings locked — each
      screenshot's own palette still drives its background. Verified: 3-item
      queue, per-item export canvases at 1320×2868 with distinct screen
      pixels, orientation stays locked while switching items.
- [x] Device-size slider (60–100%, default 78 = fit*0.78). Verified: device
      top edge moves between 60% and 100%.
- [x] localStorage settings memory (`mockup-settings-v1`): family/model/
      variant/orientation/bg/text/device size/preset/custom size. Verified:
      caption + slider + preset survive a reload. Queue contents are not
      persisted (files can't be re-read without IndexedDB — deliberate skip).
- [x] Copy PNG button (ClipboardItem). Verified API path + graceful error
      path; automation context denies clipboard write ("Document is not
      focused") — expected to work in a focused real browser.
- [x] Rescan frames folder button (`/api/rescan` re-walks frames/, preserves
      current selection where frames still exist). Verified: 134 frames,
      selection kept.

## Round 3 (vary frame colour per screenshot)

- [x] "Vary frame colour per screenshot" checkbox in Device section. When on,
      queue item i gets the selected finish, then following finishes in
      dropdown order, cycling (Black → Pink → Teal …). Off = fixed finish.
      The Finish select picks the starting colour.
- [x] Frame cache (`getFrame`, one load + screen detection per frame URL);
      frame passed as a render param so preview and export can differ from
      the dropdown selection.
- [x] Preview is WYSIWYG per item: switching queue items shows the assigned
      colour (verified rim pixels: gray/pink/teal). Export filenames include
      the colour when vary is on (`mockup-iphone-16-pink-portrait-…`).
- [x] Checkbox state persists in localStorage. Verified end-to-end.

## Round 4 (multi-model batch)

- [x] "Export all: every model in family" checkbox: Export all iterates every
      model in the current family × every queued screenshot (2 shots ×
      8 Phone models = "Export all (16)"). Preview keeps showing the selected
      single model by design.
- [x] Per-model finish matching: the selected finish's colour name is matched
      on each model ("Black" → Black / Black Titanium on the Pros); models
      without it fall back to their first variant (17 Pro → Cosmic Orange,
      iPhone Air → Cloud White). Vary mode cycles each model's own finishes
      from that matched start.
- [x] Verified: colour match across all 8 phone models, full-size renders per
      model with distinct rims, filenames carry model + colour, vary+multi
      combinations, checkbox persistence.

## Round 5 (Flatten PNG mode)

- [x] Mode switcher (Mockups | Flatten PNG) at the top of the sidebar; panels
      and stage canvas toggle per mode. Mockup stage drag-drop is inert in
      flatten mode.
- [x] Flatten: drop/browse a PNG → preview over chosen background colour
      (default white) → "Flatten & download" merges onto the colour, strips
      alpha bytes client-side, and POSTs raw RGB to `POST /api/png`, which
      re-encodes as truecolor PNG (colour type 2, zlib + hand-rolled CRC32).
      Rationale: canvas `toBlob` PNGs are ALWAYS RGBA-encoded, so the alpha
      channel would survive a client-only export.
- [x] Verified: `file` reports the output as "8-bit/color RGB, non-interlaced"
      (was RGBA), server validation rejects dimension/payload mismatches
      (400), previously-transparent screen window reads white, 1359×2736
      round-trip at full resolution.
- [x] Bug found in browser test: flatten panel's `hidden` attribute was never
      toggled (CSS-only switching couldn't override the UA stylesheet) —
      setMode now toggles it.

## Round 6 (IAP rejection diagnosis + resize to ASC sizes)

Diagnosis of IAP review screenshot rejection (files: IMG_1337.PNG raw,
IMG_1337-flattened.png, accepted example 2622x1206bb.png):

- Raw file: 1290×2796, 16-bit RGB (colour type 2, depth 16) — NO alpha.
  Flattened: same dims, 8-bit RGB — NO alpha. Alpha was never the problem.
- Apple's own stored copy of an ACCEPTED IAP screenshot (2622×1206 "bb"
  file) is even RGBA — alpha isn't what triggers rejection.
- 1290×2796 IS a listed 6.9" spec per Apple's screenshot specifications page,
  but the IAP review screenshot must match a spec THE APP supports; size
  mismatches produce the dimensions rejection. Accepted example is 6.3"
  (2622×1206).
- TODO for user: check the exact ASC error text and which display size the
  water bottle app's screenshot set uses.

- [x] Resize dropdown in Flatten mode: exact ASC sizes (6.9" 1320×2868,
      6.9" alt 1290×2796, 6.3" 1206×2622, 6.3" alt 1179×2556, 6.1"
      1170×2532, iPad 13" 2064×2752); landscape images auto-swap to the
      landscape target. Scale-to-fit + centre, padded with the background
      colour. Filename gains output dims. Verified: 1290×2796 alpha source →
      1206×2622 8-bit RGB output, content + padding correct.

## Round 7 (IAP rejection continues)

- User tried 1320×2868 and 1206×2622 flattened files — still "The dimensions
  of one or more screenshots are wrong". Both files verified byte-perfect
  (exact listed sizes, 8-bit RGB, no alpha), so the files comply with the
  published spec.
- Open theories: superseded by the evidence table below. Both orientations
  and all file variations have been rejected at least once on the water
  bottle app; all acceptances are landscape on WILDxCARD.
- Evidence table (accepted ✅ / rejected ❌):
  IMG_1337 raw        1290×2796 portrait 16-RGB  no-alpha  ❌ (water bottle)
  IMG_1337 flattened  1290×2796 portrait  8-RGB  no-alpha  ❌ (water bottle)
  ...-1320x2868 flat  1320×2868 portrait  8-RGB  no-alpha  ❌ (water bottle)
  ...-1206x2622 flat  1206×2622 portrait  8-RGB  no-alpha  ❌ (water bottle)
  Simulator shot      2622×1206 landscape 8-RGBA yes      ❌ (water bottle)
  IAP-View.png        2796×1290 landscape 8-RGBA yes      ✅ (WILDxCARD)
  2622x1206bb.png     2622×1206 landscape 8-RGBA yes      ✅ (WILDxCARD, ASC-stored)
- [x] Added forced Portrait / Landscape groups to the resize dropdown
  (values prefixed p:/l: bypass orientation auto-match). Verified: portrait
  source → forced 2868×1320 with side padding.
- [x] New accepted data point: IAP-View.png (WILDxCARD, original of an
  accepted IAP screenshot) = 2796×1290 LANDSCAPE, 8-bit RGBA with alpha,
  native iPhone capture (same iCCP/cICP/pHYs chunk fingerprint as IMG_1337).
  Accepted set is now three-for-three landscape-with-alpha; the water bottle
  app has rejected 6 files spanning both orientations, 4 sizes, 16/8-bit,
  alpha and no alpha. Next diagnostic: upload a known-accepted file
  (IAP-View.png or 2622x1206bb.png) to the water bottle IAP — its result
  cleanly splits "app/IAP state problem" from "size-set mismatch".
- [ ] Decisive experiment for user: upload the known-good bb.png itself to
  the water bottle IAP. If even that fails → app/IAP state or ASC-side
  issue: delete all attached screenshots on the IAP, try another browser,
  else contact ASC support (matches forum thread 841154). Also check what
  triggers the error: immediately on file pick vs on save of the IAP.
  And confirm which display sizes the water bottle app's own screenshot
  set uses.

## Round 8 (packaging for agents + publish)

- [x] `AGENTS.md`: run instructions + smoke test, full HTTP API contracts
      (`/api/frames` manifest shape, `/api/rescan`, `/frames/*`, `/api/png`
      request/response/limits/errors), UI element IDs for browser automation
      (upload via DataTransfer pattern, all section controls, export presets
      and filename convention), frames filename convention + rescan, gotchas
      (HEIC, browser-only compositing, IAP screenshot findings pointer).
- [x] Smoke-tested the documented commands verbatim: manifest curl returns
      JSON; POST /api/png 3×2 RGB round trip → 200, "8-bit/color RGB".
- [x] README points to AGENTS.md for agent usage.
- [x] Published privately: `gh repo create screenshot-mockups --private`,
      remote `origin` → git@github.com:TheIanM/screenshot-mockups.git,
      branch `screenshot-mockups-app` pushed. Frames = 45MB (per-file max
      ~564KB, well under GitHub limits).

## Round 9 (Mac support)

- [x] New **Macs** device family: copied the user-supplied MacBook Pro 14"
      Silver bezel PNG into
      `frames/Macs/MacBook Pro 14-inch/MacBook Pro 14-inch - Silver - Landscape.png`
      (1930×1270 RGBA). Verified pre-integration that the transparent screen
      window detects cleanly — flood fill from center gives 1510×992 at
      (210,139), exactly half the display's native 3024×1964, with no leak
      through the notch; saneRect accepts it. No code changes needed for
      detection.
- [x] Mac export presets added (Apple's accepted Mac sizes, 16:10):
      1440×900, 2560×1600, 2880×1800. Presets are landscape-defined; the
      Mac frame auto-corrects orientation to landscape via the existing
      variant-orientation fallback in buildVariantOptions.
- [x] Browser-verified end to end: Mac-sized upload auto-flips orientation
      to landscape, Macs family/model/variant wire up, all three Mac presets
      export their exact dimensions (1440×900 / 2560×1600 / 2880×1800),
      composite renders with the notch overlaying the screenshot correctly,
      background derives from the screenshot. Visual check done.
- Note: the frame is an @1x asset — screenshots composite at half native
  resolution, which is fine for mockups. More Mac finishes/models can be
  added by dropping more bezels into frames/Macs/ following the same name
  convention.

## Decisions / notes

- Frames have transparent screen windows; screenshot is drawn BEHIND the
  frame. Detection is runtime (flood fill from center, alpha < 16), cached
  per frame URL; fallback scans center lines.
- Screen window corner radius is measured from the frame's alpha at detection
  time (single row scan, circle-equation solve). The screenshot is clipped to
  that rounded shape — required because the frame assets have soft
  semi-transparent edges that a square screenshot edge would bleed through.
- Drop shadow is cast from a window-shaped offscreen block, not a square
  rect — square casters poked past the device silhouette at the corners.
- Screenshot is outset ~4px so its edges hide under the opaque bezel (no
  background-colored hairlines at the window edge).
- HEIC uploads unsupported by browsers → UI warns, README documents.
- One screenshot at a time; batch processing is a possible follow-up.
- Repo has no remote; user decides when to add one / merge to main.
