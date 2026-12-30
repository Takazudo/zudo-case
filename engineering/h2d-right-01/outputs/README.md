# H2D-RIGHT-01　右ノズルの配置とスライス記録

[#199](https://github.com/Takazudo/zudo-case/issues/199) ／ [入力](../inputs/README.md) ／ [照合結果](../../../project/h2d-right-01/outputs.json) ／ [配布ページ](../../../src/content/docs/fdm-guard/h2d.mdx)

金属は本体、アクリルは本体と浅蓋・深蓋を各1組。12仕様306点を159枚に配置した。アクリルの仮組みでは蓋を一方だけ選ぶ。金属の10BOX側板は入力の公称幅に余裕がない。板の突き合わせとテープで位置を確かめるための試作で、荷重試験・運搬・製造には使わない。FDM-GUARD-01 の未スライス記録、承認状態、元の板と枠は変更しない。

## 再生成

基準は zudo-case の 1061bc766d718e1d83cfa55fd935942f57fcb2d3。Linux x86-64、Python 3.12.14、NumPy 2.3.5、Shapely 2.1.2、Node 26.15.1、pnpm 10.30.3 を使用。Git と Xvfb、xauth、Studio の共有ライブラリが必要。公開領域外に空の作業ディレクトリを用意し、以降の `scratch` はその絶対パス、`repo` はこのリポジトリのルートとする。

[Studio 02.09.02.65](https://github.com/bambulab/BambuStudio/releases/tag/v02.09.02.65) の Ubuntu 22.04 版を作業ディレクトリに置き、次の手順で照合する。配布済みの R6 4ファイルを再入力に使える。元の空プロジェクトは不要。

```sh
set -eu
cd "$scratch"
asset=BambuStudio_ubuntu22.04-v02.09.02.65-20261208150728.AppImage
echo "324c25c83256177ef917cc7aeaccab564e9b669aa74d232973affdc7ee8ef099  $asset" | sha256sum -c -
chmod u+x "$asset"
"./$asset" --appimage-extract
xvfb-run -a ./squashfs-root/AppRun --help
pin=cbb88ee5f229106c7f9205a3b0352a54c5c459e8
git init zslice
git -C zslice fetch --depth=1 --no-tags https://github.com/Takazudo/chatgpt-zdev.git "$pin"
test "$(git -C zslice rev-parse FETCH_HEAD)" = "$pin"
git -C zslice checkout FETCH_HEAD -- skills/zslice
cd "$repo"
pnpm install --frozen-lockfile
python3 engineering/h2d-right-01/outputs/build.py \
  --tool "$scratch/zslice" --studio "$scratch/squashfs-root/AppRun" \
  --r6 public/downloads/studies/h2d-right-01 --work "$scratch/run"
node --test tests/h2d*.test.mjs
```

- `build.py` は入力の export.py を実行し、固定表で12仕様の parts.json と各 STL を照合する。8仕様212点は zslice.py の `build --manifest parts.json --out out` と `verify-set` で再現する。angles.json は STL の造形面に対する追加の面内回転（度）。短い枠は軸をそろえ、長い板は対角に沿わせて短い部品を空きに置く。板・枠と本体・浅蓋・深蓋の境界をまたがない。最大28枚で全機種1ファイルに収まる。
- Studio で片持ち警告のあった金属の3U60、3U84、7U84の枠14点とアクリル7U60浅蓋の左右に個別サポートを追加した。金属7U60の左右も支持する。アクリル7U60の18番では枠が範囲内でも支持経路の一部が余白を侵した。`inset.py` で初期配置のバイト一致を確認してから対角の両端を X・Y 各5 mm 内側に寄せ、同じライターで再生成した。初期の out は中間生成物。最終の12ファイルすべてに `verify --project … --studio …` を実施する。
- R6の4仕様94点は元のハッシュに固定。板は分割面の三角形の張り方が異なるため、上下の面をそれぞれ結合し、同じ面内回転で外周・穴・長穴の境界と厚さを比較した。最大差は0.000020 mm未満。枠と新規メッシュは三角形の頂点番号、面内剛体移動後の各頂点、Z方向を比較した。0.0001 mm以上の差、欠品、余分な部品、数量違いは停止条件。
- `run/downloads` だけが配布対象。`run/outputs.json` を台帳と比較する。3MFのSHA-256、各物体の名称と三角形数、プレート範囲を確認する。時間・重量、ログの診断数は同じ入力でも変動するため、見積もりを含むHTMLとZIPのハッシュも変わり得る。配置図は3MFの頂点に配置変換を適用してプレート原点を引き、上向き三角形の投影を重ねた。サポート・ブリムは描かない。

## Studio での照合

毎回新しいディレクトリで `xvfb-run -a "$studio" --debug 4 --arrange 0 --orient 0 --datadir "$PWD/data" --slice 0 --export-3mf audit.3mf "$project"` を実行。検査用の一時出力は配布しない。全12仕様で2回ずつ終了値0、result.json は return_code 0・Success.、全プレートの warning_message は空。名称、個数、三角形、外接箱（差0.001 mm未満）、見積時間、重量、使用フィラメントを照合した。台帳は2回目の結果。bbox はプロジェクト座標での X・Y・Z・幅・奥行き・高さ、単位 mm。contextPlates はログの処理位置で、個別のエラー原因を表さない。

- 両ノズル0.6 mm、右を手動指定。プロジェクトは Manual、filament_map は 2,2、filament_nozzle_map は 1,1、physical_extruder_map は 1,0。各プレートも Manual、2 2。再出力後も設定を照合した。全点がスロット1の PLA Basic。スロット2の Generic PLA を維持した。初層0.30、通常0.24、壁2周、充填15%、自動ブリム、層ごと。
- X25–350、Y0–320から X145–256・Y310–326 を除外した。全頂点の凸包と実際のサポート・ブリム経路（円弧・線幅込み）に端・除外域から2 mmの余白を確保。部品の凸包間は最小4 mm。2回目の支持経路は20,865区間で、ブリムの押出は検出しなかった。
- R6金属の10BOX前後板と7U40左右板の近くで各4件の Qhull 初期凸包が薄いという警告。近傍のメッシュ診断で開放辺・非多様体辺・反転面はいずれも0。凸包の数値精度や実物の品質を保証しない。
- 各プレートで T1001 は開始マクロ、T65535 と T65279 はそれぞれ終了マクロにある。CLI が各命令を無効と報告した。実機側での解釈は未確認。機械プリセットは書き換えていない。
- 同一3MFの初回は金属7U40の6番、再実行は金属3U60の4番で、それぞれ浮いた同心円充填処理（FillFloatingConcentric）の ZFiller エラー2件。プレートの警告欄だけでは見えない。原因・影響は未確定で、両方とも充填経路を別途確認する必要がある。
- システム側の機種・工程プリセット2件の検索失敗、色情報不足、ノズル一覧構築、ツリー支持の既定値、書出時の Wayland・GLFW 初期化失敗（65544）も記録した。埋込設定と再出力の照合、CLI のスライス結果だけを扱い、GUIの表示や機器の動作は判定しない。

## 画面と配布の確認

Chromium で開発版とビルド版を比較した。変更前は /docs/fdm-guard/ と /docs/fdm-guard/files/、変更後はこの2ページに /docs/fdm-guard/h2d/ を加え、明暗両テーマで同条件の画面を保存した。

| 表示領域 | 明・暗の確認結果 |
|---|---|
| 390 × 844 | 表は幅342 pxに収まり、見出しとリンクは折り返して読める。モバイルサイドバーから到達可能。 |
| 1440 × 900 | 表は幅693 px。サイドバー・本文・目次が重ならず、機種と材料の対応が読める。 |

配布14リンクのキーボード移動とフォーカス枠を確認。リンクの最小コントラスト比は明5.65、暗7.57。横はみ出しと最終画面のコンソールエラーは0。開発版と分離したビルド資産で全13バイナリの実ダウンロード、署名・長さ・MIME・SHA-256、存在しない3MFの404を確認した。開発版のHTMLだけ末尾に開発用再読込スクリプトが付くため、その44バイトを区別した。ビルド版とZIP内のHTMLは同一。ブラウザーのローカルファイル表示は管理設定で制限されたため、HTTPで読み込んでから通信を切り、機種移動と投影を確認した。本番への反映は確認対象外。
