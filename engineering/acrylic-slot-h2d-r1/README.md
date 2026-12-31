# アクリル板の原寸仮組み用データ R1

[#204](https://github.com/Takazudo/zudo-case/issues/204) ／ [配布物](../../public/downloads/studies/acrylic-slot-h2d-r1/) ／ [形状と逆変換](../../project/acrylic-slot-h2d-r1/geometry.json) ／ [配布物の長さと SHA-256](../../project/acrylic-slot-h2d-r1/assets.json)

アクリルの原板を保ち、5 mm 板の仮組み用コピーだけを PLA で試すための資料。板端は単純な突き合わせで、固定部品はない。シム、足、金具、レール、ねじ、ガードは印刷しない。保持、締付、荷重、運搬、現物の嵌合は未検証。製造未承認、価格未定。

| 機種 | 原板数 | 本体 1–4 番 | 浅蓋 5–7 番 | 深蓋 8–11 番 | 両蓋を収録した部品数 | 1台分 |
|---|---:|---:|---:|---:|---:|---:|
| 10BOX-v2 | 20 | 8 | 8 | 8 | 24 | 16部品・7プレートまたは8プレート |
| zudo-block-v2-7U40HP | 19 | 6 | 8 | 8 | 22 | 14部品・7プレートまたは8プレート |

各機種の3MFは11プレート。1台分には本体と片方の蓋を使う。板の分割と、36プレートを超えたときのファイル分割は別の処理。浅蓋・深蓋はモジュール表面から天板内面まで30・50 mm。各蓋の前後内ヘリも含む。旧H2D-RIGHT-01の12仕様と見積用STLは入力に使わない。

## 原板と分割の照合

基準は e8ed47da1a0932f9c27c5b8cebdf16f6c4d794a9、原板は矩形受け穴の試作 5b74390e5966a269c85c76f260a46eb49b14b8d0。公開用CAD ZIPのバイト列と各内部チェックサムを照合して同梱の生成器で再出力する。両機種の profiles.json、sheets.csv、checks.json のバイト一致と STEP 6件の再読込を確認。各タブと受け穴の寸法、占有体積、通し穴を検査した。板同士の共通体積は4構成の78＋78＋66＋66組で最大0 mm³。許容差は 1e-5 mm³。

単位は mm、右が +X、奥が +Y、上が +Z。10BOX の前底板は Y−154〜0、下面 Z36。後底板は Y0〜154、下面 Z0。段差36を維持し、端を切り落とさず、底板に座ぐりはない。金具下に別体0.5 mmシムを使う想定。7U は底板1枚。アクリルの天板は各蓋1枚のまま。

実ソリッドのタブを含む全頂点の凸包を単体で試した。0°・90°・斜めの順に32枚が収まった。10BOX の前後板と内ヘリ、7U の側板は45°でも収まる。残る7枚について0°以上180°未満を0.01°刻みで調べ、各角度の幅−321と奥行−316の大きい方の最小値を記録した。凸包頂点の平均から最遠点までの距離を R とすると、最寄りの角度までの幅・奥行変化は 2R × 0.005°（ラジアン換算）以下。最大でも0.040 mm未満で、超過量を解消できない。

| 造形用コピー | 枚数 | 最小超過 mm | 切断面 | 分割後の寸法 mm | 開口境界まで mm |
|---|---:|---:|---|---|---:|
| 10BOX 前後底板 | 2 | 15.8 | X=+48 | 幅216.4 / 120.4 | 15.8 |
| 10BOX 天板 | 2 | 15.8 | X=+48 | 幅216.4 / 120.4 | 15.8 |
| 7U 底板 | 1 | 28.0 | Y=0 | 奥行各174.5 | 22.25 |
| 7U 天板 | 2 | 26.8 | Y=0 | 奥行各173.9 | 82.5 |

10BOX の X=0 は中央の幅64.4の受け穴を横切る。X=48 はその右端32.2と隣の左端63.8の中間。側方のタブと床の金具、蓋の前後金具のねじ軸を避ける。7U の Y=0 は前後の受け穴の間にあり、最寄りの床金具のねじ軸は Y=±25、側方のタブ端は Y=±50。いずれも通気孔は縦板にあり、レールの取付軸と金具の座を分断しない。7Uの側板中央付近のレール穴も一体のまま。荷重が継ぎ目を通って伝わること、継ぎ目の保持力は保証できない。

- CADで二つの半空間に切り分け、再結合して単一ソリッドと照合した。cad_residuals_mm3 は順に重なり、欠損、余分な体積、体積和の差。各絶対値は 1e-5 mm³ 未満。継ぎ目に設計隙間はない。
- CADの平板を線形公差0.0002、角度公差0.05 radで三角形化し、小数8桁で共有点を統合。JSONを読み直し、上下各面の三角形の被覆、全境界の垂直な壁、辺の対向、オイラー標数、正体積を検査。再構成した上下の輪郭は同じで、穴を含む有効な単一多角形。曲線は独立に四分円あたり256辺で照合した。外周・開口形状と開口外接寸法の最大差0.000214 mm未満、許容値0.001 mm。外周までの最小残り幅3.25 mm。401開口の所属を一つずつ確認した。
- 分割後のメッシュを戻した和と分割前メッシュの対称差は 1e-5 mm² 未満。曲面の弦近似による各メッシュと厳密なCADの体積差は最大0.111 mm³未満。CAD間の体積判定とは分けて記録した。
- geometry.json の各 pieces に造形下面 down、剛体変換 to_assembly、元の穴の0始まり番号、外接箱と体積を記録。source の頂点 [u,v,w,1] に3行4列の行列を左から掛けると組立座標になる。3MFでは各メッシュをZ周りに角度分回して最小座標を引き、buildの平行移動を加えている。逆変換の際はこの順を逆にたどる。反転や縮尺変更はない。

## 再生成

統合後のリポジトリのルートから実行する。Linux x86-64、Python 3.12.14、CadQuery 2.8.0、cadquery-ocp 7.9.3.1.1、Shapely 2.2.0、NumPy 2.3.5、ezdxf 1.4.5、Node 26.15.1、pnpm 10.30.3。空の作業領域を公開フォルダの外に作る。公式 [Bambu Studio 02.09.02.65](https://github.com/bambulab/BambuStudio/releases/tag/v02.09.02.65) の Ubuntu 22.04 版を使う。Xvfb、xauth と共有ライブラリが必要。今回の Debian 13 では作業領域に trixie の xvfb・libwebkit2gtk-4.1-0 と依存ライブラリ、bullseye の libtiff5・libwebp6 を展開した。AppRun はライブラリ探索先を自分の bin に限定するので、不足する共有ライブラリだけをそのディレクトリから参照させた。AppRun と実行ファイルの固定ハッシュは zslice が再検査する。

```sh
set -eu
repo=$PWD
scratch=$(mktemp -d)
E=$repo/engineering/acrylic-slot-h2d-r1
D=$repo/public/downloads/studies/acrylic-slot-h2d-r1
CAD=$repo/public/downloads/studies/acrylic-slot-r1
python3.12 -m venv "$scratch/env"
. "$scratch/env/bin/activate"
python -m pip install cadquery==2.8.0 cadquery-ocp==7.9.3.1.1 shapely==2.2.0 numpy==2.3.5 ezdxf==1.4.5
pin=cbb88ee5f229106c7f9205a3b0352a54c5c459e8
git init "$scratch/tools"
git -C "$scratch/tools" fetch --depth=1 --no-tags https://github.com/Takazudo/chatgpt-zdev.git "$pin"
test "$(git -C "$scratch/tools" rev-parse FETCH_HEAD)" = "$pin"
git -C "$scratch/tools" checkout FETCH_HEAD -- skills/zslice
Z=$scratch/tools/skills/zslice
cd "$scratch"
asset=BambuStudio_ubuntu22.04-v02.09.02.65-20261208150728.AppImage
curl -fL "https://github.com/bambulab/BambuStudio/releases/download/v02.09.02.65/$asset" -o "$asset"
echo "324c25c83256177ef917cc7aeaccab564e9b669aa74d232973affdc7ee8ef099  $asset" | sha256sum -c -
chmod u+x "$asset"
"./$asset" --appimage-extract
STUDIO=$scratch/squashfs-root/AppRun
xvfb-run -a "$STUDIO" --help
cd "$repo"
for n in first repeat
do
  W=$scratch/$n
  python3 "$E/build.py" --cad "$CAD" --tool "$Z" --work "$W" --studio "$STUDIO"
  python3 "$E/publish.py" --work "$W" --tool "$Z" --out "$W/downloads" --baseline "$D/manifest.json"
  cmp "$W/geometry.json" project/acrylic-slot-h2d-r1/geometry.json
  cmp "$W/assets.json" project/acrylic-slot-h2d-r1/assets.json
  diff -rq "$W/downloads" "$D"
done
node --test tests/h2d-acrylic-slot*.test.mjs
node --test tests/h2d*.test.mjs
```

build.py は元の zslice を変更せず、固定ハッシュを照合してから例の5部品・4プレートと実データの順に実行する。例の Example.3mf は SHA-256 0e82d70938802531ba77cb1f73017916175822543a689c4cc44369a991d8cde5。実データのコマンドは次のとおり。再実行時は新しい出力先を使う。構造だけの検査では build と verify の --studio を省略できる。その場合は未スライスであり、publish.py は配布を停止する。

```sh
python3 "$Z/scripts/zslice.py" build --manifest "$W/input/parts.json" --out "$W/output" --studio "$STUDIO"
python3 "$Z/scripts/zslice.py" verify-set --manifest "$W/input/parts.json" --index "$W/output/index.json"
for f in "$W"/output/*.3mf
do
  python3 "$Z/scripts/zslice.py" verify --project "$f" --studio "$STUDIO" || exit 1
done
```

配布ZIPから配置だけ再現するときは展開先の source/parts.manifest.json を --manifest に渡す。publish.py は3MFと索引を変更せず、配置図の投影を使い日本語の説明を付け、ZIP内の固定プリセットを source/h2d.json としても配置する。初回の記録には --baseline を指定しない。再生成時は同じ3MFの実測結果、全診断、配置に一致した場合だけ初回の時間・重量を表示用に使う。実行ごとの値は作業領域の output/manifest.json と各 verify.json に残る。時間・重量の差をスライスの成否判定には使わない。

## 配置とStudioの検査結果

- 初回は天板の向きを指定し、ほかは自動で10BOXが13枚、7Uが12枚。長い板を組にし、各板の角度と同じ長さの板を置く順序を変えて合計22枚にまとめた。10BOX本体の端板は32°・212°、浅蓋は25°・205°の端板と25°の内ヘリを同居。天板はすべて306.8をXに向けた。7U浅蓋は55°・54°の側板を同居させ、天板を同長の前後板より先に置いた。有限の探索であり最小枚数は未証明。
- 両機種とも右ノズル範囲 X25–350、Y0–320、除外域 X145–256、Y310–326。実測した凸包の最小距離は外周2.00、除外域2.00、別部品4.00 mm。判定の数値許容差は 1e-6 mm。支持は全点オフ、ブリム自動。書出したスライスで支持・ブリム・スカートの押出区間はすべて0。ツリー支持の既定値に関する診断は残る。
- 7U本体4番の底板 Y 正側は0°で FillFloatingConcentric.cpp の ZFiller（both point in subject、1, 2, 1, 0）を2件観測し、再実行でも再現。該当3MFの SHA-256 は 57e314f632bbe4e2b899e29df5d343be0ed70477c5fd306121146140ee06e58e。4,228三角形をそのまま90°回し、外形を235.8×174.5から174.5×235.8にした。再スライスで診断0件。生成器やプリセットの書換えはない。
- 最終版は各機種で2回の新規生成と各回の verify、計4回ずつを個別のデータディレクトリで実スライスした。すべて --arrange 0 --orient 0 --slice 0、終了値0、return_code 0、Success.。各回で全11枚のローカル番号、名称、三角形数、外接箱（差0.001 mm未満）、時間、重量、警告欄、スロット1の GFA00、正規化後のマッピングと配置を検査。全警告欄が空、Qhull・ZFiller は0件。表示に使う初回と再生成の試算はプレートあたり最大33.984秒・0.0164 g未満の差。配布3MF、配置図、JSON、ZIPは初回試算で再集計するとバイト一致した。
- 両ノズル0.6 mm。プロジェクトと全プレートで Manual、filament_map は 2,2、filament_nozzle_map は 1,1、physical_extruder_map は 1,0、プレートの filament_maps は 2 2。Bambu PLA Basic を使用、スロット2は Generic PLA。初層0.30 mm、通常0.24 mm、壁2周、充填15%、層ごとに造形する設定。
- 各機種の1〜11番すべてで開始マクロの T1001 と終了マクロの T65535、T65279 に無効命令の診断が各11件。機種ごとにシステム側の機種・工程プリセットの検索失敗2件、色情報不足1件、ノズル一覧構築11件、ツリー支持の既定値の診断が部品数と同数、最後の11番の処理後に Wayland と GLFW 65544 が各1件。内蔵設定でのCLI検査結果であり、GUIやファームウェアでの動作は未確認。診断は manifest.json に保持する。
- 配布物は編集可能な5メンバーの3MF 2件と関連資料。機械コード、検査用書出し、ログは配布しない。check.py は標準ライブラリだけで両面の向き、穴の輪郭、右マップ、配置、3MF・SVGの頂点と投影、ZIP全件を照合する。陰性試験には閉じたメッシュのまま受け穴をふさぐ変更を含む。統合時に公開用CAD ZIPも照合する。
