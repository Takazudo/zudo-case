"""Split home-print roofs in assembly coordinates. All dimensions in mm."""

from itertools import product

import cadquery as cq
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

# Half width, half depth and module panel surface. 10BOX retains its native roof.
PROFILES = {
    "7u40-metal": (112.5, 164.8, 76.5),
    "7u60-metal": (163, 164.8, 76.5),
    "printed-5mm": (112.9, 165.2, 80),
    "3u60-metal": (163, 74.8, 91.4),
    "3u84-metal": (226.5, 74.8, 86.970),
    "7u84-metal": (226.5, 164.8, 87.005),
}


def split(profile, centers, along_x):
    def point(u, v):
        return (u, v) if along_x else (v, u)

    keys = unary_union(
        [
            Polygon(
                [
                    point(c - 4.75, -1),
                    point(c - 8, 12),
                    point(c + 8, 12),
                    point(c + 4.75, -1),
                ]
            )
            for c in centers
        ]
    )
    negative = box(-300, -300, *point(300, -0.15))
    positive = box(*point(-300, 0.15), 300, 300)
    return (
        profile.intersection(negative.union(keys)),
        profile.intersection(positive.difference(keys.buffer(0.22, quad_segs=2))),
    )


def outlines(x, y):
    sheet = box(-x, -y, x, y)
    if y < 100:
        a, b = split(sheet, [-0.42 * y, 0.42 * y], False)
        return {"pair-A": a, "pair-B": b}
    wide = x > 150
    fractions = (-0.7, -0.3, 0, 0.3, 0.7) if wide else (-0.53, 0.53)
    halves = split(sheet, [x * f for f in fractions], True)
    result = {}
    for i, half in enumerate(halves, 1):
        if wide:
            midpoint = (-1 if i == 1 else 1) * (y + 0.15) / 2
            centers = [midpoint + sign * 0.21 * (y - 0.15) for sign in (-1, 1)]
            a, b = split(half, centers, False)
            result[f"top-{i}-A"] = a
            result[f"top-{i}-B"] = b
        else:
            result[f"top-{i}"] = half
    return result


def roofs(model, depth):
    x, y, panel = PROFILES[model]
    if depth not in (30, 50):
        raise ValueError(depth)
    slots = []
    for sx, sy in product((-1, 1), repeat=2):
        slots.extend(
            [
                (sx * (x - 10.7), sy * (y + 5.3) / 2, 0),
                (sx * (x - 53.4), sy * (y - 10.7), 90),
            ]
        )
    parts = {}
    for name, outline in outlines(x, y).items():
        plate = (
            cq.Workplane("XY")
            .polyline(list(outline.exterior.coords)[:-1])
            .close()
            .extrude(5)
        )
        corners = [
            e
            for e in plate.edges("|Z").vals()
            if abs(e.Center().x) == x and abs(e.Center().y) == y
        ]
        shape = plate.val().fillet(0.6, corners)
        for u, v, angle in slots:
            if outline.contains(box(u - 1, v - 1, u + 1, v + 1)):
                hole = (
                    cq.Workplane("XY", origin=(u, v, -1))
                    .slot2D(10.5, 5.5, angle)
                    .extrude(7)
                )
                shape = shape.cut(hole.val())
        parts[f"{depth}-lid-{name}"] = shape.translate((0, 0, panel + depth))
    return parts
