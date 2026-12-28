"""Independent P8 STEP derivative. Lower side-slot travel requires confirmation."""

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


def side_panel(old, sign, slot_end):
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
        if slot_end == "flat":
            slot = slot.intersect(block(x - 4, u - 6, 0, 8, 12, 23))
        elif slot_end != "round":
            raise ValueError(slot_end)
        cuts.append(slot)
    return base.fuse(panel.cut(*cuts)).clean()


def build(slot_end):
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
            parts[side] = side_panel(load(side), sign, slot_end)
            pads = [
                block(sx * 98.2 - 13, sign * 150.5 - 13, -4.5, 26, 26, 4.5)
                for sx in (-1, 1)
            ]
            parts[floor] = load(floor).fuse(*pads).clean()
    return parts


def check_slots():
    """Measure the unresolved slot-end discrepancy without exporting a default."""
    flat = build("flat")
    rounded = build("round")
    for parts in (flat, rounded):
        for name, shape in parts.items():
            if not shape.isValid() or len(shape.Solids()) != 1:
                raise ValueError(name)
            if name.startswith("floor"):
                for key, wall in parts.items():
                    if (
                        key.startswith("wall")
                        and shape.intersect(wall).Volume() > 0.00001
                    ):
                        raise ValueError((name, key))
    for name in ("wall-left", "wall-right"):
        caps = flat[name].cut(rounded[name]).Solids()
        if len(caps) != 4:
            raise ValueError(name)
        for cap in caps:
            limits = cap.BoundingBox()
            if (
                abs(limits.zmin - 23) > 0.00001
                or abs(limits.zmax - 23.45) > 0.00001
                or abs(cap.Volume() - 4.60204534) > 0.00001
            ):
                raise ValueError((name, limits.zmin, limits.zmax, cap.Volume()))
        print(name, len(caps), "slot ends, 0.45 mm / 4.602045 mm³ each")


if __name__ == "__main__":
    check_slots()
