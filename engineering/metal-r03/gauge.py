"""A4 check drawing from the display mesh. All dimensions in mm."""

from pathlib import Path
import json, base64, gzip
import numpy as np
from shapely import Polygon, union_all

here = Path(__file__).resolve().parent
folder = here / "out/7u84-metal"
records = {
    r[0]: r for r in json.loads(gzip.decompress(base64.b64decode((folder / "viewer.b64").read_text())))
}
ys = [v[0] for v in json.loads((folder / "checks.json").read_text())["datum"]["end_axes_yz"]]


def section(id):
    rec = records[id]
    pts = np.array(rec[5]).reshape(-1, 3) / 1000
    faces = np.array(rec[6]).reshape(-1, 3)
    cap = pts[faces][(pts[faces][:, :, 0] == pts[:, 0].min()).all(axis=1)]
    poly = union_all([Polygon(t[:, 1:]) for t in cap])
    assert poly.is_valid and poly.geom_type == "Polygon"
    return [(round(a - ys[3], 3), round(b - 74.505, 3)) for a, b in poly.exterior.coords]


def path(id):
    return "M" + " ".join(f"{a:g},{b:g}" for a, b in section(id)) + "Z"


prof, strip = path("profile-4"), path("strip-4")
out = [
    '''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="210mm" height="297mm" viewBox="0 0 210 297">
<title>3U・7U 84HP R03 ・ 黒レールの現物照合</title>
<style>text{font-family:"Hiragino Sans","Yu Gothic",sans-serif;fill:#202a2d;font-size:3.1px}
.h{font-size:5.7px;font-weight:bold}.b{font-size:3.7px;font-weight:bold}.a{fill:#b54a1e;font-weight:bold}.sm{font-size:2.75px}.mon{font:3px Menlo,monospace}
.lead{fill:none;stroke:#bd562a;stroke-width:.25}.d{fill:none;stroke:#708486;stroke-width:.2;stroke-dasharray:1 1}.bar{stroke:#2b3e44;stroke-width:.25;fill:none}</style>
<rect width="210" height="297" fill="white"/>
<defs><g id="profile"><path d="'''
    + prof
    + '''" fill="#e0e7e6" stroke="#233d42" stroke-width=".16"/><path d="'''
    + strip
    + """" fill="#e9a169" stroke="#a0461b" stroke-width=".12"/><path d="M-3 0H3M0 -4V15" fill="none" stroke="#294a51" stroke-width=".09" stroke-dasharray=".6 .6"/></g></defs>
<text class="a" x="13" y="14">ZUDO CASE　/　3U + 7U   84HP METAL　/　R03</text><text class="mon" x="164" y="14">A4   MM   1/1</text>
<text class="h" x="13" y="25">無切断の黒レールを基板・パネルに合わせる</text>
<text x="13" y="34">在庫 125013 0432 ｜ 公開図の品番は 125010。下図は仮断面で、穴加工・押出し製造用の図面ではありません。</text>
<path class="bar" d="M13 40H197"/>
<text class="b" x="13" y="49">01　実寸 ／ 7Uの2列目と1Uを横から見る</text>
<text x="13" y="56">太い線はパネル t2 の仮断面。レールのリップを各列の外側に向けます。破線は端面M5の中心です。</text>"""
]
# 3U #2 and 1U occupy 168.191 mm between first and last center.
xs = [21 + (y - ys[2]) for y in ys[2:]]
for i, x in enumerate(xs):
    sign = 1 if i % 2 else -1
    out.append(f'<use xlink:href="#profile" transform="translate({x} 82) scale({sign} -1)"/>')
    out.append(
        f'<path class="d" d="M{x} 81V62"/><text x="{x}" y="104" text-anchor="middle" class="sm">{i + 3}</text>'
    )
for i, w, txt in [(0, 128.5, "3U   122.501"), (2, 39.65, "1U   33.659")]:
    x, y = xs[i : i + 2]
    center = (x + y) / 2
    out.append(
        f'<path class="bar" d="M{x} 62H{y} M{x} 61v2 M{y} 61v2"/><text x="{center}" y="67" text-anchor="middle" class="mon">{txt}</text><rect x="{center - w / 2}" y="69.5" width="{w}" height="2" fill="#3d5558"/>'
    )
out.append("""<text x="13" y="112">③〜④と⑤〜⑥の溝芯間隔を確認。④〜⑤の端面M5芯間は12.031 mm、②〜③は11.996 mmです。</text>
<text class="sm" x="13" y="118">手元のレール2本を切らずに片側のPCBへ当て、3U・1Uのパネルを実際に置いてリップや隣のレールとの接触を確認します。</text>
<path class="bar" d="M13 125H197"/><text class="b" x="13" y="134">02　端面拡大 ／ 3倍</text>
<use xlink:href="#profile" transform="translate(39 185) scale(3 -3)"/>
<path class="lead" d="M40 185H65 M39 153.5H65 M63 153.5V185 M60 153.5H66 M60 185H66 M39 143V140 H48.9 V143"/>
<text class="a" x="68" y="170">10.5 仮</text><text x="58" y="143" class="a">3.3 仮</text>
<path class="lead" d="M48.9 140H56 M39 185H16 M39 161.3H16"/><text class="sm" x="13" y="159">M3</text><text class="sm" x="13" y="182">M5</text>
<text x="87" y="146" class="b">在庫で確認する寸法</text>
<text x="87" y="155">A　M5軸からパネル座面まで　　　　______ mm</text>
<text x="87" y="164">B　M3溝芯からリップの内面まで　　______ mm</text>
<text x="87" y="173">C　レール幅（設計 10.0）　　　　　______ mm</text>
<text x="87" y="182">D　M3とM5の軸の横ずれ（仮 0）　　______ mm</text>
<text x="87" y="193" class="a">特にBを確認</text>
<text x="87" y="200">パネルの穴芯から端まで3.0 mmなら、Bが3.3 mmで</text>
<text x="87" y="206">片側余裕は0.3 mm。Dがあると列の芯間も変わります。</text>
<text x="87" y="216">M3ストリップ 5 × 2 mmを挿入し、端面のM5成形ねじと</text>
<text x="87" y="222">モジュールのM3ねじの首下長・底付きも確認します。</text>
<text x="87" y="232" class="sm">橙はM3ストリップ。断面細部と開口幅は簡略化しています。</text>
<path class="bar" d="M13 241H197"/><text class="b" x="13" y="250">03　無切断で使用 ／ 3U は各2本・7U は各6本</text>
<text x="13" y="258">レール 432.0 mm　　ストリップ 426.7 mm（84穴、端穴芯間 421.64 mm、中央配置で左右に各 2.65 mm）</text>
<text x="13" y="265">3U単体のM5芯間は122.536 mm。第1穴から第84穴までを測り、ストリップの左右位置を合わせます。</text>
<path class="bar" d="M13 276v4 M13 278h100 M63 276v4 M113 276v4"/>
<text x="13" y="285" class="mon">0</text><text x="63" y="285" class="mon" text-anchor="middle">50</text><text x="113" y="285" class="mon" text-anchor="end">100 mm</text>
<text x="125" y="278" class="a">用紙に合わせず100%で印刷</text><text x="125" y="284" class="sm">照合前に左の100 mmを実測してください。</text></svg>""")
(here / "out/gie-tec-84hp-A4.svg").write_text("\n".join(out))
