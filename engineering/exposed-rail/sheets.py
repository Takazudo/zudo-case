"""Flat sheet datums, DXF readback and assembly transforms for the six metal bodies."""

import csv
import sys
from itertools import product

import cadquery as cq
import ezdxf

from tenbox import ROOT

sys.path.insert(0, str(ROOT / "r15-no-corner-brackets-01"))
from revision.export_io import dxf

# Half width, half depth, rim, lower front/back bracket station.
BASE_SHEETS = {
    "7u40-metal": (114.7, 167, 65, 59.5),
    "7u60-metal": (165.2, 167, 65, 59.5),
    "7u84-metal": (228.7, 167, 80, 80),
    "3u60-metal": (165.2, 77, 80, 56.1),
    "3u84-metal": (228.7, 77, 80, 80),
    "10box-metal": (165.2, 147, 80, 56),
}
# Only the sheet edge and the seating plane move. Fasteners use the original datum.
SHEETS = {
    m: (x, y, h if m == "10box-metal" else h + 1.5, j)
    for m, (x, y, h, j) in BASE_SHEETS.items()
}
SIGNS = (-1, 1)
THICKNESS = 1.5


def patterns(model):
    x, y, rim, j = SHEETS[model]
    stepped = model == "10box-metal"
    short = model.startswith("3u")
    high = (
        66.8205295 if stepped else 65.5 if short else BASE_SHEETS[model][2] - 11.8105735
    )
    side = [-82, -31, 31, 82] if stepped else [0] if short else [-95, 95]
    rail = (
        [-111.3282775, -20.1877435, 20.184265, 111.3247985]
        if stepped
        else [-45, 45]
        if short
        else [-134.5318715, -67.26594, -0.000008, 67.2659145, 134.496536]
    )
    for sign, face in zip(SIGNS, ("front", "back")):
        z = 36 if stepped and sign < 0 else 0
        holes = [(u, high, None) for u in ([-106, 0, 106] if stepped else [-j, j])]
        holes += [(u, z + 14.7, 90) for u in (-j, j)]
        yield face, (2.5 - x, z + 2.5, x - 2.5, rim - 1), holes
    holes = [(u, 14.7 + (36 if stepped and u < 0 else 0), 90) for u in side]
    if not stepped:
        holes += [(u, high, None) for u in side]
    if not short and not stepped:
        holes.append((0, 14.7, None))
    holes += [(u, 68.1894265 if short else high, None) for u in rail]
    for face in ("left", "right"):
        yield face, (-y, 2.5, y, rim - 1), holes
    holes = [(u, s * (y - 14.7), 90) for u, s in product((-j, j), SIGNS)]
    holes += [(s * (x - 14.7), v, 0) for s, v in product(SIGNS, side)]
    if stepped:
        yield "floor-front", (-x, -y, x, -0.2), [r for r in holes if r[1] < 0]
        yield "floor-back", (-x, 0.2, x, y), [r for r in holes if r[1] > 0]
    else:
        yield "floor", (-x, -y, x, y), holes


def place(model, face, flat):
    x, y, *_ = SHEETS[model]
    if face.startswith("floor"):
        return flat.translate((0, 0, 36 if face == "floor-front" else 0))
    upright = flat.rotate((0, 0, 0), (1, 0, 0), 90)
    if face in ("front", "back"):
        return upright.translate((0, THICKNESS - y if face == "front" else y, 0))
    return upright.rotate((0, 0, 0), (0, 0, 1), 90).translate(
        (-x if face == "left" else x - THICKNESS, 0, 0)
    )


def panels(model, folder):
    result = {}
    table = []
    for face, (a, b, c, d), holes in patterns(model):
        name = "panel-" + face
        width, height = c - a, d - b
        outline = [(0, 0), (width, 0), (width, height), (0, height)]
        stepped = model == "10box-metal" and face in ("left", "right")
        if stepped:
            outline[:1] = [(0, 36), (width / 2, 36), (width / 2, 0)]
        flat = cq.Workplane("XY").polyline(outline).close().extrude(THICKNESS).val()
        circles, slots = [], []
        for u, v, angle in holes:
            center = cq.Workplane("XY", origin=(u - a, v - b, -1))
            if angle is None:
                cutter = center.circle(2.75)
                circles.append((u - a, v - b, 5.5))
            else:
                cutter = center.slot2D(8.5, 5.5, angle)
                slots.append((u - a, v - b, 8.5, 5.5, angle))
            flat = flat.cut(cutter.extrude(4).val())
            table.append(
                (
                    name,
                    round(u - a, 7),
                    round(v - b, 7),
                    5.5,
                    5.5 if angle is None else 8.5,
                    angle,
                )
            )
        path = folder / (name + ".dxf")
        dxf(path, width, height, circles, slots)
        if stepped:
            doc = ezdxf.readfile(path)
            doc.modelspace().query("LWPOLYLINE")[0].set_points(outline, format="xy")
            previous = ezdxf.options.write_fixed_meta_data_for_testing
            try:
                ezdxf.options.write_fixed_meta_data_for_testing = True
                doc.saveas(path)
            finally:
                ezdxf.options.write_fixed_meta_data_for_testing = previous
        imported = (
            cq.importers.importDXF(str(path))
            .wires()
            .toPending()
            .extrude(THICKNESS)
            .val()
        )
        delta = flat.cut(imported).Volume() + imported.cut(flat).Volume()
        if not imported.isValid() or len(imported.Solids()) != 1 or delta > 0.001:
            raise ValueError((name, delta))
        result[name] = place(model, face, flat.translate((a, b, 0)))
    with (folder / "holes.csv").open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["panel", "u_mm", "v_mm", "width_mm", "length_mm", "angle_deg"])
        writer.writerows(table)
    return result
