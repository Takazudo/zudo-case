"""Assembly datum, through bore, motion envelope and solid checks."""

import cadquery as cq
import numpy as np
from audit import check
from verify import axis

from analysis import shadow
from shape import Face, patterns
from source import category


def indexes(src, frames):
    used = set()
    holes = []
    small = []
    candidates = []
    for face, (u0, v0, _, _), centers in patterns(src.id):
        floor = face.startswith("floor")
        f = None if floor else Face(src.id, face)
        ax = 2 if floor else f.axis
        direction = -np.eye(3)[2] if floor else f.normal
        rows = [r for r in src.holes if r["panel"] == "panel-" + face]
        check(len(rows) == len(centers), face)
        for r, (u, v, angle) in zip(rows, centers):
            check(
                abs(u0 + float(r["u_mm"]) - u) < 1e-6
                and abs(v0 + float(r["v_mm"]) - v) < 1e-6
                and float(r["width_mm"]) == 5.5
                and float(r["length_mm"]) == (8.5 if angle is not None else 5.5)
                and (None if not r["angle_deg"] else float(r["angle_deg"])) == angle,
                r,
            )
            origin = 36 if face == "floor-front" else 0 if floor else f.sign * f.wall
            p = np.insert([u, v], ax, origin)
            purpose = "floor bracket" if floor else f.purpose(u, v, angle)
            matches = []
            for w in src.axes:
                if src.depth[w]:
                    continue
                i, center, a = axis(src.rows[w])
                err = np.linalg.norm(center - [u, v])
                if i == ax and abs(a - origin) < 6 and err < 0.01:
                    matches.append((w, err))
            check(len(matches) == 1, (face, u, v, matches))
            w, err = matches[0]
            check(w not in used, w)
            used.add(w)
            nut, bolt, offset = src.axes[w]
            is_small = category(src.rows[w]) == "small"
            check(is_small == (not floor and f.bare(u, v, angle)), w)
            location = np.asarray(axis(src.rows[w])[1])
            p_actual = np.insert(location, ax, axis(src.rows[w])[2])
            if is_small:
                ring = cq.Solid.makeCylinder(6, 1, tuple(p_actual), (1, 0, 0))
                outer = p_actual + direction * int(f.sign > 0)
                tool = cq.Solid.makeCylinder(6, 25, tuple(outer), tuple(direction))
                nearby = [s for n, s in frames.items() if n.startswith(face)]
                washer = min(ring.distance(s) for s in nearby)
                gap = min(tool.distance(s) for s in nearby)
                nut_gap = min(src.solid(nut).distance(s) for s in nearby)
                check(
                    washer >= 1 and gap > 0 and nut_gap > 0, (w, washer, gap, nut_gap)
                )
                small.append(
                    {
                        "part": w,
                        "washerMm": round(washer, 7),
                        "toolMm": round(gap, 7),
                        "nutMm": round(nut_gap, 7),
                    }
                )
            # All other external washers are at the outermost skin / underside.
            # Their coaxial 12 x 25 tool starts 1 mm beyond that plane, except
            # at the reference feet. Use the actual CAD there as well.
            else:
                tool = cq.Solid.makeCylinder(
                    6, 25, tuple(p + direction * 4), tuple(direction)
                )
                gap = min(
                    tool.distance(s)
                    for n, s in frames.items()
                    if floor or n.startswith(face)
                )
                check(gap > 0, (w, gap))
            if purpose == "guard" and (
                (src.id == "7u40-metal" and f.side) or (f.ten and not f.side and u == 0)
            ):
                candidates.append(
                    {
                        "face": face,
                        "axisMm": [u, v],
                        "retained": True,
                        "reason": "押さえを外した場合の浮きは要実測。現行穴を残す。",
                    }
                )
            holes.append(
                {
                    "face": face,
                    "axisMm": p.tolist(),
                    "angleDeg": angle,
                    "widthMm": 5.5,
                    "lengthMm": 8.5 if angle is not None else 5.5,
                    "travelMm": 1.5 if angle is not None else 0,
                    "purpose": purpose,
                    "washer": w,
                    "nut": nut,
                    "bolt": bolt,
                    "axisErrorMm": round(err, 7),
                    "stackErrorMm": round(offset, 7),
                    "toolGapMm": round(gap, 7),
                    "guardHole": not is_small,
                }
            )
    check(
        len(small) == src.info["small_washers"]
        and len(used) == sum(src.depth[w] == 0 for w in src.axes),
        "washer count",
    )
    return holes, small, candidates


def bounds(s):
    b = s.BoundingBox()
    return np.array([[b.xmin, b.ymin, b.zmin], [b.xmax, b.ymax, b.zmax]])


def collisions(src, frames):
    # Use mesh extents only to reject remote parts. Every close pair uses STEP.
    broad = {
        n: np.stack([p.min((0, 1)), p.max((0, 1))])
        for n, p in src.mesh.items()
        if n not in src.old
    }
    pairs = 0
    tested = []
    contacts = []
    for name, s in frames.items():
        a = bounds(s)
        for n, b in broad.items():
            pairs += 1
            if (np.minimum(a[1], b[1]) - np.maximum(a[0], b[0]) < -0.05).any():
                continue
            other = frames[n] if n in frames else src.solid(n)
            exact = bounds(other)
            if (np.minimum(a[1], exact[1]) - np.maximum(a[0], exact[0]) < 1e-6).any():
                continue
            volume = s.intersect(other).Volume()
            tested.append([name, n])
            if volume > 1e-6:
                # Some original washer transforms carry a few microns of rounding.
                existing = (
                    sum(src.solid(k).intersect(other).Volume() for k in src.old)
                    if n in src.rows
                    else 0
                )
                check(
                    volume <= existing + 0.00001 and volume < 0.01,
                    (name, n, volume, existing),
                )
                contacts.append(
                    {
                        "guard": name,
                        "part": n,
                        "volumeMm3": round(volume, 8),
                        "oldMm3": round(existing, 8),
                    }
                )
        broad[name] = a
    return {
        "pairs": pairs,
        "booleanPairs": tested,
        "sourceRounding": contacts,
        "newIntersections": 0,
    }


def travel(src, frames, new):
    h = src.info["wall_top_mm"]
    check(
        all(
            abs(bounds(s)[1, 2] - h) < 1e-5
            for name, s in frames.items()
            if "pad" not in name
        ),
        "seat",
    )
    envelope = shadow(new, 2, 1, h - 8)
    clearances = []
    for dep in (30, 50):
        rims = [
            n
            for n, r in src.rows.items()
            if src.depth[n] == dep and r["group"] == "lidEdges"
        ]
        roofs = [
            n
            for n, r in src.rows.items()
            if src.depth[n] == dep and r["group"] == "lidRoof"
        ]
        check(
            rims
            and roofs
            and all(
                abs(bounds(src.solid(n))[0, 2] - src.info["panel_z_mm"] - dep) < 1e-4
                for n in roofs
            ),
            "roof",
        )
        # The straight lift only sweeps material below seat through the upper 8 mm.
        # Horizontal contact at the seat is excluded by 0.001 mm.
        lows = [
            p
            for n, p in src.mesh.items()
            if src.depth[n] == dep and p[:, :, 2].min() < h - 0.001
        ]
        check(lows and min(p[:, :, 2].min() for p in lows) > h - 8, "locators")
        inner = shadow(lows, 2, -1, h - 0.001)
        gap = inner.distance(envelope)
        check(gap > 0.05, ("lid", dep, gap))
        clearances.append(
            {
                "lidMm": dep,
                "seatZ": h,
                "roofInsideZ": src.info["panel_z_mm"] + dep,
                "locatorSweepMm": round(gap, 6),
                "lidEdges": len(rims),
            }
        )
    spacer = []
    rail = []
    for n, r in src.rows.items():
        if r["role"] == "スペーサー":
            length = np.ptp(src.mesh[n][:, :, 0])
            check(abs(length - 8) < 0.001, n)
            spacer.append(n)
        if category(r) in ("pcb", "rail"):
            rail.append(src.mesh[n])
    check(spacer and rail, "frame")
    low = min(p[:, :, 2].min() for p in rail)
    rail_gap = shadow(rail, 2, 1, low - 0.01).distance(shadow(new, 2, 1, low - 0.01))
    check(rail_gap > 0.1, ("rail", rail_gap))
    return {
        "lids": clearances,
        "railVerticalSweepMm": round(rail_gap, 5),
        "spacers8mm": len(spacer),
    }


def bore_and_slide(src, frames, holes):
    """Check reimported STEP circular walls, slot centres, and insertion channels."""
    from shape import box

    channels = {}
    cylinders = []
    for name, solid in frames.items():
        f = Face(src.id, name.split("-")[0])
        if "pad" in name:
            travel_mm = 20
            pad = bounds(solid)
            channel = box(
                pad[0, 0],
                pad[1, 0],
                pad[0, 1] - travel_mm * (f.sign > 0),
                pad[1, 1] + travel_mm * (f.sign < 0),
                pad[0, 2],
                pad[1, 2],
            )
            swept = [channel]
        elif f.backers:
            travel_mm = 30
            swept = [
                f.world(
                    box(2.5 - f.t, f.t - 2.5, f.z0 + 2.5, f.h - 1, -1.5 - travel_mm, 0)
                )
            ]
        elif f.ten and f.side:
            # The stepped side has no inside ears. Its vertical return occupies
            # the open portion under the raised floor; straight lateral insertion.
            travel_mm = 30
            swept = [
                f.world(box(-f.t, 0, 38.5, f.h - 1, -1.5 - travel_mm, 0)),
                f.world(box(0, f.t, 2.5, f.h - 1, -1.5 - travel_mm, 0)),
            ]
        else:
            # Slide a bare wall along its long axis through the open inner pads.
            travel_mm = f.t * 2 + 6
            left = 2.5 - f.t if name.endswith("-A") else -3 * f.t - 6
            right = f.t - 2.5 if name.endswith("-B") else 3 * f.t + 6
            swept = [f.world(box(left, right, f.z0 + 2.5, f.h - 1, -1.5, 0))]
        loss = sum(
            (frames[f.name] if "pad" in name else solid).intersect(s).Volume()
            for s in swept
        )
        check(loss < 1e-5, (name, "slide", loss))
        channels[name] = {"strokeMm": travel_mm, "overlapMm3": round(loss, 6)}
        for face in solid.Faces():
            if face.geomType() != "CYLINDER":
                continue
            surf = face._geomAdaptor().Cylinder()
            if abs(surf.Radius() - 2.75) > 1e-6:
                continue
            center = np.asarray(surf.Location().Coord())
            axis = int(np.argmax(np.abs(surf.Axis().Direction().Coord())))
            if "pad" not in name:
                cylinders.append((axis, center, bounds(face), name))
            else:
                check(
                    abs(
                        center[f.u]
                        - next(
                            u for u, v, *_ in f.tabs() if abs(u - center[f.u]) < 1e-5
                        )
                    )
                    < 1e-5,
                    name,
                )
    for row in holes:
        if not row["guardHole"]:
            continue
        f = row["face"]
        axis = 2 if f.startswith("floor") else Face(src.id, f).axis
        p = np.asarray(row["axisMm"])
        direction = np.zeros(3)
        if row["angleDeg"] is not None:
            direction[(1 if row["angleDeg"] == 90 else 0) if axis == 2 else 2] = 1.5
        for q in [p - direction, p + direction]:
            found = [
                n
                for i, c, b, n in cylinders
                if i == axis
                and np.linalg.norm(np.delete(q - c, i)) < 1e-5
                and abs(b[:, i].mean() - p[i]) < 3.1
            ]
            check(len(set(found)) == 1, ("slot axis", q, found))
            if "piece" in row:
                check(row["piece"] == found[0], "split slot")
            row["piece"] = found[0]
    return channels
