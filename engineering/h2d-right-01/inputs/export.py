"""Read locked stock only. No historical generators or public output."""
import argparse
import base64
import csv
import hashlib
import io
import json
import subprocess
import tempfile
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LOCK = ROOT / "project/h2d-right-01/inputs.json"
FDM = "project/fdm-guard-01"
TABLE = "engineering/exposed-rail/placements.csv"


def require(ok, label):
    if not ok:
        raise ValueError(label)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def rows(data):
    return list(csv.DictReader(io.StringIO(data.decode())))


def stock(model, record, placements, pin):
    download = record["download"]
    path = ROOT / ("public" + download["path"])
    require(digest(path.read_bytes()) == download["sha256"] == pin["sha256"], model)
    with ZipFile(path) as archive:
        bom = rows(archive.read("BOM.csv"))
        require(bom == [r for r in placements if r["model"] == model], "placements")
        counts = rows(archive.read("quantities.csv"))
        keys = ("role", "lid_mm", "step")
        actual = Counter(tuple(r[k] for k in keys) for r in bom)
        require(len(counts) == len(actual) and actual == {
            tuple(r[k] for k in keys): int(r["quantity"]) for r in counts
        }, "BOM quantities")
        holes = rows(archive.read(model + "/holes.csv"))
        sheets = []
        for r in bom:
            if r["lid_mm"] != "0" or r["role"] != "アルミ板":
                continue
            name = r["step"][:-5] + ".stl"
            raw = archive.read(name)
            require(digest(raw) == r["stl_sha256"], name)
            sheets.append(dict(
                id=r["part"], member=name, sha256=r["stl_sha256"],
                transform=json.loads(r["transform_mm"]),
                holes=[h for h in holes if h["panel"] == r["part"]],
                data=base64.b64encode(raw).decode(),
            ))
        require(sum(len(p["holes"]) for p in sheets) == len(holes), "orphan hole")
        return sheets


def sources(lock):
    for path, expected in lock["sources"].items():
        require(digest((ROOT / path).read_bytes()) == expected, f"source changed: {path}")
    selected = json.loads((ROOT / "project/current-selection.json").read_bytes())["selections"]
    registry = json.loads((ROOT / "project/exposed-rail.json").read_bytes())["models"]
    metal = json.loads((ROOT / FDM / "metal/inputs.json").read_bytes())
    table = (ROOT / TABLE).read_bytes()
    require(digest(table) == metal["placements"], TABLE)
    placements = rows(table)
    result = {}
    for model, pin in metal["models"].items():
        record = registry[model]
        current = [s["revision"] for s in selected if s["project"] == "metal-case"
                   and s["registry"]["key"] == "models." + model and not s["production_approved"]]
        revision = "EXPOSED-RAIL-01" if model == "10box-metal" else "EXPOSED-RAIL-02"
        require(current == [revision] and record["revision"] == pin["revision"] == revision,
                f"stale selection: {model}")
        result[model] = stock(model, record, placements, pin)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    out = parser.parse_args().out.resolve()
    require(not out.exists() and not out.is_relative_to(ROOT / "public"),
            "use a new directory outside public/")
    lock = json.loads(LOCK.read_bytes())
    inputs = sources(lock)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp) / "out"
        subprocess.run(["node", HERE / "generate.mjs", stage], cwd=ROOT,
                       input=json.dumps(inputs).encode(), check=True)
        manifests = {p.parent.name: digest(p.read_bytes()) for p in stage.glob("*/parts.json")}
        require(manifests == lock["outputs"], "parts.json hash or case set changed")
        stage.rename(out)


if __name__ == "__main__":
    main()
