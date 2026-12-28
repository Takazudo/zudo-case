# tenbox-v2 family

## 現行設計候補 EXPOSED-RAIL-01

金属6機種と自宅造形2機種の選択は `project/current-selection.json`、形状・配布物は `project/exposed-rail.json` と各系列の台帳を参照。再生成手順は `engineering/exposed-rail/README.md`。各機種の3Dページで自宅造形の浅蓋30 mm・深蓋50 mmを選択できます。寸法はモジュールパネル表面から天板内面までです。10BOX両機種は同じ高さの蓋を共用します。現物・スライス未検証、製造・発注・リリース未承認です。

以下の従来版に固有の仕様と手順は保存済み入力の検証用です。金属の正式記録は維持し、自宅造形2系列の公開データは最新版だけを扱います。

## Current revision

Independent 10BOX-v2, two 3U60HP frames. **10BOX-V2-FEEDBACK-R03 is the retained input**, selected by explicit user instruction on 2026-12-27 (#175). 10BOX-V2-BOTTOM-TABS-R01 was not selected. Ongoing prototyping describes the whole 10BOX-v2 project.

Start with `project/tenbox-v2/current.json` and the six reader pages in `src/content/docs/tenbox-v2/`. `project/current-selection.json` references this registry (key `current_revision`); `project/release-state.json` mirrors it under `current_tenbox_v2_candidate`. Never change zudo-block-v2-7U40HP, metal, 2WAY or shared assets, or populate `engineering/release`. `production_approved` remains `false`; Bambu Studio load/slice and physical print/fit/load/transport remain unperformed.

## Latest-only publication

This family publishes the latest revision only (2026-11-29 user decision). Do not add archive pages, revision-specific reader pages, superseded previews/models, old STL/STEP/ZIP/3MF downloads, stale thumbnails or archive links. Retired binary URLs stay absent (404); never redirect them to newer bytes. Git history and Dropbox backups are not deleted.

## Current inputs and generation

- `current/package/10box-v2-feedback-r02.zip`: immutable R02 parent (SHA-256 `51ae0cc7…bbae`), never republish.
- `current/package/10box-v2-feedback-r03.zip` is the retained source derivative (SHA-256 `d9354d1d…3499`) with its locked generator (`source/`, Python 3.12.14 / CadQuery 2.7.0 / NumPy 2.3.5 / SciPy 1.17.0) and `evidence/assembly-model.json` (202 parts / 202 meshes, already placed in Z-up mm; do not re-apply `source_matrix_z_up`).
- `current/retained/`: unchanged printed parts consumed by the full set, each with its original path, commit and hash: the roof `lid-top-single.stl` and the 8mm spacer reference (from the R8-LID-LEDGE-01 review ZIP) and the original stand STLs.
- Run `python3 scripts/build-current-cases.py --check` to verify the selected native ZIP, ModelStage asset hashes, deep-lid compatibility model and current family registry. The input packages are engineering references only.

Retained R03 input geometry: continuous floor flange with three 64 × 5 mm tabs per front/back panel; side-panel lower band raised to 7.549975 mm; lid bracket windows equalised; 71 mm main walls (+10 mm from R02, +30 mm from the pinned R8 generator inputs), fixed lower edges and translated upper features (roof underside Z138, top Z143, 49.868897 mm above rail Z88.131103, 47.868897 mm above an assumed 2 mm panel); 10 front/back lower brackets removed (8 body + 8 lid remain); 0.5 mm floor seats with eight OD15/ID5/t1 pads and M5×12 floor bolts. Run `python3 engineering/tenbox-v2/current/verify-r03.py` in the locked environment to compare the four walls and assembly to R02. Keep software checks distinct from physical confirmation.

## Reader documentation

Follow `src/content/docs/development/maintenance.mdx`. The six current pages describe EXPOSED-RAIL-01 only; their tables must agree with the registry (`pnpm test:current-cases`).
