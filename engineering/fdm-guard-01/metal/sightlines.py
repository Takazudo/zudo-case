"""R-02: outside-in checks on delivered triangles, independent of the CAD builder."""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import shapely as sh

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.append(str(HERE.parents[1] / "exposed-rail"))
from audit import check
from floor import meshes

DATA = ROOT / "public/downloads/studies/fdm-guard-01/metal"
REPORT = ROOT / "project/fdm-guard-01/metal/sightlines.json"


def read_stl(root, part):
    data = (root / part["stl"]).read_bytes()
    count = int.from_bytes(data[80:84], "little")
    check(len(data) == 84 + count * 50, part["id"])
    tri = np.ndarray((count, 3, 3), "<f4", data, 96, (50, 12, 4))
    m = np.asarray(part["assemblyTransform"])
    return (tri @ m[:3, :3].T + m[:3, 3]).round(4)


def det(a, b):
    return a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]


def hits(scene, axis, sign, uv):
    """Interpolate each intersected triangle at (station,Z), nearest first."""
    plane = [1 - axis, 2]
    found = []
    for name, tri in scene.items():
        p = tri[:, :, plane]
        if ((p.min((0, 1)) > uv) | (p.max((0, 1)) < uv)).any():
            continue
        a, b, c = p.transpose(1, 0, 2)
        d = det(b - a, c - a)
        ok = d != 0
        u = np.divide(det(uv - a, c - a), d, out=np.zeros_like(d), where=ok)
        v = np.divide(det(b - a, uv - a), d, out=np.zeros_like(d), where=ok)
        ok &= (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9)
        if ok.any():
            x, y, z = tri[ok, :, axis].T
            ds = x + (y - x) * u[ok] + (z - x) * v[ok]
            found.extend((round(float(t), 4), name) for t in ds)
    return sorted(set(found), key=lambda item: -sign * item[0])


def project(tri, axis, sign, wall):
    """Union on the eye side of wall, clipping straddling facets at the wall."""
    distance = sign * (tri[:, :, axis] - wall)
    uv = tri[:, :, [1 - axis, 2]]
    a, b, c = uv.transpose(1, 0, 2)
    valid = (distance.max(1) >= 0) & (np.abs(det(b - a, c - a)) > 1e-9)
    whole = distance.min(1) >= 0
    pieces = list(sh.polygons(uv[valid & whole]))
    for p, d in zip(uv[valid & ~whole], distance[valid & ~whole], strict=True):
        ring = []
        for i in range(3):
            if (d[i] >= 0) != (d[i - 1] >= 0):
                ring.append(p[i - 1] + (p[i] - p[i - 1]) * d[i - 1] / (d[i - 1] - d[i]))
            if d[i] >= 0:
                ring.append(p[i])
        if len(ring) >= 3:
            pieces.append(sh.Polygon(ring))
    return sh.union_all(pieces, grid_size=0.0001)


def targets(body, axis, sign, wall, step):
    # For X inspect the floor edge. For Y also include the two side ends.
    for name, tri in body.items():
        floor = name.startswith("panel-floor")
        if not (
            (floor and not step)
            or (axis == 1 and name in ("panel-left", "panel-right"))
        ):
            continue
        faces = tri[(tri[:, :, axis] == wall).all(1)]
        if len(faces):
            region = project(faces, axis, sign, wall)
            check(region.area > 0, (name, wall))
            yield name, region


def shield(tri, axis, sign, wall, windows):
    # AABB prefilter only. Keep whole triangles and clip at the sheet plane.
    uv = tri[:, :, [1 - axis, 2]]
    lo, hi = uv.min(1), uv.max(1)
    active = np.zeros(len(tri), bool)
    for region in windows:
        a, b, c, d = region.bounds
        active |= (lo[:, 0] <= c) & (hi[:, 0] >= a) & (lo[:, 1] <= d) & (hi[:, 1] >= b)
    return project(tri[active], axis, sign, wall)


def corner_profile(guards, sign, wall, y, end, z):
    # Trace across the return from the side, at a station inside the lap.
    uv = [end * (y - 3.8), z + 8.713]
    depths = [
        round(float(sign * (t - wall)), 4)
        for t, _ in hits(guards, 0, sign, uv)
        if sign * (t - wall) > 0
    ]
    check(depths == [3, 1.7, 1.5, 0.3], (uv, depths))
    # Measure the two ends of the jamb, and the leaf, along the Y axis.
    ends = []
    for distance in (2.3, 0.9):
        profile = hits(guards, 1, end, [wall + sign * distance, z + 8.713])
        ends.append(
            [round(float(y - t * end), 4) for t, _ in profile if -4 < y - t * end < 6]
        )
    check(ends == [[-3, 3, 3.4, 4.6], [-3, 4.2]], (uv, ends))
    return {"outwardMm": depths, "insetsMm": ends}


def measure(body, guards, ten, split, baseline):
    # Use the actual floor span to locate the outer sheet planes.
    floor = np.concatenate([t for k, t in body.items() if k.startswith("panel-floor")])
    x, y = floor.max((0, 1))[:2]
    areas, rays = {}, []
    for axis, sign, wall in [(0, -1, -x), (0, 1, x), (1, -1, -y), (1, 1, y)] + (
        [(1, -1, 0)] if ten else []
    ):
        step = wall == 0
        view = (
            "step"
            if step
            else ("left", "right", "front", "back")[2 * axis + int(sign > 0)]
        )
        plates = dict(targets(body, axis, sign, wall, step))
        windows = list(plates.values())
        if not axis and not baseline:
            side = body["panel-" + view]
            top = side[:, :, 2].max()
            for end in (-1, 1):
                lo, hi = sorted((end * (y - 3.4), end * (y - 3)))
                windows.append(sh.box(lo, 36 if ten and end < 0 else 0, hi, top))
        shields = {k: shield(t, axis, sign, wall, windows) for k, t in guards.items()}
        mask = sh.union_all(list(shields.values()))
        if not axis and not baseline:
            for window in windows[-2:]:
                check(window.difference(mask).area < 1e-8, (view, window.bounds))
        check(
            len(plates)
            == (2 if step or (ten and axis == 0) else 1 if axis == 0 else 3),
            view,
        )
        for name, region in plates.items():
            loss = region.difference(mask).area
            areas[view + "/" + name] = round(loss, 6)
            if not baseline:
                check(loss < 1e-8, (view, name, loss))
        if not axis:
            # The front and rear panels end inboard of the side sheets.
            # Require the returns to cover these thickness faces on their own.
            for name in ("panel-front", "panel-back"):
                tri = body[name]
                end_plane = sign * (tri[:, :, 0] * sign).max()
                region = project(
                    tri[(tri[:, :, 0] == end_plane).all(1)], 0, sign, end_plane
                )
                check(region.area > 0, name)
                cover = sh.union_all(
                    [shield(t, 0, sign, end_plane, [region]) for t in guards.values()]
                )
                loss = region.difference(cover).area
                areas[view + "/" + name] = round(loss, 6)
                if not baseline:
                    check(loss < 1e-8, (view, name, loss))
        samples = []
        if not axis:
            for end in (-1, 1):
                z = 36 if ten and end < 0 else 0
                samples.append(("corner", end * (y - 3.2), z + 0.713))
                samples.append(("shelf", end * (y - (4.9 if ten else 14.4)), z + 0.005))
                if ten:
                    samples.append(("stepFloor", end * 0.21, z + 0.713))
        elif step:
            samples.extend(("step", s * (x - 0.713), 17.713) for s in (-1, 1))
        elif split:
            samples.append(("split", 0.011, 0.713))
        for kind, u, z in samples:
            uv = [round(float(u), 4), z]
            (panel,) = [n for n, r in plates.items() if r.contains(sh.Point(uv))]
            ordered = hits(body | guards, axis, sign, uv)
            depth, first = ordered[0]
            check((float(wall), panel) in ordered, (view, uv, ordered))
            row = {
                "view": view,
                "kind": kind,
                "stationZMm": uv,
                "first": first,
                "depthMm": depth,
                "panel": panel,
                "panelDepthMm": float(wall),
            }
            if not baseline:
                check(first in guards and sign * (depth - wall) > 0, row)
                if kind in ("split", "corner"):
                    check(abs(sign * (depth - wall) - 1.5) < 1e-5, row)
                if kind == "corner":
                    row["profile"] = corner_profile(
                        guards, sign, wall, y, np.sign(u), z - 0.713
                    )
                if kind == "split":
                    depths = [
                        round(float(sign * (t - wall)), 4)
                        for t, _ in hits(guards, 1, sign, [1.3, z])
                        if sign * (t - wall) > 0
                    ]
                    check(depths == [3, 1.7, 1.5, 0.3], (row, depths))
                    row["profile"] = {"outwardMm": depths}
                # Remove only the occluding part. All other guards remain in place.
                remaining = [a for a in ordered if a[1] != first]
                check(remaining[0] == (float(wall), panel), (row, remaining[:3]))
                opened = plates[panel].difference(
                    sh.union_all([g for k, g in shields.items() if k != first])
                )
                check(opened.contains(sh.Point(uv)), row)
                row["removedFirstHit"] = remaining[0][1]
            rays.append(row)
    return {"exposedMm2": areas, "rays": rays}


def verify(root, baseline=False):
    cases = json.loads((root / "manifest.json").read_bytes())["cases"]
    check(len(cases) == 12, "case count")
    results = []
    for case in cases:
        layers = {
            s["role"]: dict(meshes(root / s["glb"]))
            for s in case["views"]["after"]["scene"]
        }
        body = layers["body"] | layers["lid"]
        glb = layers["guard"]
        stl = {p["id"]: read_stl(root, p) for p in case["parts"]}
        check(glb.keys() == stl.keys(), "assembly")
        key = case["key"]
        options = ("10box" in key, "84" in key, baseline)
        a = measure(body, glb, *options)
        b = measure(body, stl, *options)
        check(a == b, (key, "STL and GLB mismatch"))
        if key == "metal/7u40-metal":
            witness = a["rays"][0]
            check(
                witness["view"] == "left"
                and witness["stationZMm"] == [-163.8, 0.713]
                and witness["panelDepthMm"] == -114.7,
                witness,
            )
        results.append({"key": key, "lidMm": case["lidMm"], **a})
        print(
            key,
            case["lidMm"],
            sum(a["exposedMm2"].values()),
            "mm²",
            len(a["rays"]),
            "rays per format",
            a["rays"][0]["first"],
            a["rays"][0]["depthMm"],
            flush=True,
        )
    check(len({(r["key"], r["lidMm"]) for r in results}) == 12, "distinct conditions")
    return json.dumps(results, ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--write", action="store_true")
    group.add_argument(
        "--baseline", type=Path, help="measure prior distribution, allow exposure"
    )
    args = parser.parse_args()
    if args.baseline:
        verify(args.baseline, True)
    elif args.write:
        REPORT.write_text(verify(DATA))
    else:
        check(REPORT.read_text() == verify(DATA), "sightline report")
