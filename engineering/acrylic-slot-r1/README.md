# ACRYLIC-01 / through-slot R1

10BOX-v2 と zudo-block-v2-7U40HP の差し込みタブ試作。製造未承認、現物未確認、価格未定です。アクリル原板を保持し、3DP の分割とは分けて扱います。

## 再生成と照合

リポジトリ直下、Linux x86_64、Python 3.12.14 で実行します。出力先には新しいディレクトリ名を指定してください。

```sh
work=$(mktemp -d)
uv venv --python 3.12 "$work/venv"
uv pip install --python "$work/venv/bin/python" -r engineering/acrylic-slot-r1/requirements.txt
"$work/venv/bin/python" -B engineering/acrylic-slot-r1/rebuild.py "$work/output"
node --test tests/acrylic-slot-r1.test.mjs
```

- 基準は e8ed47da の EXPOSED-RAIL-01 です。配布元と SHA-256 を `project/acrylic-case/through-slot-r1.json` に記録。2組の CAD ZIP 内の生成元と `cad/` は同じバイト列です。板だけを再生成する場合は各 ZIP の README を参照してください。
- `rebuild.py` が 2機種の固定 ZIP を検査して展開し、`cad/design.py` が STEP、DXF、輪郭、数量、検査結果を generated に出力します。配布物や既存の選択台帳は上書きしません。
- `pack.py` が BOM と板から金具を含む組立を作ります。data 内の bin は gzip JSON（mm・Z 上、行優先の 3 × 4 行列）で、GLB は m・Y 上です。`package_review.py` が CAD ZIP を作ります。STEP の時刻、DXF の識別子、同一平面内の三角分割、圧縮表現は変わり得ます。新しい ZIP のハッシュで保存済みの原本を置き換えません。
- `checkfinal.py` は原本・再生成両方の DXF の単位・外形・閉ループ、ZIP 内 SHA と輪郭を確認します。`verify.py` は STEP を再読込し、体積・共通部分、各タブと穴の対応、外縁の残り、生成した輪郭・配置・各組立 GLB の頂点、金具との交差を照合します。受け穴欠落、縁まで開いた穴、通気孔欠落、天板の基準違い、左右反転を棄却する試験を含みます。
- 計39枚。4構成の板間交差は 78＋78＋66＋66 組、各 0.00001 mm³ 未満。蓋の上昇 0、5.5、16、80、160 mm で閉じた表示部品と板を照合します。開いた基板（10BOX 4点、7U 2点）は体積確認から除外します。10BOX の底板用別体シム8枚は部品表の各ボルト軸に合わせ、Z41／Z5 に置きます。シムと軸の共通体積を STEP 再読込と両深さの GLB で確認します。それ以外の金具同士、連続経路、荷重、強度、公差、締結、運搬は判定しません。

## ビューア

現行8機種のうちこの2機種だけを `public/previews/acrylic-case/current.js` で差し替えます。残り6機種と従来の見積・細枠検査は元の生成器を使います。板・穴と金具の原点は共通で、橙色は表示専用です。拡大時の GLB は移動後の2枚を出力します。

組立資料は既存のアクリルケース試作の下に置きました。3D で接合を調べた読者が同じ機種の板と蓋を取得でき、見積専用 STL や採用済み自宅造形版と区別できるためです。

### 実画面の確認

Node 26.15.1、pnpm 10.30.3 と check.yml の Playwright 1.62.0 / Chromium を使います。Playwright を別ディレクトリに入れる場合は NODE_PATH にその node_modules を指定します。以下はリポジトリ直下で実行します。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm prepare:worker-assets
node scripts/verify-acrylic-case.mjs
node scripts/verify-acrylic-slot-r1.mjs
```

後者はローカルの dist と dist-preview を2つの配信元に対応させ、ファイルの SHA、iframe、全画面、6接合部の操作・色、GLB の絞り込み、表示失敗と復帰を確認します。SLOT_PROOF に保存先を指定すると比較用画面を記録します。実機の検証とは別です。
