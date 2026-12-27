"""3U84 only. Use R03's datums, frame, lid and export formats without writing there."""
import os
import sys
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
R03 = HERE.parent / "metal-r03"
MODEL = "3u84-metal"
OUT = HERE / "out" / MODEL
if not __debug__ or os.environ.get("METAL") != MODEL:
    raise SystemExit("Run METAL=3u84-metal python build.py with assertions enabled.")
sys.path.append(str(R03))
import casework as base
from casework import JY, H, T, b, c, box, disk, fuse, world
from frames import frame

assert base.SHORT and JY == 24 and b.MOUNT_Y == [-45, 45]
SIDES = ("left", "right")
# ±24 are still the lap centres. Only the screw and bracket stations change.
INNER, OUTER = JY - 10, JY + 10
END = OUTER - c.SEAM
TAB = 12.0
# The unrelieved lid skirt at Y=0 reaches Z=80. Leave clearance even for
# an arbitrarily rotated AF8 nut (circumradius 4.619). Keep the edge margin.
DROP = 3.0
UPPER = b.UPPER_Z - DROP
assert TAB < INNER
original_stations = b.stations
original_guards, original_fittings, original_features = base.guards, base.fittings, base.features


def stations(face):
    return [0.0] if face in SIDES else original_stations(face)


def features():
    # R15 panel_rows uses stations('right') for *both* floor edges.
    # R03 removes the extra lower 7U centre round hole and retains the rail holes.
    with patch.object(b, "stations", stations):
        rows = original_features()
    for f in SIDES:
        for row in rows[f]:
            # Avoid reassigning a former lower-joint hardware ID to the top.
            if row["kind"] in ("lower", "upper"):
                row["id"] = f"{f}-{row['kind']}"
            if row["kind"] == "upper":
                row["vc"] = UPPER
    for row in rows["floor"]:
        if row["kind"] == "floor-side":
            row["id"] = "floor-side-" + ("right" if row["uc"] > 0 else "left")
    return rows


def fittings(rows):
    with patch.object(b, "stations", stations):
        hardware, stacks = original_fittings(rows)
    for item in hardware:
        if item["id"] in ("bracket-right-0", "bracket-left-0"):
            item["id"] = item["id"][:-1] + "center"
    for joint in stacks:
        if joint["face"] in SIDES and joint["kind"] == "upper":
            joint["inner_layer_owner"] = "body-top-" + joint["face"]
    return hardware, stacks


def side_span(top):
    # One piece, single outer tab. Plain lap leaves at both ends have no bores.
    if top:
        guard = fuse([
            b.top_profile(-END, END, True).cut(
                fuse([box(a, d, H - b.COVER, H, 0, b.N0 + b.LEAF)
                      for a, d in [(-END, -INNER), (INNER, END)]])),
            c.rr(-TAB, TAB, b.EAR_LOW - DROP, H, 0, b.SKIN),
            c.rr(-TAB, TAB, b.EAR_LOW - DROP, H, -T - 1, -T),
        ])
        return guard.cut(disk(0, UPPER, -T - 2, b.SKIN + 1, b.SW / 2)).clean()
    guard = fuse([
        b.bottom_profile(-INNER, INNER), b.gap_rib(-INNER, INNER),
        b._bottom_l(-TAB, TAB),
        box(-END, END, -b.LIP, b.COVER, b.N0 + b.LEAF, b.N1),
        box(-END, END, -b.LIP, -b.LEAF, -7.5, b.N1),
    ])
    return b._bottom_slots(guard, 0)


def corner(p):
    # Replace the complete short-side joint ends, including shoulders and
    # under-floor pads. Rebuild the original groove starting at 34.5.
    f = "right" if p["sx"] > 0 else "left"
    sign = p["sy"] * p["sx"]
    def place(shape):
        return world(shape if sign > 0 else b.mirror_u(shape), f)
    trim = OUTER + b.SHOULDER + 1
    cut = place(box(0, trim, -10, H + 5, -30, 5))
    a = INNER + c.SEAM
    leaf = fuse([
        box(a, OUTER, H - b.COVER, H, b.N0, b.N0 + b.LEAF),
        box(a, OUTER, -b.LEAF, b.COVER, b.N0, b.N0 + b.LEAF),
        box(a, OUTER, -b.LEAF, 0, -7.5, b.N0 + b.LEAF),
        b.gap_rib(a, trim),
        b.top_profile(OUTER, trim, False),
        b.bottom_profile(OUTER, trim),
        *b.side_groove(JY, "top"),
        *b.side_groove(JY, "bottom"),
    ])
    return fuse([p["shape"].cut(cut), place(leaf)])


def guards():
    for p in original_guards():
        if p["cat"] == "corner":
            p["shape"] = corner(p)
        elif p["face"] in SIDES:
            top = p["kind"] == "top"
            shape = world(side_span(top), p["face"])
            if not top:
                shape = shape.cut(world(b.panel_blank("floor", True), "floor"))
            p["shape"] = shape.clean()
        yield p


def assembly():
    # Bind R04 only for the lifetime of this call. R03 owns plate cutting,
    # feet, lid and frame, including stable assembly and preview identifiers.
    with patch.multiple(base, features=features, guards=guards, fittings=fittings):
        parts, rows, joints = base.build_case()
    return parts + frame(), rows, joints
