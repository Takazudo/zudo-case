# tenbox-v2 family

## Current revision

Independent 10BOX-v2, two 3U60HP frames. **10BOX-V2-FEEDBACK-R03 is the current revision**, selected by explicit user instruction on 2026-12-27 (#175). 10BOX-V2-BOTTOM-TABS-R01 was not selected. Ongoing prototyping describes the whole 10BOX-v2 project.

Start with `project/tenbox-v2/current.json` and the six reader pages in `src/content/docs/tenbox-v2/`. `project/current-selection.json` references this registry (key `current_revision`); `project/release-state.json` mirrors it under `current_tenbox_v2_candidate`. Never change zudo-block-v2-7U40HP, metal, 2WAY or shared assets, or populate `engineering/release`. `production_approved` remains `false`; Bambu Studio load/slice and physical print/fit/load/transport remain unperformed.

## Latest-only publication

This family publishes the latest revision only (2026-11-29 user decision). Do not add archive pages, revision-specific reader pages, superseded previews/models, old STL/STEP/ZIP/3MF downloads, stale thumbnails or archive links. Retired binary URLs stay absent (404); never redirect them to newer bytes. Git history and Dropbox backups are not deleted.

## Current inputs and generation

- `current/package/10box-v2-feedback-r02.zip`: immutable R02 parent (SHA-256 `51ae0cc7…bbae`), never republish.
- `current/package/10box-v2-feedback-r03.zip` is the selected derivative (SHA-256 `d9354d1d…3499`) with its locked generator (`source/`, Python 3.12.14 / CadQuery 2.7.0 / NumPy 2.3.5 / SciPy 1.17.0) and `evidence/assembly-model.json` (202 parts / 202 meshes, already placed in Z-up mm; do not re-apply `source_matrix_z_up`).
- `current/retained/`: unchanged printed parts consumed by the full set, each with its original path, commit and hash: the roof `lid-top-single.stl` and the 8mm spacer reference (from the R8-LID-LEDGE-01 review ZIP) and the original stand STLs.
- `python3 scripts/build-current-cases.py` writes the registry, the complete print set `public/downloads/current/10box-v2-feedback-r03-full-set.zip` (11 STL / 23 printed parts, 12 STEP, CSV quantities, evidence), the exact package copy and the viewer model `public/previews/viewer/models/tenbox-v2.json`. `--check` regenerates in memory and compares.

Current geometry facts to preserve: continuous floor flange with three 64 × 5 mm tabs per front/back panel; side-panel lower band raised to 7.549975 mm; lid bracket windows equalised; 71 mm main walls (+10 mm from R02, +30 mm from the pinned R8 generator inputs), fixed lower edges and translated upper features (roof underside Z138, top Z143, 49.868897 mm above rail Z88.131103, 47.868897 mm above an assumed 2 mm panel); 10 front/back lower brackets removed (8 body + 8 lid remain); 0.5 mm floor seats with eight OD15/ID5/t1 pads and M5×12 floor bolts. Run `python3 engineering/tenbox-v2/current/verify-r03.py` in the locked environment to compare the four walls and assembly to R02. Keep software checks distinct from physical confirmation.

## Reader documentation

Follow `src/content/docs/development/maintenance.mdx`. The six current pages describe R03 only; their tables must agree with the registry (`pnpm test:current-cases`).
