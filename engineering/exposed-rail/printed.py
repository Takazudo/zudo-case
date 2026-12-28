"""P8 derivative with full vertical screw adjustment in both side panels."""

from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq

from tenbox import ROOT, block

SOURCE = ROOT / "printed-5mm/current/package/7u40-5mm-no-corner-brackets-r01.zip"
DIGEST = "e43aa545cd194a2c110491f0112923c5e7760820e8ec677b9acdb2523bb5989d"


def end_panel(old, sign):
    y = 168 * sign
    base = old.intersect(block(-125, y - 4, -1, 250, 8, 9))
    panel = cq.Workplane(obj=block(-113.2, y - 2.5, 8, 226.4, 5, 59.5))
    panel = panel.edges("|Y and >Z").fillet(0.6).val()
    panel = panel.intersect(block(-113.05, y - 3, 7, 226.1, 6, 63))
    panel = panel.fuse(block(-117.9, y - 2.5, 36.25, 235.8, 5, 12))
    cuts = [block(11 * i + 4, y - 3, 31, 3, 6, 17) for i in range(-8, 8)]
    return base.fuse(panel.cut(*cuts)).clean()


def side_panel(old, sign):
    x = 115.7 * sign
    base = old.intersect(block(x - 4, -180, -5, 8, 360, 13))
    contour = [
        (-170.5, 8),
        (170.5, 8),
        (170.5, 10),
        (174.5, 14),
        (174.5, 51.5),
        (170.5, 55.5),
        (170.5, 67.5),
        (-170.5, 67.5),
        (-170.5, 55.5),
        (-174.5, 51.5),
        (-174.5, 14),
        (-170.5, 10),
    ]
    panel = (
        cq.Workplane("YZ", origin=(x - 2.5, 0, 0))
        .polyline(contour)
        .close()
        .extrude(5)
        .edges("|X and >Z")
        .fillet(0.6)
        .val()
    )
    cuts = [block(x - 3, 11 * i - 1.5, 31, 6, 3, 17) for i in range(-13, 14)]
    for u in (-168, 168):
        cuts.append(block(x - 3, u - 2.7, 36.05, 6, 5.4, 12.4))
    for u in (-134.5318715, -67.26594, -0.000008, 67.2659145, 134.496536):
        cuts.append(cq.Solid.makeCylinder(2.75, 6, (x - 3, u, 56.68943), (1, 0, 0)))
    for u in (-126.5, -25, 25, 126.5):
        slot = (
            cq.Workplane("YZ", origin=(x - 3, u, 18.2))
            .slot2D(10.5, 5.5, 90)
            .extrude(6)
            .val()
        )
        cuts.append(slot)
    return base.fuse(panel.cut(*cuts)).clean()


def build():
    if sha256(SOURCE.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("P8 digest mismatch")
    parts = {}
    with TemporaryDirectory() as tmp, ZipFile(SOURCE) as package:

        def load(name):
            path = Path(tmp) / (name + ".step")
            path.write_bytes(package.read("step/" + path.name))
            return cq.importers.importStep(str(path)).val()

        for sign, end, side, floor in [
            (-1, "wall-front", "wall-left", "floor-1"),
            (1, "wall-back", "wall-right", "floor-2"),
        ]:
            parts[end] = end_panel(load(end), sign)
            parts[side] = side_panel(load(side), sign)
            pads = [
                block(sx * 98.2 - 13, sign * 150.5 - 13, -4.5, 26, 26, 4.5)
                for sx in (-1, 1)
            ]
            # The side brackets use the 12.2 mm bore station. Keep full travel
            # in the horizontal floor slots, shifting X inward by 3.2 mm.
            plate = load(floor)
            for sx in (-1, 1):
                for y in (sign * 25, sign * 126.5):
                    plug = block(sx * 103.2 - 5.5, y - 3, 0, 11, 6, 5)
                    slot = (
                        cq.Workplane("XY", origin=(sx * 100, y, -1))
                        .slot2D(10.5, 5.5)
                        .extrude(7)
                        .val()
                    )
                    before = plate.Volume()
                    plate = plate.fuse(plug).cut(slot).clean()
                    if abs(plate.Volume() - before) > 0.00001:
                        raise ValueError((floor, sx, y))
            parts[floor] = plate.fuse(*pads).clean()
    return parts


def check_slots(parts):
    for name, shape in parts.items():
        if not shape.isValid() or len(shape.Solids()) != 1:
            raise ValueError(name)
        if name.startswith("floor"):
            for key, wall in parts.items():
                if key.startswith("wall") and shape.intersect(wall).Volume() > 0.00001:
                    raise ValueError((name, key))
    for side, sign in (("wall-left", -1), ("wall-right", 1)):
        x = 115.7 * sign
        for u in (-126.5, -25, 25, 126.5):
            # Measure the actual void in a transverse panel coupon.
            void = block(x - 2.5, u - 4, 12, 5, 8, 12).cut(parts[side])
            b = void.BoundingBox()
            values = (b.xlen, b.ylen, b.zmin, b.zmax, b.zlen, (b.ymin + b.ymax) / 2)
            if len(void.Solids()) != 1 or any(
                abs(a - b) > 0.00001
                for a, b in zip(values, (5, 5.5, 12.95, 23.45, 10.5, u))
            ):
                raise ValueError((side, u, values))
            for z in (15.7, 18.2, 20.7):
                screw = cq.Solid.makeCylinder(2.5, 6, (x - 3, u, z), (1, 0, 0))
                if abs(screw.distance(parts[side]) - 0.25) > 0.00001:
                    raise ValueError((side, u, z))
            print(side, u, values, flush=True)


def export(directory):
    import json

    from build import save

    directory.mkdir(exist_ok=True)
    model = "printed-5mm"
    if (directory / model).exists():
        raise FileExistsError(directory / model)
    parts = build()
    check_slots(parts)
    records = [save(directory, model, n, s, False) for n, s in parts.items()]
    (directory / model / "manifest.json").write_text(
        json.dumps(records, indent=2) + "\n"
    )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    export(parser.parse_args().directory)
