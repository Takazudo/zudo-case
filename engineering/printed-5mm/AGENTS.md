# zudo-block-v2-7U40HP (printed-5mm) family

This is the independent 7U40HP home-print family. Its visible name is exactly **zudo-block-v2-7U40HP**; the internal ID, directories and URLs stay `printed-5mm`. The current revision is **P7-PRINTED-5MM-BOTTOM-TABS-R01**, selected by explicit user instruction on 2026-11-29 (#152). `project/current-selection.json` points at the registry `project/printed-5mm/current.json` (key `current_revision`); `project/release-state.json` mirrors it under `current_printed_5mm_candidate`. Keep metal-family geometry, packages and order records (including the current 7U40 R11 candidate and archived R10 records), 10BOX-v2 and 2WAY independent. New prints are case parts, not rail, PCB or metal hardware replacements. `production_approved` stays `false`; software checks are not slicing, printing, fit, strength or transport validation.

## Latest-only publication

This family publishes the latest revision only (2026-11-29 user decision). Do not add archive pages, revision-specific reader pages, superseded previews/models, old STL/STEP/ZIP/3MF downloads, stale thumbnails or archive links for it. Retired binary URLs stay absent (404); never redirect them to newer bytes. Old document URLs are generated compatibility pages from `project/doc-routes.json` that point at the current pages. Git history and Dropbox backups are not deleted.

## Current inputs and generation

- `current/package/7u40-5mm-bottom-tabs-r01.zip`: the selected R01 package, byte-identical (SHA-256 `3ff4d032…a2f4`). It holds the four revised panels (front/back walls and two floor halves) plus its own locked generator.
- `current/inputs/`: the verbatim current-input bundle (raw 346-record assembly, dependency map, provenance and the retained STL/STEP of every unchanged part).
- `current/tools/tessellate_r01_panels.py` → `current/derived/r01-panel-meshes.json`: display meshes of the four R01 STEP panels, using the package's locked Python 3.13 / CadQuery 2.8 environment. `--check` must reproduce the committed file byte for byte.
- `python3 scripts/build-current-cases.py` (stdlib only) applies the documented assembly changes (4 panel replacements, 2 roof substitutions, 40 removed brackets/fasteners → 306 parts; 16 body + 8 lid L brackets), and writes the registry, the complete print set `public/downloads/current/zudo-block-v2-7u40hp-p7-r01-full-set.zip`, the exact package copy and the viewer model `public/previews/viewer/models/zudo-block-v2-7u40hp.json`. `--check` regenerates in memory and compares.

The R01 package is the optional replacement-panel download; the full set is the primary download and covers every printed part. No 3MF is current; do not label an older 3MF as current or reuse old H2D projects.

## Reader documentation

Follow `src/content/docs/development/maintenance.mdx`. The six pages (index, design, preview, print-files, assembly, ventilation) describe the current revision only. Their tables must agree with the registry (`pnpm test:current-cases`). The editorial tree in `src/navigation/printed-tree.js` lists them; add new pages there too.
