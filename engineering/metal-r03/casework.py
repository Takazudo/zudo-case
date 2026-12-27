"""Metal R03. One process per model. R15 is a read-only CAD dependency."""

import json, sys, os, zipfile, hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
R15 = HERE.parent / "r15-no-corner-brackets-01"
TBOX = HERE.parent / "tenbox-v2/current/package/10box-v2-feedback-r02.zip"
sys.path.insert(0, str(R15))
from revision import core as c
from revision.core import box, fuse, part, disk, slot, world, worldpoint, FACES

MODEL = os.environ["METAL"]
assert MODEL in ("10box-metal", "7u60-metal", "3u84-metal", "7u84-metal")
TB = MODEL == "10box-metal"
SHORT = MODEL == "3u84-metal"
GIE = "84" in MODEL
# Start with the stock extrusion length. The removable threaded strip never
# participates in this chain. Only the two side stacks are added to the rail.
L = 432.0 if GIE else 305.0
PCB, SPACER, T = 1.6, 8.0, 1.5
FRAME_EDGE = L / 2 + 2 * PCB
W = round(2 * (FRAME_EDGE + SPACER + T), 4)
D = 294.0 if TB else 154.0 if SHORT else 334.0
H = 91.0
STEP = 36.0
INNER = 31.0
# No extra sheet penetrations for the wider cases. Balance the three
# front/rear lengths. Reuse both 7U side plates without changing their holes.
JX = 56.0 if TB else 80.0 if GIE else 59.5
JY = 82.0 if TB else 24.0 if SHORT else 95.0
CY = None
DATA = {}
R6 = HERE.parent / "r6-body"


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


if TB:
    assert sha(TBOX) == "51ae0cc7614e609bd3f829bb94da8ba5e1484ce8bdd673798b2c43db39aabbae"
    with zipfile.ZipFile(TBOX) as z:
        DATA = json.loads(
            z.read(
                next(
                    p
                    for p in z.namelist()
                    if p.endswith("/assembly-model.json") or p == "assembly-model.json"
                )
            )
        )
    assert DATA["revision"] == "10BOX-V2-FEEDBACK-R02"
    spaces = [p["box"] for p in DATA["parts"] if p["id"].startswith("spacer-right-")]
    ys = sorted((s[1] + s[4]) / 2 for s in spaces)
    CY = ys[2]
    mz = (spaces[0][2] + spaces[0][5]) / 2
    assert len(ys) == 4 and abs(CY - 20.184265) < 1e-5 and abs(mz - 66.8205295) < 1e-5

# Bind R15's primitives and station formulas once, before loading its builders.
# No R15 file or generated manifest is written by this program.
c.W, c.D, c.XM, c.YM = W, D, W / 2 - T, D / 2 - T
for f, o in dict(front=(0, -D / 2, 0), back=(0, D / 2, 0), right=(W / 2, 0, 0), left=(-W / 2, 0, 0)).items():
    FACES[f] = (o, *FACES[f][1:])
c.P["body"].update(width=W, depth=D)
c.P["joint_stations"].update(front_back_x=[-JX, JX], side_y=[-JY, JY])
c.P["lid"].update(rise_to_plate_underside=36 if TB else 30, wall_joint_axis_z=109 if TB else 106)
from revision import body as b, lid

if TB:
    b.MOUNT_Y, b.MOUNT_Z = ys, mz
elif SHORT:
    src3 = json.loads((R6 / "engineering/3u60/model-summary.json").read_text())["meta"]
    b.MOUNT_Y, b.MOUNT_Z = src3["railMountYmm"], src3["railMountZMm"]
    assert src3["metalEnvelopeMm"][1:] == [D, H]
else:
    # PCB center is ~8 nm off the case center. Follow the slot axis itself.
    CY = b.MOUNT_Y[2]


def lid_reference():
    p = c.REF / "r10-parameters.json"
    o = json.loads(p.read_text())
    l = o["lid"]
    ox, oy = W / 2 + c.WALL + c.GAP, D / 2 + c.WALL + c.GAP
    seat = H + c.WALL
    pz = seat + c.P["lid"]["rise_to_plate_underside"]
    inset = l["frame_wall"] + l["plate_edge_gap"]
    return dict(
        source=p.name,
        source_sha256=sha(p),
        ox=ox,
        oy=oy,
        seat=seat,
        pz=pz,
        plate_x=2 * (ox - inset),
        plate_y=2 * (oy - inset),
        plate_t=T,
        plate_r=l["plate_corner_radius"],
        lip=pz + T + l["top_lip"],
        front_station=75.5 if GIE else ox * l["front_screw_fraction"],
        side_station=63.5 if TB else 38 if SHORT else 67.5,
        inset=inset + o["m5"]["plate_edge_to_axis"],
        hole_d=o["m5"]["through_hole"],
        old_hanging_xy=None,
    )


lid._reference = lid_reference


def plate_blank(f):
    if not TB or f == "back":
        return b.panel_blank(f)
    if f == "front":
        return box(-c.XM + 1, c.XM - 1, STEP + 2.5, H, -T, 0)
    if f.startswith("floor"):
        return box(
            -W / 2,
            W / 2,
            0.2 if f.endswith("front") else -D / 2,
            D / 2 if f.endswith("front") else -0.2,
            -T,
            0,
        )
    # "u" follows +Y on right, -Y on left. The raised front floor ends at -0.2.
    s = box(-D / 2, D / 2, 2.5, H, -T, 0).cut(box(-D / 2 - 1, 0, 0, STEP + 2.5, -T - 1, 1)).clean()
    return s if f == "right" else b.mirror_u(s)


def face_key(f):
    return "floor" if f.startswith("floor") else f


def elevation(f):
    return STEP if f == "floor-front" else 0


def place(s, f):
    return world(s, face_key(f)).translate((0, 0, elevation(f)))


def y_at(f, u, v):
    return worldpoint(face_key(f), u, v)[1]


def features():
    rows = {f: b.panel_rows(f) for f in FACES}
    if SHORT:
        for f in ("left", "right"):
            rows[f] = [r for r in rows[f] if r["kind"] != "center"]
    if TB:
        for f in ("left", "right"):
            rows[f] = [r for r in rows[f] if r["kind"] != "center"]
            for u in (-INNER, INNER):
                rows[f].append(b.hole(f, u, b.SLOT_INSET, 90, "lower"))
        for sx in (-1, 1):
            for v in (-INNER, INNER):
                rows["floor"].append(b.hole("floor", sx * (W / 2 - b.SLOT_INSET), v, 0, "floor-side"))
        for f in ("front", "left", "right"):
            for r in rows[f]:
                if r["kind"] == "lower" and y_at(f, r["uc"], r["vc"]) < 0:
                    r["vc"] += STEP
        rows["floor-front"] = [r for r in rows["floor"] if r["vc"] > 0]
        rows["floor-back"] = [r for r in rows.pop("floor") if r["vc"] < 0]
    for f, rs in rows.items():
        for k, r in enumerate(rs):
            r.update(face=f, id=f"{f}-{k}")
    return rows


def tenbox_side_spans(f):
    # Use the actual +Y inner frame mount as the shared upper clamp, retaining
    # the R15 1.5/1.5 overlap and asymmetric cap seam. The ends stay at ±JY.
    center = CY if f == "right" else -CY
    for sign in (-1, 1):
        length = JY - sign * center
        half, s = list(b.side_halves(length, "top", b.span_top_end(length)))[int(sign > 0)]
        yield ("top", half, b.world(s.translate((center, 0, 0)), f))
        # A separate full through-clamp on each side of the open step.
        # With the corner's under-leaf, the far station is a normal R15 half lap.
        a = 0.2
        solid = fuse(
            [
                b.bottom_profile(a, JY - 10),
                b.gap_rib(a, JY - 10),
                b.span_bottom_end(JY),
                b._bottom_l(INNER - 12, INNER + 12),
            ]
        )
        solid = b._bottom_slots(solid, INNER)
        # Wrap the bare left/right step with the REAR lower guard. These
        # edges are in local (along +Y, height, outward). The return lies
        # in front of the Y=0 vertical edge, 0.2 below the high floor lip.
        # It uses the two existing clamps and withdraws along the side normal.
        if y_at(f, sign, 0) > 0:
            solid = fuse(
                [
                    solid,
                    box(-3.1, 5, -3, STEP - 3.2, b.N0, b.N1),
                    box(-3.1, -0.1, -3, STEP - 3.2, -7.5, b.N1),
                    box(0.2, 5, STEP - 3.3, STEP + 5, b.N0, b.N1),
                ]
            )
        if sign < 0:
            solid = b.mirror_u(solid)
        front = y_at(f, sign, 0) < 0
        # Only remove material for the real floor on this level. A fictitious
        # continuous floor would create a slit across the vertical return.
        clear = box(
            -W / 2 - 0.1,
            W / 2 + 0.1,
            -D / 2 - 0.1 if front else 0.1,
            -0.1 if front else D / 2 + 0.1,
            -0.1,
            T + 0.1,
        )
        s = b.world(solid, f).cut(clear).clean()
        yield ("bottom", "front" if front else "back", s.translate((0, 0, STEP if front else 0)))


def guards():
    for p in b.body_nylon():
        if SHORT and p["cat"] == "span" and p["face"] in ("right", "left"):
            if p["half"] == "over":
                continue
            # 3U needs no centre joint. Use continuous guards at both levels.
            f = p["face"]
            j = JY
            top = p["kind"] == "top"
            end = b.span_top_end(j) if top else b.span_bottom_end(j)
            base = (
                b.top_profile(10 - j, j - 10, True)
                if top
                else fuse([b.bottom_profile(10 - j, j - 10), b.gap_rib(10 - j, j - 10)])
            )
            s = world(fuse([base, end, b.mirror_u(end)]), f)
            if not top:
                s = s.cut(world(b.panel_blank("floor", True), "floor"))
            yield part(
                "body-" + p["kind"] + "-" + f,
                s,
                FACES[f][4] + (" 上辺" if top else " 下辺"),
                "span",
                face=f,
                kind=p["kind"],
                explode=p["explode"],
            )
            continue
        if not TB:
            yield p
            continue
        s = p["shape"]
        if p["cat"] == "corner":
            # Remove a length of plain vertical skin only. No scaling of the
            # locating ribs, grooves, lapped stations or floor hardware.
            if p["sy"] < 0:
                low = s.intersect(box(-200, 200, -200, 200, -20, 28)).translate((0, 0, STEP))
                high = s.intersect(box(-200, 200, -200, 200, 64, 120))
                s = fuse([low, high])
            # Interrupted lower return where each retained stand leg bears
            # on the metal. Outer wall and 0.8 mm locator remain continuous.
            z = STEP if p["sy"] < 0 else 0
            x = 88.25 * p["sx"]
            s = s.cut(box(x - 17, x + 17, -160, 160, z - 10, z + 0.15)).clean()
        elif p["face"] in ("left", "right"):
            continue
        elif p["face"] == "front" and p["kind"] == "bottom":
            s = s.translate((0, 0, STEP))
        p["shape"] = s
        yield p
    if TB:
        for f in ("right", "left"):
            for k, half, s in tenbox_side_spans(f):
                top = k == "top"
                yield part(
                    f"body-{k}-{f}-{half}",
                    s,
                    FACES[f][4]
                    + (" 上辺 " if top else " 下辺 ")
                    + {"under": "下重ね", "over": "上重ね", "front": "前", "back": "後・段差カバー一体"}[
                        half
                    ],
                    "span",
                    face=f,
                    kind=k,
                    half=half,
                    explode=[0, 0, 1] if top else list(FACES[f][3]),
                )


def fittings(rows):
    # R15's hardware generators consume local hole centres. The high front
    # stations are translated as complete stacks, including the floor leg.
    original_rows, original_stations = b.panel_rows, b.stations
    base = {f: [] for f in FACES}
    for face, rs in rows.items():
        for r in rs:
            assert r["kind"] != "vent"
            f = face_key(face)
            base[f].append(dict(r, face=f))
    b.panel_rows = lambda f: base[f]
    b.stations = lambda f: original_stations(f) + ([-INNER, INNER] if TB and f in ("left", "right") else [])
    try:
        brackets = b.bracket_items()
        fasteners, stacks = b.body_fasteners()
    finally:
        b.panel_rows, b.stations = original_rows, original_stations
    for p in brackets:
        if TB and p["shape"].Center().y < 0:
            p["shape"] = p["shape"].translate((0, 0, STEP))
    for p in fasteners:
        if p["fastener_site"].startswith("floor-front-"):
            p["shape"] = p["shape"].translate((0, 0, STEP))
    for s in stacks:
        if s["id"].startswith("floor-front-"):
            s["axis_xyz"][2] += STEP
    return brackets + fasteners, stacks


def build_case():
    rows = features()
    out = []
    for f, rs in rows.items():
        s = plate_blank(f)
        for r in rs:
            x, y = r["uc"], r["vc"]
            cut = (
                disk(x, y, -3, 1, r["width"] / 2)
                if r["angle"] is None
                else slot(x, y, r["length"], r["width"], -3, 1, r["angle"])
            )
            s = s.cut(cut)
        label = {"floor-front": "前底板", "floor-back": "後底板"}.get(f, FACES[face_key(f)][4])
        out.append(
            part(
                "panel-" + f,
                place(s, f),
                label + " · A5052 t1.5",
                "panels",
                "metal",
                explode=b.normal_explode(face_key(f), 1.4),
                face=f,
                flat=s.clean(),
            )
        )
    out += list(guards())
    hardware, stacks = fittings(rows)
    out += hardware
    if not TB:
        for sx in (-1, 1):
            for sy in (-1, 1):
                out.append(
                    part(
                        f"foot-{sx}-{sy}",
                        disk(sx * (W / 2 - 5), sy * (D / 2 - 5), -9, -6, 5),
                        "貼付ゴム脚 Ø10 × 3（仮）",
                        "guide",
                        "foot",
                        explode=[0, 0, -1],
                    )
                )
    cover, meta = lid.build_lid()
    for p in cover:
        if p["id"] == "lid-plate":
            p["name"] = "蓋板 · A5052 t1.5"
            p.update(flat=p["shape"], face="lid")
    rows["lid"] = [
        dict(kind="lid", uc=x, vc=y, width=5.5, length=None, angle=None) for x, y in meta["plate_holes_xy"]
    ]
    return out + cover, rows, stacks
