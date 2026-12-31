"""Full-scale R1 board copies. All numbers in mm, +X right, +Y back, +Z up."""

import json
import math
from collections import Counter
from hashlib import sha256

import cadquery as cq
import numpy as np
import shapely as sh
from shapely import LineString, Point, Polygon, box


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def save(path, value, indent=None):
    path.write_text(
        json.dumps(value, indent=indent, allow_nan=False, ensure_ascii=False)
        + ("\n" if indent else "")
    )


def hole_shape(h):
    kind, u, v, w, t = h
    if kind in ("vent", "socket"):
        return box(u - w / 2, v - t / 2, u + w / 2, v + t / 2)
    r = min(w, t) / 2
    line = (
        Point(u, v)
        if kind == "m5"
        else LineString([(u - w / 2 + r, v - t / 2 + r), (u + w / 2 - r, v + t / 2 - r)])
    )
    return line.buffer(r, quad_segs=256)


def profile(p, keep):
    outline = Polygon(p["outline"]).intersection(keep)
    holes = [hole_shape(h) for h in p["holes"] if keep.contains(Point(*h[1:3]))]
    assert all(outline.contains(h) for h in holes)
    return outline.difference(sh.union_all(holes))


def mesh(solid):
    # Weld coincident vertices on adjacent OCC faces without changing feature dimensions.
    points, triangles = solid.tessellate(0.0002, 0.05)
    ids, lookup = {}, []
    for point in points:
        key = tuple(round(x, 8) for x in point.toTuple())
        lookup.append(ids.setdefault(key, len(ids)))
    return {"vertices": list(ids), "triangles": [[lookup[i] for i in face] for face in triangles]}


def readback(data, expected, geometry):
    vertices, faces = data["vertices"], data["triangles"]
    geometry.validate(vertices, faces)
    v, f = np.array(vertices), np.array(faces)
    assert set(v[:, 2]) == {0, 5}
    a, b, c = v[f].transpose(1, 0, 2)
    normals = np.cross(b - a, c - a)
    volume = np.sum(a * normals) / 6
    # A simple extrusion has two disjoint horizontal triangulations, joined only
    # by two triangles on each boundary segment. This also excludes folded walls.
    caps, walls = [], Counter()
    for z in (0, 5):
        mask = np.all(v[f, 2] == z, axis=1)
        assert np.all(normals[mask, 2] * (z - 2.5) > 0)
        triangles = sh.polygons(v[f[mask], :2])
        assert sh.coverage_is_valid(triangles)
        cap = sh.coverage_union_all(triangles)
        assert cap.geom_type == "Polygon" and cap.is_valid
        assert abs(sum(sh.area(triangles)) - cap.area) < 1e-6
        caps.append(cap)
    cap = caps[0]
    assert cap.equals(caps[1]) and abs(volume - cap.area * 5) < 1e-5
    for tri in v[f[normals[:, 2] == 0], :2]:
        edge = tuple(sorted(set(map(tuple, tri))))
        assert len(edge) == 2
        walls[edge] += 1
    boundary = Counter()
    for ring in [cap.exterior, *cap.interiors]:
        for a, b in zip(ring.coords, list(ring.coords)[1:]):
            boundary[tuple(sorted((a, b)))] += 2
    assert walls == boundary and len(cap.interiors) == len(expected.interiors)
    assert len(v) - len(f) // 2 == 2 - 2 * len(cap.interiors)
    # Compare both contours of every through opening, including centre and spans.
    drift = sh.hausdorff_distance(cap.exterior, expected.exterior)
    for ring in expected.interiors:
        match = min(cap.interiors, key=lambda r: r.distance(ring))
        drift = max(
            drift,
            sh.hausdorff_distance(match, ring),
            max(abs(np.subtract(match.bounds, ring.bounds))),
        )
    assert drift < 0.001, drift
    return cap, {
        "mesh_mm3": round(float(volume), 8),
        "max_error_mm": round(float(drift), 9),
        "bounds": [v.min(0).tolist(), v.max(0).tolist()],
        "triangles": len(f),
    }


def trial(data, geometry):
    part = geometry.Part("intact", False, data["vertices"], data["triangles"], "auto")
    if geometry.place(part, []):
        return {"fits": True, "angle": part.angle, "xy": part.xy}
    # Over a 0.01 degree grid the closest sample is at most 0.005 degrees
    # away. A point moves <= R*delta, so either caliper can change by <= 2R*delta.
    h = np.array(geometry.hull(part.vertices))
    h -= h.mean(0)
    t = np.deg2rad(np.arange(18000) * 0.01)
    x, y = np.cos(t), np.sin(t)
    w = np.ptp(h @ np.array([x, -y]), axis=0)
    d = np.ptp(h @ np.array([y, x]), axis=0)
    bound = 2 * np.linalg.norm(h, axis=1).max() * math.radians(0.005)
    excess = np.maximum(w - 321, d - 316).min()
    assert excess > bound + 1e-5, "packing failure alone cannot justify a seam"
    return {
        "fits": False,
        "sampled_excess_mm": round(float(excess), 6),
        "motion_bound_mm": round(float(bound), 6),
    }


def transforms(p):
    # Mesh u,v stay in the assembly's planar coordinates. No reflections.
    c = p["center"]
    return [
        ("-X", [[0, 0, 1, c - 2.5], [1, 0, 0, 0], [0, 1, 0, 0]]),
        ("+Y", [[1, 0, 0, 0], [0, 0, -1, c + 2.5], [0, 1, 0, 0]]),
        ("-Z", [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, c - 2.5]]),
    ][p["axis"]]


def divide(solid, p, axis, cut):
    assert p["axis"] == 2 and (p["key"].startswith("floor") or p["key"] == "roof")
    margins = [abs(h[axis + 1] - cut) - h[axis + 3] / 2 for h in p["holes"]]
    assert min(margins) > 15, "aperture in seam keep-out"
    tabs = [
        min(abs(lo[axis] - cut), abs(hi[axis] - cut))
        for lo, hi in (t["box"] for t in p["tabs"])
        if not lo[axis] <= cut <= hi[axis]
    ]
    assert len(tabs) == len(p["tabs"]) and min(tabs) > 0
    masks = (
        [box(-500, -500, cut, 500), box(cut, -500, 500, 500)]
        if axis == 0
        else [box(-500, -500, 500, cut), box(-500, cut, 500, 500)]
    )
    pieces = []
    for side, mask in zip(("minus", "plus"), masks):
        x, y, u, v = mask.bounds
        half = solid.intersect(cq.Solid.makeBox(u - x, v - y, 15, (x, y, -5)))
        assert half.isValid() and len(half.Solids()) == 1
        pieces.append(("-" + side, half.Solids()[0], mask))
    a, b = [s for _, s, _ in pieces]
    union = a.fuse(b).clean()
    assert union.isValid() and len(union.Solids()) == 1
    residuals = [
        a.intersect(b).Volume(),
        solid.cut(union).Volume(),
        union.cut(solid).Volume(),
        a.Volume() + b.Volume() - solid.Volume(),
    ]
    assert max(map(abs, residuals)) < 1e-5
    seam = {
        "axis": "XY"[axis],
        "at_mm": cut,
        "hole_clearance_mm": round(min(margins), 6),
        "tab_clearance_mm": round(min(tabs), 6),
        "cad_residuals_mm3": residuals,
    }
    return pieces, seam


def export(model, panels, folder, design, geometry):
    ten = model == "10box-v2"
    prefix = "10BOX" if ten else "7U40HP"
    case = prefix + "-v2-Acrylic-H2D-Right"
    full = box(-500, -500, 500, 500)
    records, items = [], []
    for p in panels:
        uid = prefix + "-" + p["id"]
        group = p["id"].split("-")[0]
        expected = profile(p, full)
        solid = design.make(dict(p, axis=2, center=2.5))
        intact = mesh(solid)
        original, _ = readback(intact, expected, geometry)
        fit = trial(intact, geometry)
        assert fit["fits"] == (p["axis"] != 2)
        pieces, seam = [("", solid, full)], None
        if not fit["fits"]:
            pieces, seam = divide(solid, p, 0 if ten else 1, 48 if ten else 0)
        holes = [hole_shape(h) for h in p["holes"]]
        margins = [h.distance(expected.exterior) for h in holes]
        assert not margins or min(margins) > 0
        rec = {
            "parent": uid,
            "case": case,
            "group": group,
            "trial": fit,
            "seam": seam,
            "holes": p["holes"],
            "tabs": p["tabs"],
            "perimeter_ligament_mm": round(min(margins), 6) if margins else None,
            "volume_mm3": round(solid.Volume(), 8),
            "pieces": [],
        }
        recovered, owned = [], []
        for suffix, part, mask in pieces:
            key = uid + suffix
            path = folder / (key + ".json")
            save(path, mesh(part) if suffix else intact)
            cap, stats = readback(json.loads(path.read_bytes()), profile(p, mask), geometry)
            recovered.append(cap)
            indices = [i for i, h in enumerate(holes) if mask.contains(h)]
            owned.extend(indices)
            face, inverse = transforms(p)
            assert round(np.linalg.det(np.array(inverse)[:, :3])) == 1
            rec["pieces"].append(
                dict(
                    id=key,
                    hole_indices=indices,
                    down=face,
                    to_assembly=inverse,
                    cad_mm3=round(part.Volume(), 8),
                    sha256=digest(path),
                    bytes=path.stat().st_size,
                    **stats,
                )
            )
            hints = (
                [] if not seam else [f"Plain butt {seam['axis']} {seam['at_mm']} mm {suffix[1:]}"]
            )
            angle = 90 if ten and p["key"] == "roof" else "auto"
            items.append(
                {
                    "id": key,
                    "path": path.name,
                    "case": case,
                    "group": group,
                    "qty": 1,
                    "material": "board",
                    "support": False,
                    "orientation": angle,
                    "split_hints": hints,
                    "protected_holes": [f"{i} {p['holes'][i][0]}" for i in indices],
                }
            )
        assert sorted(owned) == list(range(len(holes)))
        united = sh.union_all(recovered)
        assert united.is_valid and united.geom_type == "Polygon"
        assert len(united.interiors) == len(original.interiors)
        assert abs(sum(x.area for x in recovered) - united.area) < 1e-6
        rec["mesh_xor_mm2"] = round(united.symmetric_difference(original).area, 9)
        assert rec["mesh_xor_mm2"] < 1e-5
        records.append(rec)
        print(uid, fit, seam or "", flush=True)
    assert Counter(item["group"] for item in items) == {
        "body": 8 if ten else 6,
        "lid30": 8,
        "lid50": 8,
    }
    return records, items


def compact(items):
    # Equal long dimensions tie on manifest order. Put the 7U horizontal sheets
    # before shorter end walls so the strips can occupy spare bed width.
    items.sort(key=lambda i: (i["case"], i["group"], "roof" not in i["id"]))
    for item in items:
        key = item["id"]
        prefix, group, name = key.split("-", 2)
        if prefix == "10BOX":
            if group == "body":
                angle = {
                    "front": 32,
                    "back": 212,
                    "floor-front-minus": 90,
                    "floor-back-minus": 90,
                }.get(name, 0)
            elif name.startswith("roof"):
                angle = 90
            elif name in ("left", "right"):
                angle = 0
            elif group == "lid30":
                angle = 205 if name == "back" else 25
            else:
                angle = 45
        elif key == "7U40HP-body-floor-plus":
            # Avoid the floating-concentric fill diagnostic seen at zero degrees.
            angle = 90
        elif group == "lid30":
            angle = {"left": 55, "right": 54}.get(name, 0)
        else:
            angle = 45 if name in ("left", "right", "front", "back") else 0
        item["orientation"] = angle
