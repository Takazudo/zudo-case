"""Regenerate both stepped front lower guards from the R03 source in isolation."""
import os
import sys
from unittest.mock import patch

import cadquery as cq

from tenbox import ROOT


def washer(diameter):
    if diameter not in (12, 15):
        raise ValueError(diameter)
    return cq.Workplane("YZ").circle(diameter/2).circle(2.75).extrude(1).val()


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
        wall = b.rr(lo, hi, -b.LIP-4, 23.5, 0, b.SKIN, 1.5)
        wall = wall.intersect(b.box(lo-1, hi+1, -b.LIP, 25, -1, b.SKIN+1))
        foot = b.floor_block(lo, hi, -b.LIP, 0, -b.PAD_TOP, b.SKIN+4)
        foot = foot.intersect(b.box(lo-1, hi+1, -b.LIP-1, 1, -29, b.SKIN))
        return b.fuse([wall, foot])

    result = {}
    for face, sign in (("left", -1), ("right", 1)):
        with patch.object(b, "_bottom_l", tab):
            guard = next(s for kind, end, s in base.tenbox_side_spans(face)
                         if kind == "bottom" and end == "front")
        axis = (sign*base.W/2, b.MOUNT_Y[1], b.MOUNT_Z)
        ring = washer(12).translate(axis if sign > 0 else (axis[0]-1, *axis[1:]))
        gap = guard.distance(ring)
        if gap < 1 or not guard.isValid() or len(guard.Solids()) != 1:
            raise ValueError((face, gap))
        result[f"body-bottom-{face}-front"] = guard
        print(face, "outer washer clearance (mm)", gap)
    return result
