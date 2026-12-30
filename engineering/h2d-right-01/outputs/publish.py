"""Package only checked, editable projects and their self-contained plate map."""
import json
import re
import shutil

from build import CASES, HERE, LOCK, PIN, R6, filename, model_path, require, sha

INTRO = """<!doctype html>
<html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%23075c62'/%3E%3Cpath fill='white' d='M4 3h2v4h4V3h2v10h-2V9H6v4H4z'/%3E%3C/svg%3E">
<title>H2D 右ノズル | プレート配置と見積もり</title>
<style>
:root{color-scheme:light dark;font:16px/1.65 system-ui,sans-serif;--ink:#203139;--bg:#f5f6f4;--card:white;--line:#b8c7c9;--accent:#075c62}
@media(prefers-color-scheme:dark){:root{--ink:#e4eceb;--bg:#192123;--card:#222e31;--line:#526366;--accent:#91dfd8}}
body{max-width:1120px;margin:auto;padding:1rem;color:var(--ink);background:var(--bg);overflow-wrap:anywhere}
h1,h2,h3,p{margin:.45rem 0}h1{font-size:clamp(1.45rem,4vw,2.2rem)}
h2{margin-top:2.5rem;border-top:2px solid var(--accent);padding-top:.8rem}
a{color:var(--accent);text-underline-offset:.22em}a:focus-visible{outline:3px solid currentColor;outline-offset:3px}
nav,.plates{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,295px),1fr));gap:1rem;margin:1rem 0}
nav{grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:.4rem}
article,nav a{background:var(--card);border:1px solid var(--line);border-radius:.5rem;padding:.85rem}
article{break-inside:avoid}h3{font-size:1rem}svg{display:block;width:100%;height:auto}
ul{padding-left:1.25rem;margin-bottom:0}li,code{font: .85rem/1.6 ui-monospace,monospace}
</style>
<main id="top">
<strong>H2D-RIGHT-01　／　0.6 mm・右ノズル</strong>
<h1>機種ごとのプレート配置</h1>
<p>金属は本体だけです。アクリルは本体に浅蓋 30 mm か深蓋 50 mm の片方を加えます。板と細枠・当て板は別のプレートです。</p>
<p>上から見たメッシュの投影です。青緑は板、紺は細枠・当て板、薄赤は使用範囲外です。サポートとブリムは図に含みません。</p>
<p>時間と重量は Studio 02.09.02.65 で PLA Basic を使った初回の試算です。再スライスすると値が変わることがあります。実材の性質は再現しません。現物未確認・製造未承認です。</p>
<p>全プレートの警告欄は空ですが、ログには T1001、T65535、T65279、プリセット読込と画面初期化の診断が残ります。{qhull}金属の 7U40HP と 10BOX の6番、3U60HP の4番で充填処理の ZFiller エラーを観測しました。発生回数は実行によって変わります。充填品質への影響は未確認です。Studio で再確認してください。</p>"""
GROUPS = {'body': '本体', 'lid30': '浅蓋 30 mm', 'lid50': '深蓋 50 mm'}
MAT = {'board': '板', 'guard': '細枠・当て板'}


def title(case):
    return filename(case).split('-')[0] + ('　金属' if case.startswith('metal') else '　アクリル')


def cards(case, row, meshes, display):
    import zslice

    yield f'<section id="{case}"><h2>{title(case)}</h2>'
    yield f'<a download href="{row["file"]}">{row["file"]}</a>　{len(row["plates"])} 枚'
    yield f'<p><code>SHA-256　{row["sha256"]}</code></p>'
    labels = []
    for bucket, (lo, hi) in row['ranges'].items():
        group, mat = bucket.split()
        span = str(lo) if lo == hi else f'{lo}–{hi}'
        labels.append(f'{GROUPS[group]}の{MAT[mat]} {span}')
    yield '<p>' + ' ／ '.join(labels) + '</p><div class="plates">'
    # Keep the published estimates tied to the exact 3MF they were measured on.
    # Each fresh Studio run retains its own unrounded measurements in outputs.json.
    require(display['sha256'] == row['sha256'], 'stale estimates: ' + case)
    for p, (minutes, grams) in zip(row['plates'], display['minutesGrams'], strict=True):
        label = p['label']
        color = '#08645f' if p['material'] == 'board' else '#273b83'
        yield f'<article><h3>{label}</h3>'
        yield f'<p>約 {minutes} 分 ／ {grams:.2f} g</p>'
        yield f'<svg role="img" aria-label="{label} の上面図" viewBox="0 0 350 320" xmlns="http://www.w3.org/2000/svg">'
        yield '<rect width="350" height="320" fill="#eef2f4"/><path fill="#f3bab8" d="M0 0h25v320H0Z M145 0h111v10H145Z"/>'
        yield f'<g fill="{color}">'
        for obj in p['objects']:
            yield zslice.projection(meshes[obj['name']])
        yield '</g></svg><ul>'
        for obj in p['objects']:
            support = '（サポート指定）' if obj['support'] else ''
            yield f'<li>{obj["name"]}{support}</li>'
        yield '</ul></article>'
    yield '</div><a href="#top">機種一覧に戻る</a></section>'


def diagnostics(studio):
    # Only fixed categories may leave the scratch directory.
    allowed = {
        'cli mode, Current BambuStudio Version 02.09.02.65': 'cli',
        'qhull precision warning:': 'Qhull',
        'can not find system preset file: ': 'missingSystemPreset',
        'no filament colors found in projects': 'missingColor',
        'building nozzle list from filament map and volume types': 'nozzleList',
        'tree support default to organic support': 'organicSupport',
        'error_code 65544, description: Wayland: Failed to connect to display': 'Wayland',
        'glfwInit return error, code 65544': 'glfwInit',
        'ZFiller: both point in subject : 1, 2, 4, 3': 'ZFiller',
        **{f'Invalid T command ({t}).': t for t in ('T1001', 'T65535', 'T65279')},
    }
    require(studio['status'] == 'sliced' and studio['version'] == '02.09.02.65', 'Studio status')
    counts, contexts = studio['diagnostics'], studio['errors_by_plate']
    require(contexts.keys() <= counts.keys(), 'missing Studio diagnostic counts')
    result = {}
    for message, count in counts.items():
        clip = re.fullmatch(r'ZFiller: encounter idx from clip: ([0-9]+)', message)
        category = 'ZFillerClip' if clip else allowed.get(message)
        require(category is not None, 'unclassified Studio diagnostic, inspect private receipt')
        require(type(count) is int and count > 0, 'invalid diagnostic count')
        entry = result.setdefault(category, dict(count=0, contextPlates=[]))
        entry['count'] += count
        plates = contexts.get(message, [])
        require(all(type(p) is int and p > 0 for p in plates), 'invalid diagnostic context')
        entry['contextPlates'] = sorted(set(entry['contextPlates']).union(plates))
        if clip:
            entry.setdefault('indices', {})[clip[1]] = dict(count=count, contextPlates=plates)
    return result


def assemble(work, r6):
    import project
    from compare import compare

    dest = work / 'downloads'
    dest.mkdir()
    cases = [f'{f}-{s}' for s in ('7u40', '10box', '3u60', '3u84', '7u60', '7u84')
             for f in ('metal', 'acrylic')]
    require(set(cases) == set(CASES), 'unexpected cases')
    display = json.loads((HERE / 'estimates.json').read_bytes())
    require(display.keys() == CASES.keys(), 'unexpected estimates')
    rows = {}
    page = [INTRO, '<nav aria-label="機種一覧">']
    page.extend(f'<a href="#{case}">{title(case)}</a>' for case in cases)
    page.append('</nav>')
    for case in cases:
        name = filename(case)
        src = model_path(case, work, r6)
        receipt = json.loads((work / 'reports' / (name + '.json')).read_bytes())
        plates = receipt['plates']
        require(receipt['sha256'] == sha(src), name)
        if case in R6:
            require(sha(src) == R6[case], name)
        meshes = compare(case, src, work / 'cad' / case, plates)
        ranges = {}
        for p in plates:
            key = p['group'] + ' ' + p['material']
            ranges.setdefault(key, [p['id'], p['id']])[1] = p['id']
        row = rows[case] = dict(file=name, bytes=src.stat().st_size, sha256=sha(src),
                                inputSha256=CASES[case], objects=len(meshes), ranges=ranges,
                                diagnostics=diagnostics(receipt['studio']), plates=plates)
        page.extend(cards(case, row, meshes, display[case]))
        shutil.copyfile(src, dest / name)
    warnings = [f"{title(case)} {row['diagnostics']['Qhull']['count']}件"
                for case, row in rows.items() if 'Qhull' in row['diagnostics']]
    disclosure = '薄い板の凸包計算で Qhull の精度警告が出ました（' + '、'.join(warnings) + '）。'
    page[0] = INTRO.replace('{qhull}', disclosure if warnings else '')
    html = dest / 'Plates.html'
    html.write_text('\n'.join(page + ['</main></html>\n']))
    package = dest / 'H2D-Right-01.zip'
    project.archive(package, {file.name: file.read_bytes() for file in dest.iterdir()})
    require(all(f.stat().st_size <= 25 * 1024**2 for f in dest.iterdir()), 'oversize asset')
    index = dict(revision='H2D-RIGHT-01', production_approved=False, physical_validation=False,
                 slicer_validation=True, base='1061bc766d718e1d83cfa55fd935942f57fcb2d3',
                 inputsSha256=sha(LOCK), zslice=PIN, studio='02.09.02.65',
                 assets={p.name: dict(bytes=p.stat().st_size, sha256=sha(p)) for p in (html, package)},
                 projects=rows)
    (work / 'outputs.json').write_text(json.dumps(index, indent=2, ensure_ascii=False) + '\n')
