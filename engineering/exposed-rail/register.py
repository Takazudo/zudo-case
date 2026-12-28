"""Resolve the eight independent candidate assemblies without selecting a release."""

import argparse
import csv
import gzip
import json
from collections import Counter
from hashlib import sha256
from itertools import permutations
from pathlib import Path

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist

from audit import check, measure, stl
from stock import R6

HERE = Path(__file__).resolve().parent
REFS = json.loads((HERE / "references.json").read_text())
FULL_SLOTS = {("printed-5mm", "wall-left"), ("printed-5mm", "wall-right")}
IDENTITY = np.eye(4)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def resolve_stock(index, name):
    owner = REFS[index]["model"]
    transform = IDENTITY.copy()
    if index == 7:
        owner = "10box-metal"
    if index == 2 and name.startswith("rail-"):
        owner = "7u40-metal"
        transform[2, 3] = 3.5
        for side, s in (("left", -1), ("right", 1)):
            if name == f"rail-fixer-{side}":
                name = f"fixer-{s}"
            elif name.startswith(f"rail-padder-{side}-"):
                name = f"padder-{s}-row{int(name[-1]) - 1}"
    return f"stock/{owner}/{name}.step", transform


def verify_overlapping_source(index, name, triangles):
    # Original end shells overlap the full-length section. Volume of the raw
    # triangle soup counts material twice. Verify registration on all source
    # triangles independently of the cleaned native solid's volume.
    hp = 60 if index == 4 else 40
    original = stl(
        (R6 / f"source-data/rail{hp}/nuts-v2-{hp}hp-single.stl").read_bytes()
    )
    original = original[:, :, [2, 1, 0]].copy()
    original[:, :, 2] *= -1
    if int(name[-1]) % 2:
        original[:, :, :2] *= -1
    original += measure(triangles)[0].mean(axis=0) - measure(original)[0].mean(axis=0)
    check(triangles.shape == original.shape, name)
    # Several coincident end triangles have equal centroids. Require a bijection.
    left, right = linear_sum_assignment(
        cdist(original.mean(axis=1), triangles.mean(axis=1))
    )
    errors = np.stack(
        [
            abs(original[left] - triangles[right][:, order, :]).max(axis=(1, 2))
            for order in permutations(range(3))
        ]
    )
    check(errors.min(axis=0).max() < 0.00002, (name, errors.min(axis=0).max()))


def role(name, kind, path):
    if kind == "polymer":
        return "樹脂外座金"
    if kind in (
        "lidRoof",
        "lidEdges",
        "splice",
        "sides",
        "ends",
        "floor",
        "feet",
    ) or path.startswith("stock/printed-5mm/"):
        return "自宅造形"
    if kind in ("span", "corner"):
        return "ガード"
    if kind == "panels":
        return "アルミ板"
    if kind == "brackets":
        return "L金具"
    if kind in ("washer", "washers"):
        return "内座金・シム"
    if "spacer" in name:
        return "スペーサー"
    if kind == "guide":
        return "脚参考形状"
    if path.startswith("stock/"):
        return (
            "基板"
            if any(s in name for s in ("fixer", "padder", "frame3u", "pad3u"))
            else "レール・ストリップ"
        )
    if "nut" in name:
        return "ナット"
    if name.startswith("shaft-"):
        return "ねじ軸（頭と一組）"
    if name.startswith("head-"):
        return "ねじ頭（軸と一組）"
    return "ねじ"


def run(root, reference, inventory, target):
    with inventory.open() as stream:
        inputs = list(csv.DictReader(stream))
    base = {(r["model"], r["id"]): r for r in inputs}
    check(len(inputs) == len(base) == 2779, "incomplete input")
    hw = json.loads((root / "mounts/manifest.json").read_text())
    hardware = {(r["model"], r["part"]): r for r in hw["placements"]}
    check(len(hardware) == 1266, "hardware")
    rows = []
    audit = []
    files = {}
    for index, ref in enumerate(REFS):
        model = ref["model"]
        path = reference / f"{index}.gz"
        check(digest(path) == ref["digest"], model)
        for row in json.loads(gzip.decompress(path.read_bytes())):
            name, kind, depth, _, points, faces = row
            key = (model, name)
            supplied = base.pop(key)
            check(
                sha256(json.dumps(row, separators=(",", ":")).encode()).hexdigest()
                == supplied["reference_sha256"],
                key,
            )
            path = supplied["step"]
            if path:
                matrix = np.asarray(json.loads(supplied["local_to_assembly_mm"]))
            elif key in hardware:
                item = hardware.pop(key)
                path = f"mounts/hardware/{item['template']}.step"
                matrix = np.asarray(item["local_to_assembly_mm"])
            else:
                path, matrix = resolve_stock(index, name)
            step = root / path
            check(step.resolve().is_relative_to(root.resolve()), step)
            if path not in files:
                mesh = step.with_suffix(".stl")
                files[path] = (digest(step), digest(mesh), stl(mesh.read_bytes()))
            step_hash, mesh_hash, triangles = files[path]
            # Store rigid assembly coordinates in micrometre fractions.
            matrix = matrix.round(7)
            rotation = matrix[:3, :3]
            check(
                np.allclose(rotation.T @ rotation, np.eye(3))
                and np.isclose(np.linalg.det(rotation), 1)
                and np.array_equal(matrix[3], IDENTITY[3]),
                key,
            )
            actual = triangles @ rotation.T + matrix[:3, 3]
            target_mesh = np.asarray(points, dtype=float).reshape(-1, 3)[
                np.asarray(faces).reshape(-1, 3)
            ]
            box, volume = measure(actual)
            expected, nominal = measure(target_mesh)
            delta = abs(volume - nominal)
            bounds = abs(box - expected).max()
            source_rail = (
                index in (0, 2, 4)
                and name.split("-")[-2:-1] == ["rail"]
                and name[-1].isdigit()
            )
            if key in FULL_SLOTS:
                check(
                    bounds < 0.001 and abs(nominal - volume - 4 * 4.60204534) < 1.5,
                    (key, delta),
                )
            elif source_rail:
                verify_overlapping_source(index, name, target_mesh)
                check(bounds < 0.00002 and abs(delta - 2195.915) < 0.1, key)
            else:
                check(
                    bounds < 0.025 and delta < max(1.5, nominal * 0.004),
                    (key, bounds, delta, nominal),
                )
            audit.append(
                (
                    model,
                    name,
                    bounds,
                    delta,
                    "overlapping source shells"
                    if source_rail
                    else "full-length slot"
                    if key in FULL_SLOTS
                    else "mesh",
                )
            )
            rows.append(
                (
                    model,
                    int(depth),
                    name,
                    role(name, kind, path),
                    kind,
                    path,
                    json.dumps(matrix[:3].tolist(), separators=(",", ":")),
                    step_hash,
                    mesh_hash,
                )
            )
        print(model, len(rows), flush=True)
    check(
        not base and not hardware and len(rows) == 2779 and len(files) == 341,
        (len(rows), len(files)),
    )
    target.mkdir(exist_ok=False)
    for filename, header, items in [
        (
            "placements.csv",
            (
                "model",
                "lid_mm",
                "part",
                "role",
                "group",
                "step",
                "transform_mm",
                "step_sha256",
                "stl_sha256",
            ),
            rows,
        ),
        (
            "comparison.csv",
            ("model", "part", "bounds_max_mm", "volume_delta_mm3", "scope"),
            audit,
        ),
    ]:
        with (target / filename).open("w", encoding="utf-8", newline="") as stream:
            writer = csv.writer(stream, lineterminator="\n")
            writer.writerow(header)
            writer.writerows(items)
    print(Counter(r[3] for r in rows))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("root", "reference", "inventory", "target"):
        parser.add_argument(name, type=Path)
    run(**vars(parser.parse_args()))
