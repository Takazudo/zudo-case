# Viewer provenance

Current-assembly viewers for `zudo-block-v2-7U40HP` and `10BOX-v2`, served from the preview origin under `/previews/viewer/`.

The donor is the private zzmod repository: `https://github.com/zudolab/zzmod`. Pinned refs are develop `fe9d781d55778a000e6028cd4aaf2fe054228a77` and main `ae7691a99e6535cce6e12b64ac79e2ee94e0170f`. Every donor file used here has identical blobs on both refs. The donor snapshot record is in `engineering/viewer/zzmod-reference/` (`provenance.json`, `file-inventory.json`, `SHA256SUMS`).

The tables below give the sha256 of each **donor** file. A file marked "verbatim" has the same bytes as its donor. A file marked "adapted" was edited as described.

## Vendored three.js r180 (MIT, `vendor/LICENSE`)

| Published file | Donor path | Donor sha256 | Status |
|---|---|---|---|
| `shared/vendor/three.module.js` | `static/zudo-viewers/case/vendor/three.module.js` | `7e3f279cfbe02600a507abfa0930564292412d05bcaf854a6f6783b9bb84c71f` | verbatim |
| `shared/vendor/three.core.js` | `static/zudo-viewers/case/vendor/three.core.js` | `7be0e00456c1736162fd6afa07315c13e9ceecbe6247128bfd453efb27585fe7` | verbatim |
| `shared/vendor/OrbitControls.js` | `static/zudo-viewers/case/vendor/OrbitControls.js` | `6703038446271c5a97306c298613b39140be522130605875213d7303f18fcdc5` | verbatim |
| `shared/vendor/RoomEnvironment.js` | `static/zudo-viewers/case/vendor/RoomEnvironment.js` | `49c42c3e14e4a71ac7641891a1699a66c1a1b85bc55dc0467581aeafb0e320dc` | verbatim |
| `shared/vendor/LICENSE` | `static/zudo-viewers/case/vendor/LICENSE` | `da421a2efc51f026964b5c556d50102769d26502d4e0f85f599b1336e26a15f9` | verbatim (three.js MIT license) |

These donor vendor modules were not copied because the viewers do not use them: STLLoader, SVGLoader and BufferGeometryUtils.

## Shared modules

| Published file | Donor path | Donor sha256 | Status |
|---|---|---|---|
| `shared/appearance.js` | `static/zudo-viewers/case/appearance.js` | `2d231de01cb78cc27b84696c7699cfd1a9656b380e538d6cc1995f94727b40a7` | adapted (see below) |
| `shared/appearance.css` | `static/zudo-viewers/case/appearance.css` | `c068ebcdb66742afd70dc35a4ab695afe6deedc21c4c1d4134e0ccadaf009eb2` | adapted: header comment only |
| `shared/viewer-ui.css` | `static/zudo-viewers/case/viewer-ui.css` | `110afa876931bc22c5c92032aabb40c380b2c0d3a6a1c8de916b8d43a8679bbf` | adapted: donor rail-colour chip rules removed |
| `shared/dimension-guide.js` | `static/zudo-viewers/case/dimension-guide.js` | `baf4e06becf8e6812e4e33bf409dc50376f7e5795b9c6f15992c80f2f2008f4b` | adapted (see below) |
| `shared/dimension-guide.css` | `static/zudo-viewers/case/dimension-guide.css` | `696f1f4ffe6b4b7e2e95d181e49cacf3a497b7f173e707e1564163b07d88b3f0` | verbatim |
| `shared/viewer-locale.js` | `static/zudo-viewers/viewer-locale.js` + `static/zudo-viewers/case/viewer-copy.js` | `f1268a0adc49ea8d2e80edfa07199daa321293b70fb0470c5bd547087e0a6e84` / `f427d559ea0cb208ec6b268bbe432a1708d5b14cca8fbce24c52aa0ae95d3abb` | adapted (see below) |
| `shared/case-viewer.css` | `static/zudo-viewers/tenbox/tenbox.css` (selection label / status rules) | `3c68663949161e9d32b685e65d54940ccd8e8489208342d7bce5e37095d55f78` | adapted, plus new layout rules |
| `shared/viewer-app.js` | `static/zudo-viewers/case/app.js`, `static/zudo-viewers/tenbox/viewer.js` (control/pose/selection patterns) | — | new; follows donor behaviour |
| `shared/model-data.js` | — | — | new: loads `zudo-case-viewer-model-1` JSON |
| `shared/embed-bridge.js` | — | — | new: child side of the cross-origin embed protocol |

## Model adapters

| Published file | Donor path | Donor sha256 | Status |
|---|---|---|---|
| `zudo-block-v2-7u40hp/scene.js` | `static/zudo-viewers/case/scene.js` | `2dd7c45ed16d2ed217863194c0fd631387b7a61216e1ede9a45965b33dc6b5ec` | adapted: +Z-up studio scene, render on demand, current model |
| `zudo-block-v2-7u40hp/index.html` | `static/zudo-viewers/case/index.html` | `036ea0bc55bb46a14f63734cfdf0e69248fcfbad80f93e0c8884cb74e5cc398b` | adapted: markup structure and icons; current-case controls only |
| `tenbox-v2/scene.js` | `static/zudo-viewers/tenbox/viewer.js` (scene setup) | `11be57cea6828ccb0daab9717b0685030e3dd4c4b64b909515e991a0c855f023` | adapted: +Y-up scene, lights, floor, grid and controls |
| `tenbox-v2/index.html` | `static/zudo-viewers/tenbox/index.html` | `06045fadeecef1733f668df99b309650846b2f14f7dd62f85688fa45322dc12a` | adapted: lid closed / removed / exploded and stand states |
| `*/viewer.js` | — | — | new: explicit per-family adapter (model URL, material kinds, lid states) |

`tenbox-v2/scene.js` does not import the zudo-block scene. Both adapters share only vendor, appearance, dimension guide, locale, model data and the app shell.

## What was adapted and why

- **Appearance.**
  - The backdrop presets are unchanged: `cool-slate` (default), `dark-studio`, `warm-neutral`, `paper-white`, `warm-horizon`, `dot-grid` and `brand-orange`. The same RoomEnvironment/PMREM studio environment is used.
  - The panel swatches are the donor's opaque 3D-print colours only. The current cases have no acrylic variant, so the acrylic and transmission materials were removed.
  - A black/white rail-colour pair was added.
  - An `onChange` hook lets the render-on-demand loop draw one frame.
  - The English copy was dropped. The UI is Japanese.
- **Dimension guide.** The projection and label logic are unchanged. The copy comes from `viewer-locale.js`. An `onLayout` hook requests a frame on resize. Reference boxes come from the current model's own `dimensions` (`body` / `lid` / `closed` / `stand`, in mm). The guide is paused during exploded views and lid transitions.
- **Scenes.**
  - The donor `setAnimationLoop` was replaced with a single requestAnimationFrame scheduler in `viewer-app.js`. It runs only while the camera is damping or a pose animation is running.
  - Each adapter applies exactly one explicit model→scene matrix. zudo-block uses the identity, because the scene is +Z up. 10BOX uses Rx(−90°), because the scene is +Y up: (x, y, z) → (x, z, −y), so the model front (−Y) faces scene +Z.
  - The donor stand tilt/lift, STL matrices and print transforms are **not** used. Current meshes are already placed in assembly coordinates.
- **Removed donor options.** The size/revision selectors, the rail method (nylon/nuts), acrylic and the single-part STL mode were removed. They do not exist for the current cases.
- **Embed protocol.** The donor's same-origin `prototype-*` messages are replaced by `zudo-case-viewer:*` messages. These are posted only to a validated `parentOrigin`, never `'*'`. See `embed-bridge.js`.

## Not used from the donor

The following donor files are reference only and are not used: geometry and configuration (`case/model.js`, `case/geometry/*`, `case/rail-model.js`, `case/panel-connectors.js`, `case/hardware-model.js`, `tenbox/assembly.json`, `tenbox/measurements.json`, `tenbox/rail-fit.js`), donor STLs, posters and dimensions.

`static/_headers` was also not used. Its `X-Frame-Options: SAMEORIGIN` rule would block the cross-origin docs embed, so it was not copied.

## Generated assets

- **Models.** `models/*.json` are generated by `scripts/build-current-cases.py` and are not modified by the viewer.
- **Posters.** `posters/*.png` are rendered from these viewers by `node scripts/render-viewer-posters.mjs`. Each is 1200×750 at device scale factor 1 and uses the cool-slate backdrop with the assembled iso view.

None of this is production approval or physical validation. All models carry `production_approved: false`.
