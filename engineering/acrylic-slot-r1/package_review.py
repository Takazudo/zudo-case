from pathlib import Path
import zipfile,shutil,json,hashlib
D=Path('data')
for m in ['10box-v2','7u40hp-v2']:
    root=Path('generated')/m
    ten=m=='10box-v2'
    title='10BOX-v2' if ten else 'zudo-block-v2-7U40HP'
    filename='tenbox-v2' if ten else 'printed-5mm'
    ref=json.loads((Path(__file__).resolve().parents[2]/'project/exposed-rail.json').read_text())['models'][filename]
    spec='''10BOX-v2 は前底板の下面 Z36、後底板の下面 Z0。各底板の切り落としを戻し、中央の境界は Y0。底板の板本体は幅327.1 × 奥行154、突起を含む最大幅336.8。前後の壁に幅64のタブ各3本を設ける。底板の段彫りは設けず、金具下のシムを厚さ0.5とする。スタンドは参照形状。モジュール面 Z90.131、本体上縁 Z80。浅・深で内ヘリを共用できるよう、浅型の前後L金具を避ける切欠きを残した。''' if ten else '''7U40HP v2 は3U＋3U＋1U、同一平面。底板は分割のない一枚で下面 Z0。前後の壁に幅40のタブ各2本。脚座は26角の別体で固定方法は未確定。モジュール面 Z80、本体上縁 Z67.5。内ヘリ上端と浅型L金具の間に0.5の隙間を取り、内ヘリの切欠きは設けていない。'''
    text=f"""# {title} アクリル矩形穴試作 R1

板厚5 mm。単位はmm。加工・製造未承認。実物未検証。すべて設計値。

## ファイル

- body.step は本体のアクリル板一式。lid-30.step、lid-50.step はフタのアクリル板一式。フタは片方を選び、両ファイルを同じ原点で読み込む。右が+X、奥が+Y、上が+Z。金具やレールの確認はサイトの組立GLBを参照。
- dxf/ の各ファイルは個別の投影図。左下原点、水平板はXY、側板はYZ、前後板・内ヘリはXZ。穴を含めて貫通形状。溝幅・カーフ等の加工補正は含まない。
- sheets.csv は構成別の各板の外接寸法と各穴の数。profiles.json は原点を共通にした輪郭と組付け先。depth 0は本体、30と50はフタ。axis 0/1/2はそれぞれX/Y/Zを板厚方向とする。center は板厚中央の座標。holes は種類、中心2座標、全幅、全高の順。socket が閉じた矩形穴、slot がねじ調整用の両端半円の長穴、m5 が丸穴、vent が通気孔。
- checks.json はタブと穴の照合、アクリル板同士の共通体積の検査結果。clearance.json は表示メッシュでのアクリル板と周辺部品の交差の予備検査。金具同士やレール内部の接触は対象外。基板の参照メッシュの一部は閉じたソリッドではない。
- source/ に再生成用コードを同梱。Python 3.12、cadquery 2.8.0、shapely 2.2.0、ezdxf 1.4.5、numpy を使用。python3 source/design.py rebuild で両機種の板データと検証結果を再出力する。参照メッシュは再生成対象外。

## 構造

{spec}

本体は前後板の下タブを底板に通し、底板と前後板の両端のタブを左右の側板で受ける。側板と底板をL金具8個で締める。側面ねじの調整穴は5.5 × 10.5。凸部外端は受け板の外面から0.3内側。矩形の受け穴はタブに対し各辺0.2の逃げ、側面のタブ幅20と高さ12、対応穴20.4 × 5.4と5.4 × 12.4。板面上の造形専用リブは省略した。

フタの30、50はモジュールパネル表面から一枚天板内面まで。前後板上部から天板へ、天板の左右から側板へ、前後板の左右から側板へ差し込む。浅型は縦角ごとに1本、深型は2本。天板とフタ壁の間にL金具8個。矩形穴の外側に材料を残すため、フタの側板上端は天板外面より3.5高い。前後板とその金具の位置は内側へ0.6ずつずらした。前後内ヘリは高さ27.5、差し込み5.5、本体との設計隙間0.6、M5ねじ各2本、φ5.5貫通。フタは載せて外す方式。フタと本体をロックする機構はない。

位置決め用のタブに加えて、直交方向の抜けをL金具とねじで拘束する想定。板厚のばらつき、実際の切り幅、内角の仕上がり、縁の強度、締付時の割れ、工具の入り、組立・運搬時の保持は未検証。加工前に同材の小片で確認が必要。

## 参照元

https://github.com/Takazudo/zudo-case/tree/e8ed47da1a0932f9c27c5b8cebdf16f6c4d794a9
EXPOSED-RAIL-01、public{ref['download']['path']}
入力 ZIP SHA-256  {ref['download']['sha256']}
ACRYLIC-01 の板厚、前後内ヘリとM5締結を継承。今回の試作は独立した確認用データ。
"""
    (root/'README.md').write_text(text)
    for f in (Path(__file__).parent/'cad').glob('*.py'):
        (root/'source').mkdir(exist_ok=True)
        shutil.copy(f,root/'source'/f.name)
    files=sorted(f for f in root.rglob('*') if f.is_file() and f.name!='SHA256SUMS')
    (root/'SHA256SUMS').write_text(''.join(f'{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.relative_to(root)}\n' for f in files))
    with zipfile.ZipFile(D/(m+'-cad.zip'),'w',zipfile.ZIP_DEFLATED,compresslevel=8) as z:
        for f in files+[root/'SHA256SUMS']:z.write(f,m+'/'+str(f.relative_to(root)))
    with zipfile.ZipFile(D/(m+'-cad.zip'),'r') as z:print(m,len(z.namelist()),z.testzip())
