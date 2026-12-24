# エンジニアリング資産の扱い

このフォルダーは系列ごとのCADソース・生成物・検証記録を持ちます。系列は互いに独立しており、ある系列の作業で他の系列のファイル・数量・注文記録を変えません。文書側の入口は`src/content/docs/`の各セクションです。

## 金属ケース（3U60・7U40・7U60）

- `r6-body/`：提供されたR6 ZIPの全内容を保持した本体CADの参照セット。丸穴、仮穴中心、未確定嵌合に注意。3U60・7U60の基準で、R9〜R11の出発点。
- `r8-preview/`：提供されたR8 ZIPの全内容。採用した載せ蓋＋バンドの表示専用モデル。
- `r9-prototype-01/`・`r9-fitfix-01/`・`r9-lid-m5-01/`・`r9-anodizing-01/`：7U40の旧・未承認候補R9系。履歴として保存し、`r9-prototype-01/`のPython環境はR10の生成にも使う。
- `r10-fullset-01/`：7U40の旧一式準備候補R10-FULLSET-01（アルミ6枚・PA12 20個・家庭ASA 72個）。R11-04に置き換わった履歴。製造承認ではない。
- `r11-build-feedback-04/`：7U40の現行設計候補R11-BUILD-FEEDBACK-04。受領ZIPの展開（`source/`、`SOURCE-RECEIPT.json`で全238ファイルを照合。個人的な情報を一般化した3ファイルは受領時のハッシュも記録）と、決定的に再生成する配布ZIP（`packages/`）。CAD上のレビュー候補で、価格は未見積、製造承認ではない。
- `order-map/`：注文用の対応表とメッシュ検査。
- 旧R7蓋と回転/スライド比較のソースZIPは `../public/downloads/archive/` に保管。

## zudo-block-v2-7U40HP（7U40HP・5mm）

- `printed-5mm/current/`：現行P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01の保存パッケージ、継続使用する部品の入力、表示用メッシュ。最新版だけを公開。作業ルールは`printed-5mm/AGENTS.md`。

## 10BOX-v2（2 × 3U60HP）

- `tenbox-v2/current/`：現行10BOX-V2-FEEDBACK-R02の保存パッケージと継続使用する部品の入力。最新版だけを公開。入口は[tenbox-v2/README.md](tenbox-v2/README.md)、現行の台帳は`../project/tenbox-v2/current.json`。zudo-block-v2-7U40HPとは別系列。
- `viewer/zzmod-reference/`：両系列の3Dプレビューが流用したzzmodの表示アプリの出典とハッシュ。

## 2WAY 実験設計

- `two-way/`：F5（不変の原資料）とTW-01（作業版）。作業ルールは`two-way/AGENTS.md`。製作CADではない。

## 共通部品

- `home-print-spacer-01/`：家庭印刷の8mmスペーサー。外径10mm・穴径5.5mmはR6由来の仮寸法。

## 承認

- `release/`：注意書きのREADMEだけ。製作承認済みファイルだけを将来配置する。

元ファイルのREADMEs・検証ログは当時の記録です。文書整理時にCAD検証や荷重試験を再実行したものではありません。
同梱コードの元の出力パスや依存パッケージはローカルへ合わせて確認してください。過去の生成コードを一括実行して現在の設計を上書きしないでください。
