"""3U84 assembly checks adapted from metal-r03/check.py."""

import math
import numpy as np
from casework import MODEL, b, PCB, W, D, FRAME_EDGE
from revision.assembly_check import sweep_clear
from revision.reference_check import _cylinder
from revision.core import FACES, bounds, box
from frames import FACE, L, NS, PITCH, STRIP
from collections import Counter


def overlaps(a, b):
    return all(min(a[k + 3], b[k + 3]) - max(a[k], b[k]) > 1e-6 for k in range(3))


def inspect(parts, rows, stacks):
    ids = {p["id"]: p for p in parts}
    assert len(parts) == len(ids)
    boxes = {k: bounds(p["shape"]) for k, p in ids.items()}
    assert all(
        p["shape"].isValid() and len(p["shape"].Solids()) == 1 and p["shape"].Volume() > 0 for p in parts
    )
    collisions = []
    candidates = 0
    for i, p in enumerate(parts):
        for q in parts[i + 1 :]:
            a, d = p["id"], q["id"]
            if not overlaps(boxes[a], boxes[d]):
                continue
            candidates += 1
            vol = p["shape"].intersect(q["shape"]).Volume()
            if vol > 1e-5:
                collisions.append([a, d, round(vol, 7)])
                print("overlap", collisions[-1], flush=True)
    print("pairs", candidates, "overlap", len(collisions), flush=True)
    counts = Counter(p["role"] for p in parts)
    holes = Counter(r["kind"] for rs in rows.values() for r in rs)
    brackets = 6
    assert counts["metal"] == 6 and counts["nylon"] == 20
    assert counts["bracket"] == brackets and counts["washer"] == 50, counts
    assert holes["lower"] == brackets and holes["rail"] == len(b.MOUNT_Y) * 2 and holes["lid"] == 8
    assert holes["floor-front"] + holes["floor-side"] == brackets
    assert holes["upper"] == 6 and holes["center"] == 0
    assert holes["vent"] == 0
    assert all(
        r["angle"] is None or (r["length"] == 8.5 and r["width"] == 5.5) for rs in rows.values() for r in rs
    )
    assert all(p["projection"] >= 0.8 for p in parts if p["role"] == "mount")
    assert Counter(s["length_mm"] for s in stacks) == {8: 2, 13: 4, 14: brackets * 2}
    assert len([p for p in parts if p["cat"] == "rail"]) == 2
    travel = []

    def sweep(label, ps, v, fixed):
        # A part already above all obstacles and moving up needs no face prisms.
        work = [
            p
            for p in ps
            if not v[0] == v[1] == 0 or v[2] < 0 or boxes[p["id"]][2] < max(boxes[a["id"]][5] for a in fixed)
        ]
        hits, _, tests = sweep_clear(work, v, fixed, boxes)
        if hits:
            print(label, hits, flush=True)
        travel.append(dict(move=label, withdrawal_mm=v, tests=tests, hits=hits))

    walls = [p for p in parts if p["cat"] == "panels"]
    installed = walls.copy()
    for cat in ("corner", "bottom", "top"):
        for p in parts:
            if not (p["cat"] == "corner" if cat == "corner" else p["cat"] == "span" and p["kind"] == cat):
                continue
            v = (
                [0, 40 * p["sy"], 0]
                if cat == "corner"
                else [0, 0, 40]
                if cat == "top"
                else [40 * x for x in FACES[p["face"]][3]]
            )
            sweep(p["id"], [p], v, installed)
            installed.append(p)
    base = [p for p in parts if not p["cat"].startswith("lid")]
    lidparts = [p for p in parts if p["cat"].startswith("lid")]
    sweep("lift assembled lid", lidparts, [0, 0, 40], base)
    # Insertion from above before the transverse clamping bolts. A bounding
    # prism encloses the entire frame and its end screws. No spacer included.
    package = [p for p in base if p["cat"] in ("board", "rail", "strip", "end")]
    bb = np.array([boxes[p["id"]] for p in package])
    lo, hi = bb[:, :3].min(0), bb[:, 3:].max(0)
    envelope = box(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2] + 115)
    blocked = []
    for p in base:
        if p["cat"] in ("mount", "board", "rail", "strip", "end", "stand"):
            continue
        if not overlaps(boxes[p["id"]], bounds(envelope)):
            continue
        vol = envelope.intersect(p["shape"]).Volume()
        if vol > 1e-5:
            blocked.append([p["id"], round(vol, 5)])
    print("frame box", blocked, flush=True)
    # Insert each transverse fastener from inside. The inner shank sweep
    # is covered by the head sweep. The rest was tested in the final pose.
    access = []
    for p in base:
        if not p["id"].startswith("mount-bolt-"):
            continue
        y, z = p["axis"]
        sign = 1 if boxes[p["id"]][0] > 0 else -1
        seat = L / 2 + PCB
        reach = seat - 1.4 - 50
        space = _cylinder(0, sign * reach, sign * seat, (0, y, z), 4.5)
        hits = []
        for q in base:
            if p is q or not overlaps(bounds(space), boxes[q["id"]]):
                continue
            if space.intersect(q["shape"]).Volume() > 1e-5:
                hits.append(q["id"])
        access.append({"id": p["id"], "inward_travel_mm": 50, "hits": hits})
    assert len(access) == len(b.MOUNT_Y) * 2
    print("mount screw paths", len(access), [a for a in access if a["hits"]], flush=True)

    def envelope_size(include_lid):
        selected = [boxes[p["id"]] for p in (parts if include_lid else base) if p["cat"] != "stand"]
        bb = np.array(selected)
        return (bb[:, 3:].max(0) - bb[:, :3].min(0)).round(3).tolist()

    seats = []
    for p in parts:
        if p["role"] != "nylon":
            continue
        span = np.diff(np.array(boxes[p["id"]]).reshape(2, 3), axis=0).max()
        seats.append([p["id"], round(float(span), 3)])
    # Entire 3D bounding-box diagonal is a conservative upper bound on
    # any point-to-point dimension, including around a bent corner.
    print_sizes = []
    for p in parts:
        if p["role"] not in ("nylon", "washer") and not p["id"].startswith("spacer-"):
            continue
        xyz = np.diff(np.array(boxes[p["id"]]).reshape(2, 3), axis=0)[0]
        diag = float(np.linalg.norm(xyz))
        assert max(xyz) < 180 and diag < 209.6, (p["id"], xyz, diag)
        print_sizes.append(
            dict(
                id=p["id"],
                extent_mm=xyz.round(4).tolist(),
                max_axis_mm=round(float(max(xyz)), 4),
                diagonal_mm=round(diag, 4),
            )
        )
    assert len(print_sizes) == counts["nylon"] + counts["washer"] + len(b.MOUNT_Y) * 2
    print(
        "print count",
        len(print_sizes),
        "longest",
        max(p["max_axis_mm"] for p in print_sizes),
        "bbox diagonal",
        max(p["diagonal_mm"] for p in print_sizes),
        flush=True,
    )
    assert abs(W - L - 25.4) < 1e-6
    assert np.allclose(np.array(boxes["panel-front"])[[0, 3]], [-W / 2 + 2.5, W / 2 - 2.5])
    datum = dict(
        metal_mm=[W, D, 91],
        rail_stock_length_mm=L,
        frame_width_mm=FRAME_EDGE * 2,
        frame_y_mm=b.MOUNT_Y,
        frame_z_mm=b.MOUNT_Z,
        rail_cut_mm=0,
        side_stack_mm=[1.6, 1.6, 8, 1.5],
        width_from_rail_mm=W,
    )
    axes = [p["axis"] for p in parts if p["cat"] == "rail"]
    pitches = [axes[i + 1][0] - axes[i][0] for i in range(0, len(axes), 2)]
    assert np.max(np.abs(np.array(pitches) - [122.535838])) < 0.01
    datum.update(end_axes_yz=axes, pitches_mm=pitches)
    assert all(abs(boxes[p["id"]][3] - boxes[p["id"]][0] - L) < 1e-5 for p in parts if p["cat"] == "rail")
    gaps = [axes[i + 1][0] - axes[i][0] - 10 for i in range(1, len(axes) - 1, 2)]
    assert (
        (not gaps or min(gaps) > 1.99)
        and math.isclose((NS - 1) * PITCH, 421.64)
        and STRIP == 426.7
        and L == 432.0
    )
    assert sum(p["cat"] == "strip" for p in parts) == len(axes)
    for p in parts:
        if p["cat"] == "strip":
            top = max(p["shape"].Faces(), key=lambda f: f.Center().z)
            xs = sorted(w.Center().x for w in top.innerWires())
            assert (
                len(xs) == 84 and np.max(np.abs(np.array(xs) - (np.arange(84) - 41.5) * 5.08)) < 1e-5
            )
    lips = []
    for i, height in enumerate([128.5]):
        a, d = axes[i * 2 : i * 2 + 2]
        y = (a[0] + d[0]) / 2
        z = max(a[1], d[1]) + FACE
        plate = box(-NS * PITCH / 2, NS * PITCH / 2, y - height / 2, y + height / 2, z, z + 2)
        for p in parts:
            if overlaps(boxes[p["id"]], bounds(plate)):
                assert plate.intersect(p["shape"]).Volume() < 1e-5, p["id"]
        lips.append(round((d[0] - a[0] + 6.6 - height) / 2, 5))
    datum.update(
        adjacent_rim_gaps=gaps,
        provisional_lip_to_panel_mm=lips,
        seat_z=axes[1][1] + FACE,
        lid_clearance=122 - axes[1][1] - FACE,
        strip_length=STRIP,
        strip_holes=NS,
        strip_end_to_first=round((STRIP - PITCH * (NS - 1)) / 2, 4),
        strip_end_play=round((L - STRIP) / 2, 4),
    )
    return dict(
        model=MODEL,
        units="mm",
        revision="METAL-3U84-R04",
        production_approved=False,
        physical_validation=False,
        price_jpy=None,
        components=len(parts),
        valid_single_solids=len(parts),
        counts=counts,
        features=holes,
        tested_intersections=candidates,
        retained_internal_pairs_excluded=0,
        volume_threshold_mm3=0.00001,
        collisions=collisions,
        withdrawals=travel,
        mount_head_approach=access,
        overall_no_stand_mm=dict(open=envelope_size(False), closed=envelope_size(True)),
        frame_envelope_mm=[lo.tolist(), hi.tolist()],
        frame_envelope_obstacles=blocked,
        pa12_longest_xyz_mm=seats,
        failed_guard_limit_mm=209.6,
        print_instances=print_sizes,
        datum=datum,
        passed=not collisions
        and not any(t["hits"] for t in travel)
        and not blocked
        and not any(a["hits"] for a in access),
        limit="Nominal review geometry only. No physical qualification. Withdrawal tests cover guards vs sheets and prior guards, lid vs complete body. Frame box excludes mounting hardware. No physical thread, tool or force test. See side-audit.json for nominal tool access.",
    )
