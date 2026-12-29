# ZUDO CASE — モジュール用ケースの設計・製作資料

## 現行設計候補

金属の3U・7UはEXPOSED-RAIL-02です。取付軸を動かさず四方の壁を1.5 mm延ばし、ガードの下縁を座金の位置で切り欠かずに通します。10BOX-metalと自宅造形2機種はEXPOSED-RAIL-01を維持します。

金属6機種と自宅造形2機種の選択は `project/current-selection.json`、形状・配布物は `project/exposed-rail.json` と各系列の台帳を参照。再生成手順は `engineering/exposed-rail/README.md`。各機種の3Dページで自宅造形の浅蓋30 mm・深蓋50 mmを選択できます。寸法はモジュールパネル表面から天板内面までです。10BOX両機種は同じ高さの蓋を共用します。現物・スライス未検証、製造・発注・リリース未承認です。

以下の従来版に固有の仕様と手順は保存済み入力の検証用です。金属の正式記録は維持し、自宅造形2系列の公開データは最新版だけを扱います。

独立したケース系列の現行設計、プレビュー、ファイル、検証根拠をまとめた日本語ドキュメントサイトです。[ケースを選ぶ](src/content/docs/overview/start.mdx)から読み、[全体の状態](src/content/docs/overview/status.mdx)で系列をまたぐ状態を確認できます。**製造承認済みのファイルはありません。** ソフトウェア検査と現物確認を区別し、`production_approved: false`を保持します。

## ケースと資料の入口

| 系列 | 現行の位置づけ | 入口 |
|---|---|---|
| 金属ケース | 6機種の露出レール本体と自宅造形の蓋。機種別ページで設計ファイルを配布 | [metal-case](src/content/docs/metal-case/index.mdx) |
| zudo-block-v2-7U40HP | 自宅造形の5 mm板。下側長穴10.5 mmと26 mm角の脚座 | [printed-5mm](src/content/docs/printed-5mm/index.mdx)・[3Dプレビュー](src/content/docs/printed-5mm/preview.mdx) |
| 10BOX-v2 | 二段3U60HP。10BOX-metalと各高さの蓋とスタンドを共用 | [tenbox-v2](src/content/docs/tenbox-v2/index.mdx)・[印刷ファイル](src/content/docs/tenbox-v2/print-files.mdx) |
| 2WAY | TW-01が作業版（A/B/Cはどれも現行の比較対象）、F5はその入力の不変の原資料。製造用CADではない | [two-way](src/content/docs/two-way/index.mdx) |
| アクリルケース試作 | ACRYLIC-01。8機種の板構成と浅蓋・深蓋をブラウザーで比較 | [アクリルケース試作](src/content/docs/acrylic-case/index.mdx) |
| 自宅造形の細枠案 | FDM-GUARD-01。12仕様の試作と枠なし4仕様を浅蓋・深蓋で比較。現物未確認・製造未承認 | [自宅造形の細枠案](src/content/docs/fdm-guard/index.mdx) |
| 共通部品・元データ | 家庭印刷8mmスペーサーHOME-PRINT-SPACER-01（外径・穴径は仮寸法）、元レール・PCBと出典 | [shared](src/content/docs/shared/index.mdx) |
| アーカイブ | 置き換わった金属ケースの旧版の記録（7U40のR10以前など）。現行の作業には使わない | [archive](src/content/docs/archive/index.mdx) |

各系列の現行版の指定は`project/current-selection.json`にあります。通常の文書とナビゲーションは現行版だけを示し、金属ケースの旧版は[アーカイブ](src/content/docs/archive/index.mdx)から読めます。zudo-block-v2-7U40HPと10BOX-v2は最新版だけを公開します。画像・図はサイトの`/files/`、CAD作業の入口は[engineering/README.md](engineering/README.md)です。系列間で形状・数量・注文記録を混ぜません。`engineering/release/`には承認済みファイルを置いていません。注文・支払い・製造承認はユーザーが別に判断します。

## 起動する

Node.js 26.15.0以上、pnpm 10.30.3を使います。初期化済みのチェックアウトなので、公式scaffoldのセットアップは再実行せず既存のlockfileから復元します。

```sh
pnpm install --frozen-lockfile
pnpm check:docs
pnpm check:assets
pnpm test:setup
pnpm build
pnpm dev
```

`pnpm dev`が表示するURLを開いてください。起動環境、プレビュー配信元の変更、依存・scaffoldの保守、デプロイと復旧は[サイトの起動と保守](src/content/docs/development/setup.mdx)にあります。過去の実行結果は[ブラウザー記録](project/browser-validation.md)、[zudo-doc 19.3.1保守記録](project/maintenance-zudo-doc-19.3.1.md)、[zudo-doc 10.0.3保守記録](project/maintenance-zudo-doc-10.0.3.md)、[zudo-doc 9.1.2保守記録](project/maintenance-zudo-doc-9.1.2.md)を参照してください。

## 文書と設計を更新する

ページ追加、役割変更、カテゴリ変更の前に、共通編集方針[src/content/docs/development/maintenance.mdx](src/content/docs/development/maintenance.mdx)を読んでください。読者の作業、既存ページの重複、カテゴリ所有と境界、意味の変化を確認します。旧URLと生成ページは[文書所有表](src/content/docs/development/doc-structure.mdx)で管理します。

エージェントは[AGENTS.md](AGENTS.md)、CAD変更は対象系列の`engineering/*/AGENTS.md`と版付きREADMEに従います。金属の見積・製作台帳は[金属台帳保守](src/content/docs/metal-case/maintaining-data.mdx)、zudo-block-v2-7U40HPと10BOX-v2の現行版・数量・出典・検証範囲は[project/printed-5mm/current.json](project/printed-5mm/current.json)と[project/tenbox-v2/current.json](project/tenbox-v2/current.json)（`python3 scripts/build-current-cases.py`で生成）を参照します。既存ソース・受領ZIP・保存マニフェストは不変の根拠として保持します。ライセンスは元資料の表示に従い、文書整理で再ライセンスしません。

検査コマンドと確認範囲は[共通編集方針](src/content/docs/development/maintenance.mdx#リンク・資産を確認する)、各系列の再生成・検証は[engineering](engineering/README.md)にあります。配信設定は２ホストですが、リポジトリの更新だけで本番サイト更新済みとは扱いません。
