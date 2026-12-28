"""Rebuild all native masters from retained project inputs and dimensional data."""

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

from assemble import HERE, RECORDS, assets, read_rows
from build import run, save
from fittings import templates
from hardware import template


def rebuild(root, p8_python):
    rows = read_rows(HERE / "placements.csv")
    run(root)
    for folder in ("aux", "mounts"):
        (root / folder).mkdir()
    for name, shape in templates().items():
        save(root / "aux", "fittings", name, shape, False)
    names = {
        Path(row["step"]).stem for row in rows if row["step"].startswith("mounts/")
    }
    for name in sorted(names):
        kind, length, diameter = re.fullmatch(
            r"(\w+)-([\d.]+)(?:-head([\d.]+))?", name
        ).groups()
        shape = template(kind, float(length), float(diameter or 0))
        save(root / "mounts", "hardware", name, shape, False)
    for record in RECORDS:
        if record["model"].endswith("-metal"):
            subprocess.run(
                [sys.executable, HERE / "stock.py", root / "stock", record["model"]],
                check=True,
            )
    subprocess.run([p8_python, HERE / "printed.py", root / "stock"], check=True)
    print(len(assets(root, rows)), "verified STEP/STL files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("p8_python", type=Path)
    os.environ["METAL"] = "10box-metal"
    rebuild(**vars(parser.parse_args()))
