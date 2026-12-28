"""Native fitting templates and checked assembly transforms. Dimensions in mm."""

import argparse
import gzip
import json
from collections import Counter
from hashlib import sha256
from pathlib import Path

import cadquery as cq
import numpy as np

from audit import check
from build import save


def bracket(offset):
    wall = cq.Solid.makeBox(16, 2, 20, (-8, 0, 0))
    base = cq.Solid.makeBox(16, 20, 2, (-8, 0, 0))
    return (
        wall.fuse(base)
        .cut(
            cq.Solid.makeCylinder(2.75, 4, (0, -1, offset), (0, 1, 0)),
            cq.Solid.makeCylinder(2.75, 4, (0, offset, -1), (0, 0, 1)),
        )
        .clean()
    )


def ring(outer, inner, height):
    plane = cq.Workplane("XY", origin=(0, 0, -height / 2)).circle(outer / 2)
    if inner:
        plane = plane.circle(inner / 2)
    return plane.extrude(height).val()


def templates():
    return {
        "L-12.2": bracket(12.2),
        "L-10": bracket(10),
        "inner-15-5": ring(15, 5, 1),
        "inner-15-5.25": ring(15, 5.25, 1),
        "inner-10-5.5": ring(10, 5.5, 1),
        "shim-20x12": cq.Workplane("XY", origin=(0, 0, -0.5))
        .slot2D(20, 12, 90)
        .circle(2.75)
        .extrude(1)
        .val(),
        "spacer-8": ring(10, 5.5, 8),
        "foot-reference": ring(10, 0, 3),
    }


def bracket_pose(row, model, bounds, bolts):
    name, _, depth = row[:3]
    center = bounds.mean(axis=0)
    extent = bounds[1] - bounds[0]
    check(np.allclose(sorted(extent), [16, 20, 20], atol=0.001), name)
    axis = np.argmax(extent[:2])
    inward = -np.sign(center[axis]) * np.eye(3)[axis]
    vertical = np.array([0, 0, -1 if depth else 1])
    origin = center - 10 * (inward + vertical)
    rotation = np.stack([np.cross(inward, vertical), inward, vertical], axis=1)
    offset = 10 if depth or model == "tenbox-v2" else 12.2
    mates = []
    for direction, along in [(inward, vertical), (vertical, inward)]:
        bore = origin + offset * along + direction
        axis = np.argmax(abs(direction))
        hits = []
        for part, box in bolts[depth].items():
            if not box[0, axis] < bore[axis] < box[1, axis]:
                continue
            error = np.linalg.norm(np.delete(box.mean(axis=0) - bore, axis))
            if error < 0.01:
                hits.append((part, float(error)))
        check(len(hits) == 1, (name, axis, hits))
        mates.extend(hits)
    return f"L-{offset}", origin, rotation, mates


def pad_pose(row, points, bounds):
    name, kind, depth = row[:3]
    center = bounds.mean(axis=0)
    extent = bounds[1] - bounds[0]
    axis = np.argmin(extent)
    normal = np.eye(3)[axis]
    if extent.max() > 18:
        # A 12 mm wide capsule, with a straight 8 mm centre section.
        long_axis = np.eye(3)[np.argmax(extent)]
        rotation = np.stack([np.cross(long_axis, normal), long_axis, normal], axis=1)
        local = (points - center) @ rotation
        radii = np.linalg.norm(local[:, :2], axis=1)
        check(
            np.allclose(sorted(extent), [1, 12, 20], atol=0.025)
            and abs(radii.min() - 2.75) < 0.001,
            name,
        )
        check(
            (
                (
                    np.abs(
                        np.hypot(local[:, 0], np.maximum(abs(local[:, 1]) - 4, 0)) - 6
                    )
                    < 0.001
                )
                | (np.abs(radii - 2.75) < 0.001)
            ).all(),
            name,
        )
        return "shim-20x12", center, rotation, []
    if kind == "guide":
        key, radius, bore, height = "foot-reference", 5, 0, 3
    elif kind in ("spacers", "railSpacers"):
        key, radius, bore, height = "spacer-8", 5, 2.75, 8
    elif extent.max() < 11:
        key, radius, bore, height = "inner-10-5.5", 5, 2.75, 1
    elif depth:
        key, radius, bore, height = "inner-15-5.25", 7.5, 2.625, 1
    else:
        key, radius, bore, height = "inner-15-5", 7.5, 2.5, 1
    rotation = np.roll(np.eye(3), axis - 2, axis=0)
    local = ((points - center) @ rotation)[:, :2]
    # Odd polygon counts bias bounding-box centres. Fit only the outer circle.
    outside = local[np.linalg.norm(local, axis=1) > radius - 0.1]
    matrix = np.column_stack((2 * outside, np.ones(len(outside))))
    offset = np.linalg.lstsq(matrix, (outside**2).sum(axis=1), rcond=None)[0][:2]
    radii = np.linalg.norm(local - offset, axis=1)
    check(
        abs(extent[axis] - height) < 0.001
        and abs(radii.min() - (bore or radius)) < 0.002,
        name,
    )
    check((np.minimum(abs(radii - radius), abs(radii - bore)) < 0.002).all(), name)
    return key, center + rotation[:, :2] @ offset, rotation, []


def run(directory, reference):
    directory.mkdir(exist_ok=False)
    shapes = templates()
    parts = [save(directory, "fittings", key, s, False) for key, s in shapes.items()]
    records = []
    refs = json.loads(Path(__file__).with_name("references.json").read_text())
    for i, ref in enumerate(refs):
        model = ref["model"]
        raw = (reference / f"{i}.gz").read_bytes()
        check(sha256(raw).hexdigest() == ref["digest"], model)
        rows = json.loads(gzip.decompress(raw))
        bolts = {0: {}, 30: {}, 50: {}}
        used = set()
        for name, _, depth, _, vertices, _ in rows:
            if any(word in name for word in ("shaft", "bolt", "screw")):
                points = np.asarray(vertices).reshape(-1, 3)
                bolts[depth][name] = np.stack((points.min(axis=0), points.max(axis=0)))
        for row in rows:
            name, kind, depth = row[:3]
            if kind not in (
                "brackets",
                "guide",
                "spacers",
                "railSpacers",
                "washer",
                "washers",
            ):
                continue
            points = np.asarray(row[4]).reshape(-1, 3)
            bounds = np.stack((points.min(axis=0), points.max(axis=0)))
            if kind == "brackets":
                key, origin, rotation, mates = bracket_pose(row, model, bounds, bolts)
                for bolt, _ in mates:
                    check(bolt not in used, bolt)
                    used.add(bolt)
            else:
                key, origin, rotation, mates = pad_pose(row, points, bounds)
            check(abs(np.linalg.det(rotation) - 1) < 0.000001, name)
            transform = np.eye(4)
            transform[:3, :3] = rotation
            transform[:3, 3] = origin
            records.append(
                {
                    "model": model,
                    "part": name,
                    "lid_mm": int(depth),
                    "template": key,
                    "local_to_assembly_mm": transform.tolist(),
                    "shaft_axis_checks_mm": mates,
                }
            )
    counts = Counter(r["template"] for r in records)
    check(
        len(records) == 652
        and sum(len(r["shaft_axis_checks_mm"]) for r in records) == 384,
        counts,
    )
    result = {
        "units": "mm",
        "production_approved": False,
        "physical_validation": False,
        "templates": parts,
        "placements": records,
    }
    (directory / "manifest.json").write_text(json.dumps(result, indent=2) + "\n")
    print(counts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("reference", type=Path)
    args = parser.parse_args()
    run(args.directory, args.reference)
