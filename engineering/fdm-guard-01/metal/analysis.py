"""Exterior orthographic masks and section data. All operations are in millimetres."""

import numpy as np
import shapely as sh
from audit import check

from shape import FACES, Face


def union(polys):
    return sh.union_all(polys, grid_size=0.00001)


def shadow(mesh, axis, sign, plane):
    # Include only triangles on the eye side of the sheet. Clip at the actual
    # plane, so the inside ear and far wall cannot inflate coverage.
    out = []
    for tri in mesh:
        v = (tri[:, :, axis] - plane) * sign
        if v.max() < -1e-6:
            continue
        projected = np.delete(tri, axis, axis=2)
        a, b, c = projected.transpose(1, 0, 2)
        area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (
            c[:, 0] - a[:, 0]
        )
        keep = (area * sign * (-1 if axis == 1 else 1) > 1e-10) & (v.max(1) >= -1e-6)
        solid = v.min(1) >= -1e-6
        if (keep & solid).any():
            out.append(union(sh.polygons(projected[keep & solid].round(5))))
        for p, h in zip(projected[keep & ~solid], v[keep & ~solid]):
            pts = []
            for i in range(3):
                if (h[i] >= 0) != (h[i - 1] >= 0):
                    pts.append(
                        p[i - 1] + (p[i] - p[i - 1]) * (h[i - 1] / (h[i - 1] - h[i]))
                    )
                if h[i] >= 0:
                    pts.append(p[i])
            if len(pts) > 2:
                out.append(sh.Polygon(np.round(pts, 5)))
    return union(out)


def panel(src, f):
    # Project the actual outer planar STEP face with its through wires.
    s = src.solid("panel-" + f.name)
    face = max(
        s.Faces(),
        key=lambda p: (
            p.Area()
            if p.geomType() == "PLANE"
            and abs(p.Center().toTuple()[f.axis] - f.wall * f.sign) < 1e-6
            else 0
        ),
    )
    check(
        abs(s.Volume() / 1.5 - face.Area()) < 1e-5
        and len(face.innerWires()) == len(f.holes),
        f.name,
    )

    def path(w):
        return [(p.toTuple()[f.u], p.z) for p in w.sample(0.0001)[0]]

    poly = sh.Polygon(path(face.outerWire()), [path(w) for w in face.innerWires()])
    check(
        poly.is_valid and abs(face.Area() - poly.area) < 0.1,
        (f.name, poly.area, face.Area()),
    )
    return poly, face.Area()


def metric(area, covered):
    return {
        "panelAreaMm2": round(area, 4),
        "coveredMm2": round(covered, 4),
        "visiblePct": round(100 * (1 - covered / area), 5),
    }


def limits(f):
    for u, v, angle, w, base, end, center in f.tabs():
        lo, hi = (end - 1, f.top) if base is None else (base + 5, end + 1)
        yield u, v, sh.box(u - w - 1, lo, u + w + 1, hi)


def masks(src, old, new, lids):
    results = [{}, {}]
    contours = {}
    tabs = []
    differences = {}
    for name in FACES:
        f = Face(src.id, name)
        plate, area = panel(src, f)
        before, after, shallow, deep = [
            shadow(g, f.axis, f.sign, f.sign * f.wall) for g in [old, new, *lids]
        ]
        contours[name] = [plate, before, after]
        for i, guard in enumerate((before, after)):
            for depth, lid in zip((30, 50), (shallow, deep)):
                item = results[i].setdefault(depth, [])
                item.append(
                    dict(
                        id=name,
                        **metric(area, plate.intersection(guard.union(lid)).area),
                        lidCoveredMm2=round(plate.intersection(lid).area, 5),
                    )
                )
        differences[name] = round(before.symmetric_difference(after).area, 4)
        for u, v, bounds in limits(f):
            diff = before.intersection(bounds).symmetric_difference(
                after.intersection(bounds)
            )
            tabs.append({"face": name, "axisMm": [u, v], "xorMm2": round(diff.area, 5)})
    for result in results:
        for depth, panels in result.items():
            result[depth] = dict(
                panels=panels,
                **metric(
                    sum(p["panelAreaMm2"] for p in panels),
                    sum(p["coveredMm2"] for p in panels),
                ),
            )
    return results, contours, tabs, differences


def coverage(src, new):
    f = Face(src.id, "front")
    x, y, h = f.t, f.wall, f.h
    top = shadow(new, 2, 1, h - 1)
    outer = sh.box(-x, -y, x, y)
    actual = union(
        [shadow([src.mesh["panel-" + name]], 2, 1, h - 1 - 0.001) for name in FACES]
    )
    # Float32 STL vs exact design faces, snapped only for nominal stock boundaries.
    target = union(
        [sh.box(-x + 2.5, a, x - 2.5, a + 1.5) for a in (-y, y - 1.5)]
        + [sh.box(a, -y, a + 1.5, y) for a in (-x, x - 1.5)]
    )
    check(target.symmetric_difference(actual).area < 0.05, "upper stock")
    exposed = target.difference(top).area
    records = []
    for z, a, b in [(36, -y, -0.2), (0, 0.2, y)] if f.ten else [(0, -y, y)]:
        # The 10BOX central aperture is not an outside edge.
        rim = outer.difference(outer.buffer(-1.5, join_style=2)).intersection(
            sh.box(-x, a, x, b)
        )
        under = shadow(new, 2, -1, z)
        gap = rim.difference(under).area
        records.append(
            {"z": z, "areaMm2": round(rim.area, 4), "exposedMm2": round(gap, 6)}
        )
    return {
        "topAreaMm2": round(target.area, 5),
        "topExposedMm2": round(exposed, 6),
        "bottom": records,
    }
