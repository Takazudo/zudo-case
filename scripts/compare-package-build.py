"""Compare a fresh build of a selected home-print package with the package's own bytes.

    python3 scripts/compare-package-build.py --package <selected.zip> --out <fresh build dir>

Every STL and STEP stored in the package (``stl/`` and ``step/``) must exist in the
fresh output with identical bytes. The package itself is never modified. This is a
software reproducibility check only, not slicing, printing or physical validation.
"""
from __future__ import annotations

import argparse
import hashlib
import sys
import zipfile
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    archive = zipfile.ZipFile(args.package)
    members = sorted(n for n in archive.namelist() if n.split("/")[0] in {"stl", "step"} and not n.endswith("/"))
    if not members:
        print(f"no stl/ or step/ members in {args.package}", file=sys.stderr)
        return 1
    failures = []
    for name in members:
        fresh = args.out / name
        expected = hashlib.sha256(archive.read(name)).hexdigest()
        if not fresh.is_file():
            failures.append(f"missing {name}")
        elif hashlib.sha256(fresh.read_bytes()).hexdigest() != expected:
            failures.append(f"differs {name}")
    if failures:
        print("\n".join(failures), file=sys.stderr)
        return 1
    print(f"OK: {len(members)} package STL/STEP members reproduced byte for byte from {args.package.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
