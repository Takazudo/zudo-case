"""Printed walls with an integral seating lip, locating fingers and roof ledges."""

import cadquery as cq

from roofs import PROFILES
from sheets import SHEETS
from tenbox import block


def runs(half, gaps):
    start = -half
    for center, radius in sorted(gaps):
        if start < center - radius:
            yield start, center - radius
        start = max(start, center + radius)
    if start < half:
        yield start, half


def fingers(model, side):
    if not side:
        if model == "printed-5mm":
            return []
        centers = [80] if "84" in model else [59.5]
        if model == "3u60-metal":
            centers = [56.1, 80]
        return [(sign * x, 10) for sign in (-1, 1) for x in centers]
    if model.startswith("3u"):
        return [(0, 10)] + [
            (sign * y, r)
            for sign in (-1, 1)
            for y, r in [(24, 9), (45, 8)]
            + ([(61.3, 9)] if model == "3u60-metal" else [])
        ]
    gaps = [(y, 8) for y in (-134.532, -67.266, 0, 67.266, 134.497)]
    if model != "printed-5mm":
        gaps.extend([(-95, 9), (95, 9)])
    return gaps


def walls(model, depth):
    x, y, panel = PROFILES[model]
    roof = panel + depth
    seat = 67.5 if model == "printed-5mm" else SHEETS[model][2]
    parts = {}
    for side in (False, True):
        half = y + 5.3 if side else x + 0.3
        outer = x + 5.3 if side else y + 5.3
        inner = outer - 5
        bracket = half / 2 if side else x - 53.4
        reach = 4 if model == "3u60-metal" else 4.5 if side else 5.3
        inset = {"printed-5mm": 0.3, "3u60-metal": 1.5}.get(model, 1.05)
        span = half - (10.6 if side else 6)
        wall = cq.Workplane(
            obj=block(-half, -outer, seat, 2 * half, 5, roof + 5 - seat)
        )
        shape = wall.edges("|Y").fillet(0.6).val()
        for u in (-bracket, bracket):
            bore = cq.Workplane("XZ", origin=(u, -inner + 1, roof - 10)).slot2D(
                10.5, 5.5, 90
            )
            shape = shape.cut(bore.extrude(7).val())
        pieces = [block(-span, -inner, seat, 2 * span, reach, 5)]
        for lo, hi in runs(span, fingers(model, side)):
            pieces.append(
                block(lo, -inner + inset, seat - 7.5, hi - lo, reach - inset, 7.5)
            )
        for lo, hi in runs(half - 8, [(-bracket, 11), (bracket, 11)]):
            pieces.append(block(lo, -inner, roof - 5, hi - lo, 3, 5))
        shape = shape.fuse(*pieces).clean()
        split = half > 200
        if split:
            plate = block(-24, -inner, roof - 25, 48, 3, 18)
            for u in (-12, 12):
                bore = cq.Solid.makeCylinder(
                    2.75, 10, (u, -outer - 1, roof - 16), (0, 1, 0)
                )
                plate = plate.cut(bore)
                shape = shape.cut(bore)
        for index, face in enumerate(("left", "right") if side else ("front", "back")):

            def place(s, index=index, side=side):
                if index:
                    s = s.mirror("XZ")
                return s.mirror((1, -1, 0)) if side else s

            name = f"{depth}-lid-edge-{face}"
            if split:
                parts[f"{depth}-splice-{face}-plate"] = place(plate)
                for suffix, start in (("A", -300.15), ("B", 0.15)):
                    parts[f"{name}-{suffix}"] = place(
                        shape.intersect(block(start, -250, 0, 300, 500, 200))
                    )
            else:
                parts[name] = place(shape)
    return parts
