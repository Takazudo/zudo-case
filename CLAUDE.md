# Repository instructions

## 現行設計候補

金属の3U・7UはEXPOSED-RAIL-02です。取付軸を動かさず四方の壁を1.5 mm延ばし、ガードの下縁を座金の位置で切り欠かずに通します。10BOX-metalと自宅造形2機種はEXPOSED-RAIL-01を維持します。

金属6機種と自宅造形2機種の選択は `project/current-selection.json`、形状・配布物は `project/exposed-rail.json` と各系列の台帳を参照。再生成手順は `engineering/exposed-rail/README.md`。各機種の3Dページで自宅造形の浅蓋30 mm・深蓋50 mmを選択できます。寸法はモジュールパネル表面から天板内面までです。10BOX両機種は同じ高さの蓋を共用します。現物・スライス未検証、製造・発注・リリース未承認です。

以下の従来版に固有の仕様と手順は保存済み入力の検証用です。金属の正式記録は維持し、自宅造形2系列の公開データは最新版だけを扱います。

Read `AGENTS.md` for repository and family engineering rules. Before adding or reorganizing documentation, read the canonical editorial policy at `src/content/docs/development/maintenance.mdx`; it owns placement checks, category boundaries, generated ownership and URL exceptions.
