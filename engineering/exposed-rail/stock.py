"""Bring forward named CAD parts at their original scale, in millimetres."""

import argparse
import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq
import numpy as np
import shapely as sh

from audit import check
from build import save
from tenbox import ROOT

R6 = ROOT / "r6-body"
PACKAGES = {
    "7u60-metal": (
        "metal-r03/7u60-metal",
        "b3e59081376b7afd9ae31e727040fea9013365b09a20f58b22155df4b866ac86",
    ),
    "7u84-metal": (
        "metal-r03/7u84-metal",
        "99ffacaa62d89abd1e9edd27eff9fd2e67db31d8b324c67fc16a9f83cb05ab2e",
    ),
    "10box-metal": (
        "metal-r03/10box-metal",
        "b486de8284bfbde182befe3dd004c66afd4157ae86ecc5e1ef29549dc4e43b77",
    ),
    "3u84-metal": (
        "metal-3u84-r04/3u84-metal-r04",
        "f6372a90fc1e1c4fb28a9868ef7983eacaa4c61904eb829dd1e09145caa68323",
    ),
}


def stock_rail(hp):
    # The original STL has coincident shells. Reconstruct the constant sections
    # between the four source stations, including the two recessed end profiles.
    file = R6 / f"source-data/rail{hp}/nuts-v2-{hp}hp-single.stl"
    spec = json.loads(file.with_name("rail_dimensions.json").read_text())
    check(sha256(file.read_bytes()).hexdigest() == spec["source"]["sha256"], file)
    length = {40: 204, 60: 305}[hp]
    triangles = np.fromfile(
        file, offset=84, dtype=[("n", "<3f"), ("v", "<9f"), ("a", "<u2")]
    )["v"].reshape(-1, 3, 3)
    check(
        np.array_equal(np.unique(triangles[:, :, 2]), [0, 10, length - 10, length]),
        file,
    )
    cap = sh.union_all(
        [sh.Polygon(t[:, :2]) for t in triangles if (t[:, 2] == 0).all()]
    )
    lines = [
        sh.LineString(np.unique(t[:, :2], axis=0))
        for t in triangles
        if t[:, 2].min() < length / 2 < t[:, 2].max()
    ]
    (mid,) = sh.get_parts(sh.polygonize(sh.get_parts(sh.union_all(lines))))
    a, b = spec["rail_end_attachment"]["source_center_xy_mm"]

    def extrude(section, start, size):
        def wire(ring):
            return cq.Wire.makePolygon(
                [cq.Vector(start, v - b, a - u) for u, v in list(ring.coords)[:-1]],
                close=True,
            )

        return cq.Solid.extrudeLinear(
            wire(section.exterior),
            [wire(h) for h in section.interiors if sh.Polygon(h).area > 1e-12],
            cq.Vector(size, 0, 0),
        )

    return (
        extrude(cap, -length / 2, 10)
        .fuse(
            extrude(mid, 10 - length / 2, length - 20),
            extrude(cap, length / 2 - 10, 10),
        )
        .clean()
    )


def retained(model):
    name, digest = PACKAGES[model]
    path = ROOT.parent / "public/downloads/candidate" / (name + ".zip")
    check(sha256(path.read_bytes()).hexdigest() == digest, path)
    with TemporaryDirectory() as tmp, ZipFile(path) as package:
        (entry,) = [
            n for n in package.namelist() if n.count("/") == 1 and n.endswith(".step")
        ]
        file = Path(tmp) / "parts.step"
        file.write_bytes(package.read(entry))
        assembly = cq.Assembly.load(str(file))
    shift = -15 if model == "7u60-metal" else 0
    for key, obj in assembly.objects.items():
        if key.startswith(("fixer-", "padder-", "strip-", "profile-", "r8-rail-")):
            yield key, obj.obj.located(obj.loc).translate((0, 0, shift))


def original(hp):
    if hp == 40:
        # Only use R15's actual PCB outlines. Its rail clearance boxes are excluded.
        from revision.reference_check import _load_reference

        refs, _ = _load_reference()
        for item in refs:
            if item["role"] in ("fixer", "padder"):
                yield item["id"], item["shape"].translate((0, 0, -15))
        axes = [-151.34393, -28.84339, -16.84737, 105.65320, 117.68448, 151.34393]
        height = 59.50498
        prefix = ""
    else:
        for label, x in (("fixer", 154.1), ("padder", 152.5)):
            (file,) = (R6 / "engineering/3u60/pcbs").glob(f"*{label}*.step")
            board = cq.importers.importStep(str(file)).val()
            board = board.translate((x, -67.26593, 89.5 - board.BoundingBox().zmax))
            for sign in (-1, 1):
                suffix = "-row0" if label == "padder" else ""
                yield (
                    f"3u60-{label}-{sign}{suffix}",
                    board if sign == 1 else board.mirror("YZ"),
                )
        axes = [-61.267932, 61.267906]
        height = 74.4696825
        prefix = "3u60-"
    rail = stock_rail(hp)
    for j, y in enumerate(axes):
        shape = rail if j % 2 else rail.rotate((0, 0, 0), (0, 0, 1), 180)
        yield f"{prefix}rail-{j + 1}", shape.translate((0, y, height))


def run(directory, model):
    directory.mkdir(exist_ok=True)
    check(not (directory / model).exists(), model)
    source = (
        retained(model)
        if model in PACKAGES
        else original(40 if model == "7u40-metal" else 60)
    )
    records = []
    for name, shape in source:
        print(model, name, flush=True)
        records.append(save(directory, model, name, shape, False))
    check(
        len(records)
        == {
            "7u40-metal": 14,
            "7u60-metal": 14,
            "3u60-metal": 6,
            "3u84-metal": 8,
            "7u84-metal": 20,
            "10box-metal": 11,
        }[model],
        len(records),
    )
    (directory / model / "manifest.json").write_text(
        json.dumps(records, indent=2) + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("model", choices=[*PACKAGES, "7u40-metal", "3u60-metal"])
    args = parser.parse_args()
    run(args.directory, args.model)
