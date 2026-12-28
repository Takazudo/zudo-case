"""Regenerate both stepped front lower guards from the R03 source in isolation."""

import os
import sys
from unittest.mock import patch

import cadquery as cq

from tenbox import ROOT


def washer(diameter):
    if diameter not in (12, 15):
        raise ValueError(diameter)
    return cq.Workplane("YZ").circle(diameter / 2).circle(2.75).extrude(1).val()


def front_guards():
    if os.environ.get("METAL") != "10box-metal":
        raise ValueError("Run with METAL=10box-metal in a fresh process")
    sys.path.insert(0, str(ROOT / "metal-r03"))
    import casework as base

    b = base.b
    original = b._bottom_l

    def tab(lo, hi):
        if (lo, hi) != (base.INNER - 12, base.INNER + 12):
            return original(lo, hi)
        # Keep the floor return and slot at the R03 datums. Only the wall
        # crown moves, including both R1.5 corners across the full 24 mm.
        wall = b.rr(lo, hi, -b.LIP - 4, 23.5, 0, b.SKIN, 1.5)
        wall = wall.intersect(b.box(lo - 1, hi + 1, -b.LIP, 25, -1, b.SKIN + 1))
        foot = b.floor_block(lo, hi, -b.LIP, 0, -b.PAD_TOP, b.SKIN + 4)
        foot = foot.intersect(b.box(lo - 1, hi + 1, -b.LIP - 1, 1, -29, b.SKIN))
        return b.fuse([wall, foot])

    result = {}
    for face, sign in (("left", -1), ("right", 1)):
        with patch.object(b, "_bottom_l", tab):
            guard = next(
                s
                for kind, end, s in base.tenbox_side_spans(face)
                if kind == "bottom" and end == "front"
            )
        axis = (sign * base.W / 2, b.MOUNT_Y[1], b.MOUNT_Z)
        ring = washer(12).translate(axis if sign > 0 else (axis[0] - 1, *axis[1:]))
        gap = guard.distance(ring)
        if gap < 1 or not guard.isValid() or len(guard.Solids()) != 1:
            raise ValueError((face, gap))
        result[f"body-bottom-{face}-front"] = guard
        print(face, "outer washer clearance (mm)", gap)
    return result


def tenbox_guards():
    result = front_guards()
    import casework as base

    b = base.b
    for part in base.guards():
        name = part["id"]
        if name in result or name.startswith("body-top"):
            continue
        shape = part["shape"]
        if part["cat"] == "corner":
            base_z = 36 if part["sy"] < 0 else 0
            shape = shape.intersect(b.box(-200, 200, -200, 200, base_z - 3, 79))
            # The 264 mm stand ends before the rim, so restore the full return.
            x = part["sx"] * 88.25
            y = 139.5 if part["sy"] > 0 else -150.1
            shape = shape.fuse(
                b.box(x - 17, x + 17, y, y + 10.6, base_z - 3, base_z)
            ).clean()
            # Keep the plain vertical corner and locator, removing the R03 upper arms.
            shape = shape.cut(b.box(-160.2, 160.2, -200, 200, base_z + 25, 80))
            shape = shape.cut(b.box(-200, 200, -142, 142, base_z + 25, 80))
        result[name] = shape.clean()
    for sign in (-1, 1):
        for idx, (lo, hi, axis) in enumerate(
            [(-168.3, -53, -106), (-53, 53, 0), (53, 168.3, 106)]
        ):
            cap = b.box(lo, hi, 144.4, 150.1, 79, 80)
            skirt = b.box(max(lo, -159), min(hi, 159), 147, 150.1, 75, 79)
            ear = b.box(axis - 11, axis + 11, 147, 150, 56.5, 75)
            inner = b.box(axis - 10, axis + 10, 144.5, 145.5, 56.5, 79)
            hole = cq.Solid.makeCylinder(2.75, 10, (axis, 143, b.MOUNT_Z), (0, 1, 0))
            shape = b.fuse([cap, skirt, ear, inner]).cut(hole).clean()
            result[f"endcap-{sign}-{idx}"] = shape if sign > 0 else shape.mirror("XZ")
        for idx, (lo, hi, axes) in enumerate(
            [(-144.4, -5, b.MOUNT_Y[:1]), (-5, 144.4, b.MOUNT_Y[2:])]
        ):
            cap = b.box(162.6, 168.3, lo, hi, 79, 80)
            skirt = b.box(165.2, 168.3, max(lo, -141), min(hi, 141), 75, 79)
            shape = cap.fuse(skirt)
            for axis in axes:
                ear = b.box(165.2, 168.2, axis - 10, axis + 10, 56.5, 75)
                hole = cq.Solid.makeCylinder(
                    2.75, 10, (162, axis, b.MOUNT_Z), (1, 0, 0)
                )
                shape = shape.fuse(ear).cut(hole).clean()
            result[f"sidecap-{sign}-{idx}"] = shape if sign > 0 else shape.mirror("YZ")
    return result


def small_washer_check(model, parts):
    from sheets import SHEETS, patterns

    half = SHEETS[model][0]
    holes = next(rows for name, _, rows in patterns(model) if name == "right")
    sites = []
    for u, z, angle in holes:
        if angle is not None:
            continue
        if model == "10box-metal":
            if not -21 < u < -20:
                continue
        elif model.startswith("3u"):
            if abs(u) != 45:
                continue
        elif abs(u) < 1 or abs(u) == 95:
            continue
        for sign in (-1, 1):
            # A full cylinder encloses the continuous circular washer perimeter.
            center = (sign * half, u, z)
            cylinder = cq.Solid.makeCylinder(6, 1, center, (sign, 0, 0))
            gap, part = min((cylinder.distance(s), n) for n, s in parts.items())
            if gap < 1:
                raise ValueError((model, center, gap, part))
            sites.append(
                {"model": model, "origin": center, "gap_mm": gap, "nearest": part}
            )
    expected = 2 if model == "10box-metal" else 4 if model.startswith("3u") else 8
    if len(sites) != expected:
        raise ValueError((model, len(sites)))
    return sites
