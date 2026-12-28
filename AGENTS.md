# ZUDO CASE: local agent handoff

## 現行設計候補

金属の3U・7UはEXPOSED-RAIL-02です。取付軸を動かさず四方の壁を1.5 mm延ばし、ガードの下縁を座金の位置で切り欠かずに通します。10BOX-metalと自宅造形2機種はEXPOSED-RAIL-01を維持します。

金属6機種と自宅造形2機種の選択は `project/current-selection.json`、形状・配布物は `project/exposed-rail.json` と各系列の台帳を参照。再生成手順は `engineering/exposed-rail/README.md`。各機種の3Dページで自宅造形の浅蓋30 mm・深蓋50 mmを選択できます。寸法はモジュールパネル表面から天板内面までです。10BOX両機種は同じ高さの蓋を共用します。現物・スライス未検証、製造・発注・リリース未承認です。

以下の従来版に固有の仕様と手順は保存済み入力の検証用です。金属の正式記録は維持し、自宅造形2系列の公開データは最新版だけを扱います。

## Start here

This is a Japanese zudo-doc MDX documentation workspace for several independent case families. Read `README.md`, `project/current-selection.json` (the per-project current revision; never pick by highest number or newest date), `project/release-state.json` and `src/content/docs/overview/status.mdx` before making changes, then the rules for the family you touch (for the metal family also `project/current-spec.json` and `src/content/docs/metal-case/status.mdx`). The user develops locally and will prepare physical confirmation and supplier orders. Do not send orders or approve manufacture without explicit authorization.

## Global rules (all families)

- Use EXPOSED-RAIL-02 for the five 3U/7U metal models. Keep EXPOSED-RAIL-01 for 10BOX-metal and the two latest-only home-print families. Retain their native input packages. Keep 2WAY and shared references separate.
- Nothing is production-approved. `engineering/release` has no approved files and `production_approved` stays `false`. Software checks, watertight meshes or browser previews are not physical validation or approval.
- Preserve design semantics, approval state, CAD, binaries, provenance, quantities and history. Keep old source folders/ZIPs and preserved manifests immutable; work in a new revision and record input/output hashes.
- Follow the source precedence order and the price discipline in the metal section; they apply to every family. Do not promote estimates, schematic previews or assistant commentary into measured or tested facts.
- Documentation lifecycle: ordinary docs and discovery show only the current state from `project/current-selection.json`; superseded reader content lives in `src/content/docs/archive/<family>/` (see the canonical policy's 「現行とアーカイブ」). Current-version inputs (2WAY F5, shared rails/PCB, retained parts of the current home-print revisions) are not archived for being old. Exception (2026-11-29 user decision): zudo-block-v2-7U40HP (`printed-5mm`) and 10BOX-v2 (`tenbox-v2`) are latest-only; they keep no archive pages, superseded previews/models or old STL/STEP/ZIP/3MF downloads, and retired binary URLs stay absent rather than redirecting to newer bytes. Other families keep the archive policy.
- Family-specific rules: metal case below; zudo-block-v2-7U40HP in `engineering/printed-5mm/AGENTS.md`; 10BOX-v2 in `engineering/tenbox-v2/AGENTS.md`; 2WAY in `engineering/two-way/AGENTS.md`.

## Metal case family rules (six models)

These rules apply to the metal family only. The interlocking-tab prohibition does not apply to the independent home-printed families (zudo-block-v2-7U40HP, 10BOX-v2), whose printed tab joints are adopted there.

### Preserve the adopted design

- Six metal-case models. For 3U84 use `project/metal-3u84-r04.json` and `engineering/metal-3u84-r04/README.md`. For 10BOX-metal, 7U60 and 7U84 use `project/metal-r03.json` and `engineering/metal-r03/README.md`. The R6/R8 7U60 data is historical. The stepped 10BOX-metal has six body plates. Priority is `7u40` for backpack transport. 7U means 3U + 3U + 1U in ONE plane.
- Five independent aluminum body plates plus the lid sheet (six sheets in the 7U40 R15 set), nominal 1.5mm, candidate A5052 black anodized. No old thick-panel interlocking tabs in the metal family.
- Existing 20×20×16mm metal L brackets (8 around the floor in the retained 7U40 R15 set; none at the vertical corners). Thickness measured 2mm; 2.2mm is a modeling allowance, NOT a measured value.
- User wants positional tolerance absorbed by slotted holes + clamping. Do not demand exact matching round holes as the only solution. Slot directions and travel still need a manufacturing decision.
- Existing rail STLs: 40HP is 204mm long, 60HP is 305mm. Do not rescale one to make the other.
- Fixer and padder PCB thickness 1.6mm each; M5 flat head 1.4mm; spacer between fixer and case 8mm; outer washer 1mm. Head below padder is confirmed by user. Nut/screw details not otherwise measured are provisional.
- The detachable rail frame stays independent. Front/rear clearance is about 8mm to metal walls. Never fill it with a top bezel.
- Black PA12-HP dyed guards, 5mm cover. R6–R10 history (keep in that context only): main 1.2mm version with a 1.0mm comparison, and "guards are not structural joints".
- Retained 7U40 R15-NO-CORNER-BRACKETS-01 (`engineering/r15-no-corner-brackets-01/`, README and parameters.json) has a 3 mm skin, 1.5+1.5 mm laps, 0.8 mm panel locators and 1 mm panel gaps. Split the left/right spans at the existing top rail axis and a new lower round hole per side. Only the four side upper and two lower center guard joints use M5×8 and ordinary nuts. Their partial engagement needs physical testing. Nylon lock nuts elsewhere. Under each L-bracket leg use one round washer. Nominal 8.5×5.5 mm slots centered on the respective bracket bores (12.2 mm from the outside bend, estimated from the ruler photo on both legs), 3 mm shorter guard tabs and 3 mm raised foot lands. By user request the front/back sheets have no bracket, screw or screw hole to the side sheets. Do not add replacement tabs, ribs, screws or thicker walls. Nothing holds the front/back sheet ends from inside, and squareness needs a physical check.
- Adopted lid is a straight lift-off 10BOX-style locating lid, aluminum sheet + PA12 frame. NO lid/body M3 locks, rear hooks, sliders, rotary locks or magnets. Two removable external straps hold it during transport. Plate/frame assembly screws are separate and may remain.
- Lid rise30mm, module panel2mm+knob25mm, cables removed are provisional assumptions, not validation for every module.

### Source precedence and status (general order; metal examples)

1. Explicit user decisions and confirmed measurements: `project/source-notes/user-decisions.md` through R12 (pinned by the R9 manifest), then `project/source-notes/user-decisions-r13.md` for R13, `project/source-notes/user-decisions-r14.md` for R14 and `project/source-notes/user-decisions-r15.md` for R15.
2. Saved source STL / KiCad + pinned source commits.
3. Versioned generated CAD and its manifests.
4. Schematic preview, old commentary, or estimates — do not promote these into measured or tested facts.

`engineering/r6-body` is the existing body geometry starting point. R6 still has nominal round holes and no final guard fit/retention.
`engineering/r8-preview` is the adopted LID CONCEPT only; it does not export current manufacturing STL/STEP/DXF.
R7 in `public/downloads/archive` is an obsolete screw-lock lid. Its added body holes and locking parts are not adopted.
`engineering/release` currently has no approved manufacturing files. Do not populate it merely because a mesh is watertight or a browser preview looks correct.

### Price discipline

Actual user screenshot: old R3 t1.2 body guards12pcs total JPY2264, dyed black. Tax not shown; shipping not included in the screenshot. It is not the current case or lid quote.
Old aluminum prices and 11–13k / 14–17k / 17–21k body budgets were assistant estimates/reports with incomplete evidence. Keep this distinction.
Unquoted current totals are null, not0. Rail unit manufacturing cost is excluded by request; existing stock brackets have zero incremental cash but nonzero product cost when known.

## How to edit the docs

Before adding a page, changing its role, or changing categories, read `src/content/docs/development/maintenance.mdx`, the one canonical editorial policy. It owns the readers/tasks, category boundaries, placement questions, structure-review procedure, generated ownership and URL/navigation exceptions. Typo, wording and formatting fixes skip the structure check. README and CLAUDE point to this same policy; do not add a competing AUTHORING.md or duplicate it here.

Preserve the family engineering instructions above and below. Generated content is edited through its declared source and generator, including `project/doc-routes.json` for compatibility pages and ownership. A document registry is not a CAD generator input: geometry, preview, outputs and verification require their own work. References inside source manifests can remain relative to their original source folder.

## Checks and dependencies

`node scripts/check-docs.mjs` — static content, link existence, sibling ordering, route map, dimension/count arithmetic.
`node scripts/sync-doc-routes.mjs --check` and `node --test tests/doc-structure.test.mjs` — compatibility pages and section ownership; after `pnpm build`, `pnpm check:built-doc-routes` crawls the built HTML.
`node scripts/verify-assets.mjs` — incoming-source/asset byte identity.
`node --test tests/setup.test.mjs` — mock scaffold integration tests.
After local official setup and installation: `pnpm build` and real browser tests.
Do not claim these static checks constitute MDX compilation, FEA, fit, drop, fatigue, or load testing.
The initial environment could not resolve npm. `scripts/setup.mjs` generates an OFFICIAL fresh scaffold locally then integrates framework files without overwriting authored MDX/config/assets. No fabricated dependency pins are included.

## Next metal engineering work

Use G01–G11 in `project/open-issues.json`; those holds remain open: update R8 manufacturing geometry; implement slot tolerances; finalize guard retention and lid fit; confirm actual knob envelope and hardware; price black-anodized aluminum; choose/test straps; test assembly/transport.

For 7U40 the retained input is R15-NO-CORNER-BRACKETS-01 (six aluminum sheets, 24 PA12 pieces, 62 home-printed ASA washers, 8 retained metal L brackets), which removed the vertical-corner brackets on 2026-12-24. Its checks are nominal-CAD and data/hash checks only: physical build, fit, tightening, load and transport of R15 remain open, and all prices are unquoted (null). Do not upload, request quotes or order from any supplier without the user's explicit authorization. The 2026-10-26 user decision still applies: no coupon-first workflow, no additional paid supplier samples or home washer tests gate preparation; black ASA washers are editable home-print parts. Keep other models and families unchanged and preserve undecided items explicitly.

R15-NO-CORNER-BRACKETS-01 (`/previews/r15-no-corner-brackets-01.html`) changes the four wall sheets and the four corner guards. Keep the floor and lid sheets, the twelve span guards and the eight frame shapes. Run `build.py --verify`, move out/preview.html to the public preview, then run `package.py` and `pnpm sync:r15`. Verify with `pnpm check:r15`. The R15 script owns `current_metal_7u40_candidate` in project/release-state.json. Preserve R14, R13, R12 and the R11-04 reference inputs and their historical checks.

R10 history (context only): the earlier plan was to prepare ONE R10-FULLSET-01 prototype set (six aluminum plates and twenty PA12 pieces) before physical evaluation; that set and its JLC cart record are archived; it was superseded by R11-BUILD-FEEDBACK-04 and then R12 through R15-NO-CORNER-BRACKETS-01.

## Other families

- zudo-block-v2-7U40HP (`printed-5mm`, input P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01): `engineering/printed-5mm/AGENTS.md` and `project/printed-5mm/current.json`. Latest-only: no archive pages or superseded downloads/previews.
- 10BOX-v2 (input 10BOX-V2-FEEDBACK-R03): `engineering/tenbox-v2/AGENTS.md` and `project/tenbox-v2/current.json`. Independent two-frame 3U60HP case, not a zudo-block-v2-7U40HP revision. The whole project is ongoing prototyping. Latest-only: no archive pages or superseded downloads/previews. Physical/native validation remains unperformed.
- 3D viewers for both latest-only families: `public/previews/viewer/` (zzmod standalone HTML/ES-module architecture, vendored Three.js r180; provenance in `engineering/viewer/zzmod-reference/`). Models are generated by `scripts/build-current-cases.py`.
- 2WAY (F5/TW-01): `engineering/two-way/AGENTS.md` and `project/two-way/`. F5 is immutable reference; TW-01 is the maintained workbench. It is separate from the metal family (including the current 7U40 R15 candidate), not a manufacturing release. A/B/C are all current comparisons; F5 is TW-01's input, not a competing current version. Its 72/58 mm patch-gap assumptions do not replace the single-tray lid specification.
- Shared parts: the home-print 8mm spacer in `engineering/home-print-spacer-01/` (10mm OD / 5.5mm hole are provisional R6-derived values).
