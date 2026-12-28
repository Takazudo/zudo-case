"""10BOX shared lid and printed enclosure in assembly coordinates (mm, +Z up)."""

from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq

ROOT = Path(__file__).resolve().parents[1]
PARENT = ROOT / "tenbox-v2/current/package/10box-v2-feedback-r03.zip"
PARENT_SHA256 = "d9354d1df46e04a51df95cf0a33eb3de224213196bf7cf2a30a1dd90595c3499"
SEAT = 80.0
PANEL = 90.131
SIDES = ("front", "back", "left", "right")


def parent_shapes():
    if sha256(PARENT.read_bytes()).hexdigest() != PARENT_SHA256:
        raise ValueError("10BOX-v2 source digest mismatch")
    with TemporaryDirectory() as directory, ZipFile(PARENT) as package:
        path = Path(directory) / "part.step"
        parts = {}
        for name in package.namelist():
            if name.startswith("step/") and name.endswith(".step"):
                path.write_bytes(package.read(name))
                parts[Path(name).stem] = cq.importers.importStep(str(path)).val()
        return parts


def block(x, y, z, width, depth, height):
    return cq.Solid.makeBox(width, depth, height, (x, y, z))


def extend_body(wall):
    top = max(wall.Faces(), key=lambda f: f.Center().z)
    if abs(top.normalAt().z - 1) > 1e-7 or top.innerWires():
        raise ValueError("Expected a flat uninterrupted seat")
    extension = cq.Solid.extrudeLinear(
        top.outerWire(), [], (0, 0, SEAT - top.Center().z)
    )
    return wall.fuse(extension).clean()


def lid_wall(wall, side, offset):
    # Keep the bracket windows and bolt slots tied to the inside roof face.
    moved = wall.translate((0, 0, offset))
    start = SEAT + 5 if side in ("front", "back") else SEAT
    upper = moved.intersect(block(-200, -200, start, 400, 400, 100))
    if side in ("left", "right"):
        return upper
    # The imported end shelf projects 0.00796 mm into the adjacent side.
    # Finish both ends flush and stop at the underside of the top sheet.
    sign = 1 if side == "back" else -1
    roof_z = 138 + offset
    cap = block(-163.7, -150, start, 327.4, 300, roof_z + 5 - start)
    relief = block(-170, 141 if sign == 1 else -145, roof_z, 340, 4, 6)
    end = block(-163.7, -145, roof_z - 5.00438, 1, 3, 5.00438)
    if sign == 1:
        end = end.rotate((0, 0, 0), (0, 0, 1), 180)
    upper = upper.intersect(cap).cut(relief).fuse(end).clean()
    lip = block(-163.7, 140.25, SEAT, 327.4, 9.75, 5)
    guide = block(-162.2, 140.25, SEAT - 4.25, 324.4, 3.8, 4.25)
    base = lip.fuse(guide)
    if side == "front":
        base = base.mirror("XZ")
    return upper.fuse(base).clean()


def build():
    original = parent_shapes()
    result = {}
    for side in SIDES:
        name = f"body-{side}"
        result[name] = extend_body(original[name])
    for side in ("front", "back"):
        name = f"body-bottom-{side}"
        result[name] = original[name]
    for depth in (30, 50):
        offset = PANEL + depth - 138.0
        result[f"{depth}-lid-top-single"] = original["lid-top-single"].translate(
            (0, 0, offset)
        )
        for side in SIDES:
            result[f"{depth}-lid-{side}"] = lid_wall(
                original[f"lid-{side}"], side, offset
            )
    for name, shape in result.items():
        if not shape.isValid() or len(shape.Solids()) != 1:
            raise ValueError(name)
    return result


def stand():
    half = 132
    center = 88.25418
    width = 30
    profile = [
        (-half, 23.436369),
        (-half, 36),
        (-0.15, 36),
        (-0.15, 0),
        (half, 0),
        (half, -39.914474),
    ]
    leg = (
        cq.Workplane("YZ", origin=(center - width / 2, 0, 0))
        .polyline(profile)
        .close()
        .extrude(width)
        .val()
    )
    for y, z in [(-30.132, 20.912), (100.213, -15.106)]:
        leg = leg.cut(block(center - 16, y, z, 32, 33, 5.2))
    link = block(-133.24518, 0, 0, 266.49036, 60, 5)
    for sign in (-1, 1):
        link = link.cut(block(sign * center - 15.15, -1, -1, 30.3, 31.01764, 7))
    return {
        "stand-right": leg,
        "stand-left": leg.mirror("YZ"),
        "stand-connector-front": link.translate((0, -60, 21.012)),
        "stand-connector-back": link.translate((0, 70.345, -15.006)),
    }
