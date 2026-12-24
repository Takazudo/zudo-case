#!/usr/bin/env python3
"""Build the R15-NO-CORNER-BRACKETS-01 download packages from the committed, checked outputs.

Reads ``out/`` for the role packages and this revision folder for the source package.
Writes ``packages/*.zip``, the public source ZIP and ``packages-manifest.json``.
Python 3 standard library only. Deterministic: sorted members, fixed timestamp
2026-12-24 00:00:00, fixed permissions, ZIP_DEFLATED at level 9. No CAD is regenerated here,
and nothing is uploaded, quoted or ordered.

Usage (from anywhere):
    python3 engineering/r15-no-corner-brackets-01/package.py
"""
import hashlib
import io
import json
import zipfile
from pathlib import Path

REVISION = 'R15-NO-CORNER-BRACKETS-01'
HERE = Path(__file__).resolve().parent
OUT = HERE / 'out'
PACKAGES = HERE / 'packages'
MANIFEST = HERE / 'packages-manifest.json'
ROOT_DIR = HERE.parents[1]
STAMP = (2026, 12, 24, 0, 0, 0)
MODE = 0o100644
PUBLIC_DIR = 'public/downloads/candidate'
URL_DIR = '/downloads/candidate'
SOURCE_ROOT = 'zudo-case-r15-01/'
# The source package is this folder without the generated packages and caches.
SOURCE_SKIP = ('packages/', 'packages-manifest.json')
NOT_APPROVED = '7U40 金属ケースの現行の設計候補（CAD レビュー候補）です。**製造承認ではありません**（`production_approved=false`）。現物の嵌合・強度・耐久・輸送保持は未確認です。'
NOT_SENT = '価格は **未見積** です。このパッケージは業者へ送信・発注されていません。発注・アップロードには別途の明示的な許可が必要です。'


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def load_manifest():
    manifest = json.loads((OUT / 'parts-manifest.json').read_text(encoding='utf-8'))
    if manifest['revision'] != REVISION or manifest['production_approved'] is not False:
        raise SystemExit('parts-manifest.json is not the unapproved R15-01 manifest')
    refs = [ref for part in manifest['parts'] for ref in part['files'].values()] + [manifest['hole_map']]
    for ref in refs:
        data = (OUT / ref['path']).read_bytes()
        if sha256(data) != ref['sha256'] or len(data) != ref['bytes']:
            raise SystemExit('out/ file differs from parts-manifest: ' + ref['path'])
    return manifest


def dims(values, fmt='{:.2f}'):
    return ' × '.join(fmt.format(x) for x in values)


def pa12_text(manifest):
    pa12 = [p for p in manifest['parts'] if p['category'] == 'pa12']
    body = [p for p in pa12 if p['id'].startswith('body-')]
    lid = [p for p in pa12 if p['id'].startswith('lid-')]
    vol = manifest['pa12_volume_cm3']
    rows = '\n'.join('| `pa12/{id}.step` / `.stl` | {name} | {q} | {d} | {v:.4f} |'.format(
        id=p['id'], name=p['name'], q=p['quantity'], d=dims(p['dimensions_mm']), v=p['volume_mm3'] / 1000) for p in pa12)
    return f"""# {REVISION} — PA12 プリント部品（{len(pa12)}個）

{NOT_APPROVED}

- 合計 **{len(pa12)}個 = 本体 {len(body)}個 + 蓋 {len(lid)}個**。各ファイルは **数量1個** の単体モデルです。STEP と STL は同じ部品の別形式で、二重に数えません。
- 材料候補: MJF **PA12-HP、黒染め**（候補であり確定仕様ではありません）。
- 各部品は **組立姿勢のまま** 最小XYZを0へ平行移動して書き出しています。これは書き出し基準で、**検証済みの造形姿勢ではありません**。
- 最長寸法は **{manifest['longest_pa12_dimension_mm']:g} mm**（蓋）。本体の左右上下は中央で分割。造形時の反りと継ぎ目の嵌合は現物未確認です。
- CAD 体積: 本体 {vol['body']:.4f} cm³、蓋 {vol['lid']:.4f} cm³、合計 {vol['total']:.4f} cm³（見積額ではありません）。
- {NOT_SENT}

R14から変わるのは角のガード4個だけです。縦角のねじを受けていた面とその長穴をなくしました。辺のガード12個と蓋枠8個の形状はR14と同じです。

| ファイル | 部品 | 数量 | 寸法 mm | 体積 cm³ |
|---|---|---:|---|---:|
{rows}
"""


def pa12_body_package(manifest):
    """Guard the geometry evidence against changes to either STEP in a pair."""
    order = json.loads((OUT / 'pa12-body-order.json').read_text(encoding='utf-8'))
    if order['revision'] != REVISION or order['rotation_degrees_about_z'] != 180:
        raise SystemExit('Unexpected PA12 body equivalence revision or transform')
    body = {p['id']: p for p in manifest['parts'] if p['category'] == 'pa12' and p['id'].startswith('body-')}
    groups = order['groups']
    positions = [p for g in groups for p in g['positions']]
    if len(groups) != 8 or sorted(positions) != sorted(body):
        raise SystemExit('PA12 body groups must cover each body position exactly once')
    files, rows = [], []
    for g in groups:
        ids = g['positions']
        model = g['model']
        if len(ids) != 2 or model != ids[0] or g['quantity'] != 2 or g['step_sha256'] != {
            p: body[p]['files']['step']['sha256'] for p in ids
        }:
            raise SystemExit('Recheck the STEP equivalence for ' + model)
        name = 'R15-01-' + model
        for ext in ('step', 'stl'):
            files.append((name + '.' + ext, body[model]['files'][ext]['path']))
        remark = ' / '.join('R15-01-' + p + '.step' for p in ids)
        rows.append(f"| `{name}.step` / `.stl` | 2 | {body[ids[0]]['name']}／{body[ids[1]]['name']} | `{remark}` |")
    text = "\n".join(rows)
    return ('pa12-body', files, f"""# {REVISION} — 本体ガードのみ（8形状×各2個）

{NOT_APPROVED}

- **本体16個 = 8形状×各2個**。蓋・アルミ板・家庭印刷部品は含みません。
- 1行につき STEP または STL の**片方**を選び、数量2で指定します。全形状を一度ずつアップロードします。
- 材料候補: MJF **PA12-HP、黒染め**。下表の Remark は購入者が組立位置を確認するためのファイル名で、加工指示ではありません。
- 2つの位置はZ軸周りの180°回転で同じ形になります。鏡像になるコーナー2種は統合しません。元データと全位置別一式は保持しています。
- R15のアルミ板と組み合わせます。分割した側辺の反り、薄いリブの造形性、実物の嵌合は未確認です。発注・製造の承認を示すものではありません。

| 入稿ファイル | 数量 | 組立位置 | Remark（STEPファイル名のみ） |
|---|---:|---|---|
{text}
""")


def aluminum_text(manifest):
    sheets = [p for p in manifest['parts'] if p['category'] == 'aluminum']
    c = manifest['sheet_cutouts']
    slot_sizes = sorted({(s[2], s[3]) for p in sheets for s in p['flat_pattern']['slots_xy_length_width_angle_mm']})
    upper_d = sorted({h[2] for p in sheets if p['id'] not in ('lid-plate', 'panel-floor') for h in p['flat_pattern']['round_holes_xy_d_mm']})
    if len(slot_sizes) != 1:
        raise SystemExit('unexpected slot sizes')
    rows = '\n'.join('| `aluminum/{id}.step` / `.stl` / `.dxf` | {name} | {q} | {d} | {s} | {r} | {ch} |'.format(
        id=p['id'], name=p['name'], q=p['quantity'], d=dims(p['dimensions_mm'], '{:g}'),
        s=c['per_sheet'][p['id']]['slot'], r=c['per_sheet'][p['id']]['round'],
        ch='縦角の長穴4個なし' if p['changed_from_r14'] else 'R14 と同一形状') for p in sheets)
    return f"""# {REVISION} — アルミ板（{len(sheets)}枚）

{NOT_APPROVED}

- 板 **{len(sheets)}枚**、各1枚。材料候補: **A5052 t1.5、加工後黒アルマイト**（候補であり確定仕様ではありません）。
- STEP / STL / DXF は同じ板の別形式で、数量を重複させません。
- 機能穴は合計 **{c['total']}個 = 本体長穴 {c['body_slots']}個（{slot_sizes[0][0]:g} × {slot_sizes[0][1]:g} mm）+ 本体上端の丸穴 {c['body_upper_round_holes']}個（Ø{upper_d[0]:g}）+ 左右下中央 {c['side_lower_centers']}個（Ø5.5）+ レール用丸穴 {c['rail_round_holes']}個 + 蓋丸穴 {c['lid_round_holes']}個**。位置は `panel-hole-map.csv`（各板の左下を原点とした展開図の座標）を参照してください。
- 壁4枚から縦角の長穴を各4個なくしました。残る長穴（中心は曲げ外面から12.2 mm、定規写真から推定）、丸穴、外形、底板、蓋板はR14と同じです。縦角の金具がない状態での直角・剛性は現物未確認です。
- **専用の吊り穴はありません**。アルマイト処理時の吊り方は業者に**未確認**です。
- {NOT_SENT}

| ファイル | 板 | 数量 | 外形 mm | 長穴 | 丸穴 | R14 との違い |
|---|---|---:|---|---:|---:|---|
{rows}
"""


def home_text(manifest):
    home = [p for p in manifest['parts'] if p['category'] == 'home-print']
    w = manifest['washers']
    s = manifest['body_screws']
    lf = manifest['lid_fasteners']
    rows = '\n'.join('| `home-print/{id}.step` / `.stl` | {name} | {q} | {d} |'.format(
        id=p['id'], name=p['name'], q=p['quantity'], d=dims(p['dimensions_mm'], '{:g}')) for p in home)
    lengths = "、".join(f"M5×{k} を{v}本" for k,v in s["by_length_mm"].items())
    return f"""# {REVISION} — 家庭印刷の部品（丸ワッシャー）

{NOT_APPROVED}

家庭での **黒ASA** 印刷部品です。業者への発注品ではなく、PA12 パッケージに混ぜません。外側も同じ座金に揃えます。

| ファイル | 部品 | 使用数 | 寸法 mm |
|---|---|---:|---|
{rows}

- L金具と板の間は、各脚につき丸ワッシャー1枚。板の隙間はガードのリブで決めます。
- 丸ワッシャーの使用数は **{sum(w.values())}個 = 本体外側 {w['body_outside']}個 + 前後上端の内側 {w['body_upper_inside']}個 + L金具の下 {w['bracket_inside']}個 + 蓋の壁 {w['lid_wall']}個**。レール用は別です。
- これらの書き出しには **プリンター設定は含まれていません**。スライサー設定・造形姿勢は利用者が決めます。

## 一緒に用意する購入品（モデル上の数量）

- 本体は{lengths}。通常ナット{s['by_nut_type']['normal']}個、ナイロンロックナット{s['by_nut_type']['nylon-lock']}個、金属L金具8個。
- 蓋: M5×12 ネジ {lf['vertical_screws'] + lf['horizontal_screws']}本（天板 {lf['vertical_screws']} + 壁 {lf['horizontal_screws']}）、M5 ナイロンロックナット {lf['nuts']}個。
- M5×8は左右の上端4本と下中央2本のみ。公称のねじ掛かりは上1.5 mm、下2.5 mmです。金具の穴位置、ねじの掛かりと緩み止めの効きは現物確認が必要です。
"""


def package_specs(manifest):
    files = lambda cat: [(r['path'], r['path']) for p in manifest['parts'] if p['category'] == cat for r in p['files'].values()]
    return [
        ('pa12', files('pa12'), pa12_text(manifest)),
        pa12_body_package(manifest),
        ('aluminum', files('aluminum') + [('panel-hole-map.csv', manifest['hole_map']['path'])], aluminum_text(manifest)),
        ('home-print', files('home-print'), home_text(manifest)),
    ]


def build_zip(entries):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name, data in sorted(entries, key=lambda e: e[0]):
            info = zipfile.ZipInfo(name, date_time=STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = MODE << 16
            zf.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return buf.getvalue()


def source_files():
    out = []
    for p in HERE.rglob('*'):
        rel = p.relative_to(HERE).as_posix()
        if p.is_file() and '__pycache__' not in rel and not rel.startswith(SOURCE_SKIP):
            out.append(rel)
    return sorted(out)


def main():
    manifest = load_manifest()
    PACKAGES.mkdir(exist_ok=True)
    records = []
    for role, files, start_here in package_specs(manifest):
        start = start_here.encode('utf-8')
        entries = [('START-HERE.md', start)]
        members = [{'name': 'START-HERE.md', 'source': 'package.py (generated text)', 'sha256': sha256(start)}]
        for name, src in files:
            data = (OUT / src).read_bytes()
            entries.append((name, data))
            members.append({'name': name, 'source': 'out/' + src, 'sha256': sha256(data)})
        members.sort(key=lambda m: m['name'])
        blob = build_zip(entries)
        filename = f'{REVISION}-{role}.zip'
        (PACKAGES / filename).write_bytes(blob)
        records.append({'role': role, 'path': f'packages/{filename}', 'public_path': f'{PUBLIC_DIR}/{filename}',
                        'url': f'{URL_DIR}/{filename}', 'bytes': len(blob), 'sha256': sha256(blob), 'members': members})
    source_name = f'{REVISION}-source.zip'
    source_members, source_entries = [], []
    for rel in source_files():
        data = (HERE / rel).read_bytes()
        source_entries.append((SOURCE_ROOT + rel, data))
        source_members.append({'name': SOURCE_ROOT + rel, 'source': rel, 'sha256': sha256(data)})
    source_blob = build_zip(source_entries)
    (ROOT_DIR / PUBLIC_DIR / source_name).write_bytes(source_blob)
    records.insert(0, {'role': 'source', 'path': None, 'public_path': f'{PUBLIC_DIR}/{source_name}',
                       'url': f'{URL_DIR}/{source_name}', 'bytes': len(source_blob), 'sha256': sha256(source_blob),
                       'root': SOURCE_ROOT, 'members': source_members})
    MANIFEST.write_text(json.dumps({
        'revision': REVISION,
        'model': '7u40',
        'production_approved': False,
        'input_root': 'out/',
        'deterministic': {'timestamp': '2026-12-24T00:00:00', 'mode': '0644', 'compression': 'ZIP_DEFLATED level 9',
                          'member_order': 'sorted by name'},
        'paths_relative_to': 'engineering/r15-no-corner-brackets-01/',
        'packages': records,
    }, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    for r in records:
        print(f"{r['role']}: {r['bytes']} bytes {r['sha256']}")


if __name__ == '__main__':
    main()
