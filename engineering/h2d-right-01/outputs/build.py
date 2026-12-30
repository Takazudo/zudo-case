"""Reproduce the eight layouts, check four frozen projects and slice all twelve."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PIN = 'cbb88ee5f229106c7f9205a3b0352a54c5c459e8'
R6 = {
    'metal-7u40': 'f1cea2fe66e057318a3755bc8da48aa1ebca83b013c70d225d07b36d79fab9a8',
    'metal-10box': 'b1ef2473618e00ff472e724aab460d22976bdfdfdb71dc1579f9e5a266327276',
    'acrylic-7u40': '606c624fbcac9bddd0259204d6da3f709d5018a99233cc661e6c585ad2f6dd64',
    'acrylic-10box': '31db55f133d27cb3ebe8ced9abe5843ca2368389760f58eee0798fe906b5468c',
}
LAYOUTS = json.loads((HERE / 'placements.json').read_bytes())
LOCK = ROOT / 'project/h2d-right-01/inputs.json'
CASES = json.loads(LOCK.read_bytes())['outputs']


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tool(repo):
    scripts = repo / 'skills/zslice/scripts'
    for name in ('geometry', 'project', 'studio', 'zslice'):
        path = scripts / (name + '.py')
        original = subprocess.check_output(['git', '-C', repo, 'show', PIN + ':' + str(path.relative_to(repo))])
        require(path.read_bytes() == original, 'zslice source mismatch')
    sys.path.insert(0, str(scripts))
    return [sys.executable, scripts / 'zslice.py']


def filename(case):
    family, size = case.split('-')
    model = size.upper() + ('' if size == '10box' else 'HP')
    kind = 'Metal' if family == 'metal' else 'Acryl'
    return f"{model}-{kind}-H2D-Right-{'R6' if case in R6 else '01'}.3mf"


def model_path(case, work, r6):
    folder = r6 if case in R6 else work / ('packed' if case in LAYOUTS else 'out')
    return folder / filename(case)


def prepare(cad):
    angles = json.loads((HERE / 'angles.json').read_bytes())
    items = []
    for case, digest in CASES.items():
        src = cad / case / 'parts.json'
        require(sha(src) == digest, case)
        for part in json.loads(src.read_bytes())['parts']:
            require(sha(src.parent / part['stl']) == part['sha256'], part['id'])
            if case in R6:
                continue
            key = case + '-' + part['id']
            # 60HP side guards and all 84HP metal guards need local supports.
            support = (case.startswith('metal-') and part['material'] == 'guard'
                       and (case.endswith('84') or part['id'] in ('body-left', 'body-right')))
            if key in ('acrylic-7u60-lid30-left-1', 'acrylic-7u60-lid30-right-1'):
                support = True
            items.append(dict(id=key, case=Path(filename(case)).stem, path=case + '/' + part['stl'],
                              qty=part['qty'], group=part['group'], material=part['material'],
                              support=support, orientation=angles.pop(key, 'auto'),
                              protected_holes=[], split_hints=[]))
    require(not angles and sum(p['qty'] for p in items) == 212, 'unexpected inventory')
    manifest = cad / 'parts.json'
    manifest.write_text(json.dumps(dict(units='mm', items=items), indent=2))
    return manifest


def main():
    parser = argparse.ArgumentParser()
    for key in ['tool', 'studio', 'work', 'r6']:
        parser.add_argument('--' + key, type=Path, required=True)
    args = parser.parse_args()
    cli = tool(args.tool.resolve())
    work = args.work.resolve()
    work.mkdir()
    cad, out, reports = work / 'cad', work / 'out', work / 'reports'
    subprocess.run([sys.executable, HERE.parent / 'inputs/export.py', '--out', cad], check=True)
    manifest = prepare(cad)
    subprocess.run(cli + ['build', '--manifest', manifest, '--out', out],
                   stdout=subprocess.DEVNULL, check=True)
    subprocess.run(cli + ['verify-set', '--manifest', manifest, '--index', out / 'index.json'], check=True)
    reports.mkdir()
    from inset import inset
    from repack import repack
    (work / 'packed').mkdir()
    for case, spec in LAYOUTS.items():
        require(case in CASES and case not in R6, 'unexpected repacking case')
        name = filename(case)
        initial = out / name
        if case == 'acrylic-7u60':
            inset(manifest, initial, work / name)
            initial = work / name
        repack(initial, spec, work / 'packed' / name)
    for case in CASES:
        name = filename(case)
        model = model_path(case, work, args.r6)
        if case in R6:
            require(sha(model) == R6[case], name)
        print('Slicing', name, flush=True)
        with (reports / (name + '.json')).open('xb') as dest:
            subprocess.run(cli + ['verify', '--project', model, '--studio', args.studio.resolve()],
                           stdout=dest, check=True)
    from publish import assemble
    assemble(work, args.r6.resolve())


if __name__ == '__main__':
    main()
