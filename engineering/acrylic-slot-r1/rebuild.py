"""Recreate in a new scratch directory. Never replace the inventoried originals."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
INDEX = json.loads((ROOT/'project/acrylic-case/through-slot-r1.json').read_text())
DIST = ROOT/'public/downloads/studies/acrylic-slot-r1'
VIEW = ROOT/'public/previews/acrylic-case'


def checked(path, digest):
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest, path
    return path


def prepare(out):
    for key, rec in INDEX['models'].items():
        source = rec['input']
        archive = checked(ROOT/'public'/source['path'].lstrip('/'), source['sha256'])
        with zipfile.ZipFile(archive) as z:
            z.extractall(out/key)
        for name, digest in rec['files'].items():
            checked((VIEW if name.endswith('.bin') else DIST)/name, digest)
        case = rec['case']
        with zipfile.ZipFile(DIST/(case+'-cad.zip')) as z:
            assert not z.testzip()
            z.extractall(out/'master')
        root = out/'master'/case
        subprocess.run(['sha256sum','--quiet','--strict','-c','SHA256SUMS'],cwd=root,check=True)
        for f in ('design.py','plates.py'):
            assert (root/'source'/f).read_bytes() == (HERE/'cad'/f).read_bytes()


if __name__ == '__main__':
    dest = Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True)
    prepare(dest)
    for args in [('cad/design.py','generated'),('pack.py',),('package_review.py',),
                 ('checkfinal.py',),('checkfinal.py',str(DIST)),('verify.py',)]:
        subprocess.run([sys.executable,'-B',HERE/args[0],*args[1:]],cwd=dest,check=True)
