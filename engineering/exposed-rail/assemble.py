"""Build model-specific STEP assemblies, parts lists and native ModelStage inputs."""

import argparse
import csv
import gzip
import json
import re
from collections import Counter
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import cadquery as cq
import numpy as np
from OCP.gp import gp_Trsf

from audit import check, stl

HERE = Path(__file__).resolve().parent
RECORDS = json.loads((HERE / "references.json").read_text())
LIMIT = 25 * 1024**2


def read_rows(inventory):
    with inventory.open() as stream:
        rows = list(csv.DictReader(stream))
    keys = {(r["model"], r["part"]) for r in rows}
    check(len(keys) == len(rows) == 2779, "placement count")
    check(
        all(("printed-5mm", n) in keys for n in ("wall-left", "wall-right")),
        "missing full-length slot panels",
    )
    for i, record in enumerate(RECORDS):
        group = [r for r in rows if r["model"] == record["model"]]
        check(len(group) == [379, 383, 308, 389, 293, 327, 421, 279][i], record)
    return rows


def sha(path):
    return sha256(path.read_bytes()).hexdigest()


def matrix(row):
    a = np.asarray(json.loads(row["transform_mm"]))
    check(
        a.shape == (3, 4)
        and np.isfinite(a).all()
        and np.allclose(a[:, :3].T @ a[:, :3], np.eye(3))
        and np.isclose(np.linalg.det(a[:, :3]), 1),
        row["part"],
    )
    return a


def assets(root, rows):
    paths = {}
    for row in rows:
        for suffix in ("step", "stl"):
            path = (root / row["step"]).with_suffix("." + suffix)
            check(path.resolve().is_relative_to(root.resolve()), path)
            if path not in paths:
                paths[path] = sha(path)
            check(paths[path] == row[suffix + "_sha256"], path)
    return paths


def zip_member(archive, name, data):
    info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def normalized_step(group, path, count, volume):
    group.export(str(path))
    # OCCT gives intermediate groups random names unless explicitly named.
    data = path.read_text()
    data = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", "1980-01-01T00:00:00", data)
    data = re.sub(
        r"Open CASCADE STEP translator ([0-9.]+) [0-9]+",
        r"Open CASCADE STEP translator \1 0",
        data,
    )
    path.write_text(data)
    rebuilt = cq.importers.importStep(str(path)).solids().vals()
    check(len(rebuilt) == count and all(s.isValid() for s in rebuilt), path)
    check(abs(sum(s.Volume() for s in rebuilt) - volume) < 0.01, path)


def export_step(root, model, rows, path):
    parts = {}
    volumes = {}
    for depth in ("0", "30", "50"):
        selected = [r for r in rows if r["lid_mm"] == depth]
        if not selected:
            continue
        group = cq.Assembly(name=f"{model}-{depth}")
        total = 0
        for row in selected:
            fn = root / row["step"]
            if fn not in parts:
                shape = cq.importers.importStep(str(fn)).val()
                check(shape.isValid() and len(shape.Solids()) == 1, fn)
                parts[fn] = shape
                volumes[fn] = shape.Volume()
            location = gp_Trsf()
            location.SetValues(*matrix(row).ravel())
            group.add(parts[fn], loc=cq.Location(location), name=row["part"])
            total += volumes[fn]
        target = path / ("body.step" if depth == "0" else f"lid-{depth}.step")
        normalized_step(group, target, len(selected), total)
        print(model, depth, len(selected), target.stat().st_size, flush=True)


def mesh_input(root, rows, path):
    parts = []
    meshes = {}
    for row in rows:
        file = (root / row["step"]).with_suffix(".stl")
        if file not in meshes:
            triangles = stl(file.read_bytes())
            vertices, idx = np.unique(
                triangles.reshape(-1, 3), axis=0, return_inverse=True
            )
            indices = idx.reshape(-1, 3)
            keep = np.all(np.diff(np.sort(indices, axis=1), axis=1) > 0, axis=1)
            meshes[file] = (vertices, indices[keep].ravel().tolist())
        vertices, indices = meshes[file]
        pose = matrix(row)
        points = (vertices @ pose[:, :3].T + pose[:, 3]).round(6).ravel().tolist()
        parts.append(
            [
                row["part"],
                row["group"],
                int(row["lid_mm"]),
                row["role"],
                points,
                indices,
            ]
        )
    data = json.dumps(parts, separators=(",", ":"), allow_nan=False).encode()
    path.write_bytes(gzip.compress(data, mtime=0))


def export_model(root, inventory, out, model, mesh_only=False):
    rows = [r for r in read_rows(inventory) if r["model"] == model]
    assets(root, rows)
    path = out / model
    path.mkdir(parents=True, exist_ok=False)
    mesh_input(root, rows, path / "native.gz")
    if mesh_only:
        return
    export_step(root, model, rows, path)
    with (path / "BOM.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    counts = Counter(r["lid_mm"] for r in rows)
    manifest = {
        "model": model,
        "units": "mm",
        "up": "+Z",
        "body_available": "0" in counts,
        "placements": dict(counts),
        "lid_options_mm": [30, 50],
        "production_approved": False,
        "physical_validation": False,
        "slicer_validation": False,
        "release_approved": False,
        "price_jpy": None,
        "inventory_sha256": sha(inventory),
        "files": {p.name: sha(p) for p in sorted(path.iterdir())},
    }
    (path / "review.json").write_text(json.dumps(manifest, indent=2) + "\n")
    with ZipFile(path / "review.zip", "x") as archive:
        for file in sorted(path.iterdir()):
            if file.suffix in (".step", ".json", ".csv"):
                zip_member(archive, file.name, file.read_bytes())
    check((path / "review.zip").stat().st_size < LIMIT, model)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("root", "inventory", "out"):
        parser.add_argument(name, type=Path)
    parser.add_argument("model", choices=[r["model"] for r in RECORDS])
    parser.add_argument("--mesh-only", action="store_true")
    export_model(**vars(parser.parse_args()))
