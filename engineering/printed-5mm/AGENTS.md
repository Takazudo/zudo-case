# zudo-block-v2-7U40HP (printed-5mm) family

## 現行設計候補 EXPOSED-RAIL-01

金属6機種と自宅造形2機種の選択は `project/current-selection.json`、形状・配布物は `project/exposed-rail.json` と各系列の台帳を参照。再生成手順は `engineering/exposed-rail/README.md`。各機種の3Dページで自宅造形の浅蓋30 mm・深蓋50 mmを選択できます。寸法はモジュールパネル表面から天板内面までです。10BOX両機種は同じ高さの蓋を共用します。現物・スライス未検証、製造・発注・リリース未承認です。

以下の従来版に固有の仕様と手順は保存済み入力の検証用です。金属の正式記録は維持し、自宅造形2系列の公開データは最新版だけを扱います。

This is the independent 7U40HP home-print family. Its visible name is exactly **zudo-block-v2-7U40HP**; the internal ID, directories and URLs stay `printed-5mm`. The preserved source is **P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01**, selected by explicit user instruction on 2026-12-24 (#167). The vertical-corner L brackets, their fasteners and their 16 screw holes were removed because the built case did not need them; that is a user report, not a measured result. Do not add replacement tabs, ribs or screws without a new decision. `project/current-selection.json` points at the registry `project/printed-5mm/current.json` (key `current_revision`); `project/release-state.json` mirrors it under `current_printed_5mm_candidate`. Keep metal-family geometry, packages and order records (including the current 7U40 R11 candidate and archived R10 records), 10BOX-v2 and 2WAY independent. New prints are case parts, not rail, PCB or metal hardware replacements. `production_approved` stays `false`; software checks are not slicing, printing, fit, strength or transport validation.

## Latest-only publication

This family publishes the latest revision only (2026-11-29 user decision). Do not add archive pages, revision-specific reader pages, superseded previews/models, old STL/STEP/ZIP/3MF downloads, stale thumbnails or archive links for it. Retired binary URLs stay absent (404); never redirect them to newer bytes. Old document URLs are generated compatibility pages from `project/doc-routes.json` that point at the current pages. Git history and Dropbox backups are not deleted.

## Current inputs and generation

- `current/package/7u40-5mm-no-corner-brackets-r01.zip`: the selected P8 package (SHA-256 `e43aa545…989d`). It holds all six body panels plus its own locked generator, which rebuilds P7 from the P5 STEP files, requires a byte match with the saved P7 STEP files, then fills the corner slots. `source/build.py --out <new dir> --package <zip>` writes the same ZIP again.
- `current/p8-assembly-delta.json`: the P8 replacement and removal list with provenance, applied after the P7 mapping in `inputs/`.
- `current/inputs/`: the verbatim current-input bundle (raw 346-record assembly, dependency map, provenance and the retained STL/STEP of the parts P7 did not change). Its P7 mapping and `wall-left` / `wall-right` files are superseded by the P8 package; keep them unedited.
- `current/tools/tessellate_body_panels.py` → `current/derived/body-panel-meshes.json`: display meshes of the six P8 STEP panels, using the package's locked Python 3.13 / CadQuery 2.8 environment. `--check` must reproduce the committed file byte for byte.
- Run `python3 scripts/build-current-cases.py --check` to verify the selected native ZIP, ModelStage asset hashes, deep-lid compatibility model and current family registry. The input packages are engineering references only.

The public package contains both lid heights and the complete body. Keep P8 as an engineering input only.

## Reader documentation

Follow `src/content/docs/development/maintenance.mdx`. The six pages (index, design, preview, print-files, assembly, ventilation) describe the current revision only. Their tables must agree with the registry (`pnpm test:current-cases`). The editorial tree in `src/navigation/printed-tree.js` lists them; add new pages there too.
