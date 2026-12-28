"""Nominal, unthreaded hardware. Fit axes to the locked registration only."""

import argparse
import gzip
import json
from hashlib import sha256
from pathlib import Path

import cadquery as cq
import numpy as np

from audit import check, measure, stl
from build import save


def cylinder(radius, length, z=0):
    return cq.Solid.makeCylinder(radius, length, (0, 0, z))


def template(kind, size, diameter):
    if kind == "nut":
        return (
            cq.Workplane("XY")
            .polygon(6, 16 / np.sqrt(3))
            .circle(2.5)
            .extrude(size)
            .val()
        )
    if kind == "shaft":
        return cylinder(2.5, size)
    if kind == "spacer":
        return cylinder(5, 8).cut(cylinder(2.75, 10, -1))
    if kind == "head":
        # R15 illustrative cross recess, on the outward (+Z) face.
        return (
            cylinder(4.75, 1.4)
            .cut(
                cq.Solid.makeBox(4.6, 1.1, 1, (-2.3, -0.55, 0.7)),
                cq.Solid.makeBox(1.1, 4.6, 1, (-0.55, -2.3, 0.7)),
            )
            .clean()
        )
    if kind == "end84":
        shaft = cylinder(2.2, 16.8).fuse(cylinder(2.5, 3.2, 16.8))
    else:
        shaft = cylinder(2.5, size)
    return shaft.fuse(cylinder(diameter / 2, 1.4, size)).clean()


def registration(name, vertices):
    lo, hi = vertices.min(axis=0), vertices.max(axis=0)
    spans = hi - lo
    center = (lo + hi) / 2
    short, long_axis = int(spans.argmin()), int(spans.argmax())
    diameter = 0
    if "nut" in name:
        kind, axis = "nut", short
        first = long_axis
        size = round(float(spans[axis]), 1)
        check(size in (2.7, 4, 5), name)
    elif name.startswith("head-"):
        kind, axis, size = "head", short, 1.4
    elif name.startswith("shaft-"):
        kind, axis, size = "shaft", long_axis, round(float(spans.max()))
        check(size in (8, 12, 13, 14), name)
    elif "spacer" in name:
        kind, axis, size = "spacer", 0, 8
    elif "bolt" in name or name.startswith("end-"):
        axis = 0 if name.startswith("end-") else long_axis
        diameter = round(float(np.delete(spans, axis).max()) * 2) / 2
        size = round(float(spans[axis]) - 1.4, 1)
        kind = "end84" if diameter == 9.5 else "bolt"
        check(
            (diameter, size)
            in {
                (9, 3.2),
                (9, 20),
                (9, 22),
                (9, 25),
                (9, 40),
                (9.5, 20),
                (12, 12),
                (12, 14),
                (12, 16),
                (12, 18),
                (12, 22),
                (12, 25),
            },
            name,
        )
    else:
        return None
    sign = 1
    if kind != "nut":
        first = (axis + 1) % 3
        ortho = np.delete(vertices - center, axis, axis=1)
        radius = np.linalg.norm(ortho, axis=1)
        rim = ortho[radius > radius.max() - 0.06]
        matrix = np.column_stack((2 * rim, np.ones(len(rim))))
        offset = np.linalg.lstsq(matrix, (rim**2).sum(axis=1), rcond=None)[0][:2]
        center[np.arange(3) != axis] += offset
        if kind == "head":
            recess = vertices[radius < 3, axis]
            sign = 1 if recess.mean() > center[axis] else -1
        elif kind in ("bolt", "end84"):
            sign = 1 if vertices[radius > 4, axis].mean() > center[axis] else -1
    normal = sign * np.eye(3)[axis]
    x = np.eye(3)[first]
    transform = np.eye(4)
    transform[:3, :3] = np.stack((x, np.cross(normal, x), normal), axis=1)
    transform[:3, 3] = center - normal * spans[axis] / 2
    return (kind, size, diameter), transform


def run(directory, reference, inventory):
    import csv

    directory.mkdir(exist_ok=False)
    with inventory.open() as stream:
        remaining = {
            (r["model"], r["id"]) for r in csv.DictReader(stream) if not r["step"]
        }
    refs = json.loads(Path(__file__).with_name("references.json").read_text())
    records = []
    templates = {}
    meshes = {}
    for i, ref in enumerate(refs):
        model = ref["model"]
        data = (reference / f"{i}.gz").read_bytes()
        check(sha256(data).hexdigest() == ref["digest"], model)
        for name, _, depth, _, points, indices in json.loads(gzip.decompress(data)):
            if (model, name) not in remaining:
                continue
            vertices = np.asarray(points, dtype=float).reshape(-1, 3)
            pose = registration(name, vertices)
            if pose is None:
                continue
            parameters, matrix = pose
            kind, size, diameter = parameters
            key = f"{kind}-{size:g}" + (f"-head{diameter:g}" if diameter else "")
            if key not in templates:
                templates[key] = save(
                    directory, "hardware", key, template(*parameters), False
                )
                meshes[key] = stl(
                    (directory / "hardware" / (key + ".stl")).read_bytes()
                )
            actual, volume = measure(meshes[key] @ matrix[:3, :3].T + matrix[:3, 3])
            target, nominal = measure(vertices[np.asarray(indices).reshape(-1, 3)])
            dev = abs(actual - target).max()
            delta = abs(volume - nominal)
            check(
                dev < 0.025 and delta < max(0.3, nominal * 0.004),
                (model, name, key, dev, delta, nominal),
            )
            records.append(
                {
                    "model": model,
                    "part": name,
                    "lid_mm": int(depth),
                    "template": key,
                    "local_to_assembly_mm": matrix.tolist(),
                }
            )
    check(len(templates) == 21 and len(records) == 1266, "hardware count")
    print(len(templates), len(records), flush=True)
    result = {
        "units": "mm",
        "production_approved": False,
        "physical_validation": False,
        "templates": list(templates.values()),
        "placements": records,
    }
    (directory / "manifest.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("reference", type=Path)
    parser.add_argument("inventory", type=Path)
    args = parser.parse_args()
    run(args.directory, args.reference, args.inventory)
