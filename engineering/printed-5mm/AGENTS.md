# zudo-block-v2-7U40HP (printed-5mm) family

This is the independent 7U40HP home-print family. Its visible name is exactly **zudo-block-v2-7U40HP**; the internal ID, directories and URLs stay `printed-5mm`. The current revision is **P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01**, selected by explicit user instruction on 2026-12-24 (#167). The vertical-corner L brackets, their fasteners and their 16 screw holes were removed because the built case did not need them; that is a user report, not a measured result. Do not add replacement tabs, ribs or screws without a new decision. `project/current-selection.json` points at the registry `project/printed-5mm/current.json` (key `current_revision`); `project/release-state.json` mirrors it under `current_printed_5mm_candidate`. Keep metal-family geometry, packages and order records (including the current 7U40 R11 candidate and archived R10 records), 10BOX-v2 and 2WAY independent. New prints are case parts, not rail, PCB or metal hardware replacements. `production_approved` stays `false`; software checks are not slicing, printing, fit, strength or transport validation.

## Latest-only publication

This family publishes the latest revision only (2026-11-29 user decision). Do not add archive pages, revision-specific reader pages, superseded previews/models, old STL/STEP/ZIP/3MF downloads, stale thumbnails or archive links for it. Retired binary URLs stay absent (404); never redirect them to newer bytes. Old document URLs are generated compatibility pages from `project/doc-routes.json` that point at the current pages. Git history and Dropbox backups are not deleted.

## Current inputs and generation

- `current/package/7u40-5mm-no-corner-brackets-r01.zip`: the selected P8 package (SHA-256 `e43aa545…989d`). It holds all six body panels plus its own locked generator, which rebuilds P7 from the P5 STEP files, requires a byte match with the saved P7 STEP files, then fills the corner slots. `source/build.py --out <new dir> --package <zip>` writes the same ZIP again.
- `current/p8-assembly-delta.json`: the P8 replacement and removal list with provenance, applied after the P7 mapping in `inputs/`.
- `current/inputs/`: the verbatim current-input bundle (raw 346-record assembly, dependency map, provenance and the retained STL/STEP of the parts P7 did not change). Its P7 mapping and `wall-left` / `wall-right` files are superseded by the P8 package; keep them unedited.
- `current/tools/tessellate_body_panels.py` → `current/derived/body-panel-meshes.json`: display meshes of the six P8 STEP panels, using the package's locked Python 3.13 / CadQuery 2.8 environment. `--check` must reproduce the committed file byte for byte.
- `python3 scripts/build-current-cases.py` (stdlib only) applies the documented assembly changes (6 panel replacements, 2 roof substitutions, 40 + 72 removed brackets/fasteners/pads → 234 parts; 8 body + 8 lid L brackets), and writes the registry, the complete print set `public/downloads/current/zudo-block-v2-7u40hp-p8-r01-full-set.zip`, the exact package copy and the viewer model `public/previews/viewer/models/zudo-block-v2-7u40hp.json`. `--check` regenerates in memory and compares.

The P8 package is the optional body-panel download; the full set is the primary download and covers every printed part. No 3MF is current; do not label an older 3MF as current or reuse old H2D projects.

## Reader documentation

Follow `src/content/docs/development/maintenance.mdx`. The six pages (index, design, preview, print-files, assembly, ventilation) describe the current revision only. Their tables must agree with the registry (`pnpm test:current-cases`). The editorial tree in `src/navigation/printed-tree.js` lists them; add new pages there too.
