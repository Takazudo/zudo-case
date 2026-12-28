"""Build a review-only set of native solids; never writes to public or release."""

import argparse
import hashlib
import json
import re
from itertools import combinations
from pathlib import Path

import cadquery as cq
import numpy as np

import tenbox
from guards import small_washer_check, tenbox_guards, washer
from sheets import SHEETS, panels


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def printable(shape):
    vertices, _ = shape.tessellate(0.005, 0.05)
    points = np.array([v.toTuple() for v in vertices])
    axes = np.argsort(-np.ptp(points, axis=0))
    rotation = np.eye(3)[axes]
    if np.linalg.det(rotation) < 0:
        rotation[1] *= -1
    if rotation[2, 2] > 0 or (
        not rotation[2, 2] and rotation[2] @ points.mean(axis=0) > 0
    ):
        rotation[1:] *= -1
    angle = 40 if np.ptp(points, axis=0).max() > 317.00001 else 0
    c, s = np.cos(np.deg2rad(angle)), np.sin(np.deg2rad(angle))
    rotation = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) @ rotation
    projected = points @ rotation.T
    extent = np.ptp(projected, axis=0)
    margin = [317, 290] - extent[:2]
    check(min(margin) >= -0.00001, margin)
    shift = np.r_[margin / 2, 0] - projected.min(axis=0)
    return {
        "angle": angle,
        "rotation": rotation.tolist(),
        "translation": shift.tolist(),
        "footprint_mm": extent[:2].tolist(),
        "total_margin_mm": margin.tolist(),
    }


def save(directory, model, name, shape, lid):
    check(shape.isValid() and len(shape.Solids()) == 1, name)
    folder = directory / model
    folder.mkdir(exist_ok=True)
    path = folder / (name + ".step")
    cq.exporters.export(shape, str(path))
    path.write_text(
        re.sub(
            r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", "1980-01-01T00:00:00", path.read_text()
        )
    )
    path.write_text(
        re.sub(
            r"Open CASCADE STEP translator ([0-9.]+) [0-9]+",
            r"Open CASCADE STEP translator \1 0",
            path.read_text(),
        )
    )
    rebuilt = cq.importers.importStep(str(path)).val()
    check(
        rebuilt.isValid()
        and len(rebuilt.Solids()) == 1
        and abs(shape.Volume() - rebuilt.Volume()) < 0.001,
        name,
    )
    mesh = path.with_suffix(".stl")
    shape.exportStl(
        str(mesh),
        tolerance=0.005,
        angularTolerance=0.05,
        relative=False,
        parallel=False,
    )
    return {
        "model": model,
        "part": name,
        "volume_mm3": shape.Volume(),
        "files": {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (path, mesh)
        },
        "placement": printable(shape) if lid else None,
    }


def run(out):
    from roofs import PROFILES, roofs
    from walls import walls

    out.mkdir(parents=True, exist_ok=False)
    rows = []
    common = tenbox.build()
    for side, expected in (("front", 5.092133), ("back", 0)):
        overlap = (
            common["body-" + side].intersect(common["body-bottom-" + side]).Volume()
        )
        check(abs(overlap - expected) < 0.00001, (side, overlap))
    for name, shape in common.items():
        if name.startswith("body"):
            rows.append(save(out, "tenbox-v2", name, shape, False))
    stand = tenbox.stand()
    for a, b in combinations(stand.values(), 2):
        check(a.intersect(b).Volume() < 0.0001, "stand connector fit")
    for name, shape in stand.items():
        rows.append(save(out, "10box-common", name, shape, False))
    for model in SHEETS:
        for name, shape in panels(model, out / model).items():
            row = save(out, model, name, shape, False)
            for file in (name + ".dxf", "holes.csv"):
                row["files"][file] = hashlib.sha256(
                    (out / model / file).read_bytes()
                ).hexdigest()
            rows.append(row)
    sites = []
    stepped_guards = tenbox_guards()
    from body import long_guards, short_guards

    for model in SHEETS:
        if model == "10box-metal":
            guards = stepped_guards
        elif model.startswith("7u"):
            guards = long_guards(model)
        else:
            guards = short_guards(model)
        for name, shape in guards.items():
            rows.append(save(out, model, name, shape, False))
        sites.extend(small_washer_check(model, guards))
        print(model, len(guards), "guards", len(sites), "sites checked", flush=True)
    check(len(sites) == 34, len(sites))
    for diameter in (12, 15):
        rows.append(save(out, "resin", f"washer-{diameter}", washer(diameter), False))
    for model in [*PROFILES, "10box-common"]:
        for depth in (30, 50):
            if model == "10box-common":
                parts = {n: s for n, s in common.items() if n.startswith(str(depth))}
                panel = tenbox.PANEL
            else:
                parts = {**roofs(model, depth), **walls(model, depth)}
                panel = PROFILES[model][2]
            for a, b in combinations(parts.values(), 2):
                check(a.intersect(b).Volume() < 0.0001, (model, depth))
            for name, shape in parts.items():
                if "-top-" in name or "-pair-" in name:
                    check(abs(shape.BoundingBox().zmin - panel - depth) < 0.00001, name)
                rows.append(save(out, model, name, shape, True))
            print(model, depth, len(parts), flush=True)
    check(len(rows) == 233, len(rows))
    manifest = {
        "units": "mm",
        "up": "+Z",
        "production_approved": False,
        "physical_validation": False,
        "slicer_validation": False,
        "scope": "partial CAD review",
        "parts": rows,
        "small_washers": sites,
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    run(parser.parse_args().out)
