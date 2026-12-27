"""Independent 3U frames or Gie-Tec stock. No scaling of rails, PCBs or stand."""

import json
import numpy as np
import cadquery as cq
from casework import CY, DATA, TB, W, b, c, L, FRAME_EDGE, PCB, SPACER, GIE, SHORT, R6, sha
from revision import reference_check as ref
from revision.core import bounds, box, disk, fuse, part
from shapely import Polygon, union_all

NS = 84 if GIE else 60
PITCH = 5.08
STRIP = 426.7 if GIE else None
FACE = 10.5  # study datum, center B to module seat; confirm on 125013
LIP = 13.8


def mounts():
    # PCB/rail unit to metal case. Outside nut. Head sits in the padder void.
    for sx in (-1, 1):
        for i, y in enumerate(b.MOUNT_Y):
            z = b.MOUNT_Z
            key = f"{sx}-{i + 1}"

            def cyl(a, d, r, ri=0, *, sx=sx, y=y, z=z):
                return ref._cylinder(0, sx * a, sx * d, (0, y, z), r, ri)

            shared = CY is not None and abs(y - CY) < 0.01
            skin = 3 if shared else 0
            seat = L / 2 if TB else L / 2 + PCB
            head_d = 12 if TB else 9
            length = (25 if shared else 22) if TB else (22 if shared else 20)
            start = W / 2 + skin
            end = start + 1
            assert seat + length - end - 5 > 0.75
            for tag, shape, label in [
                ("spacer", cyl(FRAME_EDGE, FRAME_EDGE + SPACER, 5, 2.75), "スペーサー 8 mm"),
                (
                    "mount-bolt",
                    fuse([cyl(seat - 1.4, seat, head_d / 2), cyl(seat, seat + length, 2.5)]),
                    f"フレーム M5×{length}",
                ),
                ("mount-washer", cyl(start, end, 5, 2.75), "レール用外座金 Ø10 × 1"),
                (
                    "mount-nut",
                    ref._source_hex(*sorted([sx * end, sx * (end + 5)]), y, z, 8, 5),
                    "外側 M5ナイロンロックナット",
                ),
            ]:
                yield part(
                    f"{tag}-{key}",
                    shape,
                    label,
                    "mount",
                    "mount",
                    length=length,
                    shared=shared,
                    explode=[sx * 1.2, 0, 0.3],
                    axis=[y, z],
                    projection=round(seat + length - end - 5, 4),
                )


def profile():
    # Section in (Y,Z), relative to B. The projecting rim is on +Y.
    # Hardware envelope ONLY. Undimensioned grooves, radii and mouth simplified.
    yz = [
        (-5, 10.5),
        (-1.8, 10.5),
        (-1.8, 8.95),
        (-2.7, 8.95),
        (-2.7, 6.65),
        (-1.8, 6.65),
        (-1.8, 5.35),
        (1.8, 5.35),
        (1.8, 6.65),
        (2.7, 6.65),
        (2.7, 8.95),
        (1.8, 8.95),
        (1.8, 10.5),
        (3.3, 10.5),
        (3.3, LIP),
        (4.55, LIP),
        (5, 13.35),
        (5, 3.75),
        (4.5, 3.3),
        (2.5, 3.3),
        (2.5, -5.4),
        (0.8, -5.4),
        (0.8, -15),
        (2.5, -15),
        (2.5, -16.8),
        (-5, -16.8),
        (-5, -13.5),
        (-3.25, -13.5),
        (-3.25, -15),
        (-1.5, -15),
        (-1.5, -5.4),
        (-3.25, -5.4),
        (-3.25, -7),
        (-5, -7),
    ]
    s = cq.Workplane("YZ", origin=(-L / 2, 0, 0)).polyline(yz).close().extrude(L).val()
    # Unformed open M5 channel. The nominal 4.5 bore is NOT an M5 internal thread.
    return (
        s.cut(ref._cylinder(0, -L / 2 - 1, L / 2 + 1, (0, 0, 0), 2.25))
        .cut(box(-L / 2 - 1, L / 2 + 1, 1.9, 6, -1, 1))
        .clean()
    )


def axes_and_pcbs():
    if SHORT:
        basis = json.loads((R6 / "source-data/rail60/rail_dimensions.json").read_text())[
            "proposed_registration"
        ]
        axes = [[y, 89.5 - basis["fixer_rail_axis_z_below_top_mm"]] for y in basis["world_y_rail_centers_mm"]]
        pcbs = []
        for key, prefix, x in [("fixer", "3U Fixer", L / 2 + PCB), ("padder", "3U Padder", L / 2)]:
            file = next((R6 / "engineering/3u60/pcbs").glob("*" + key + "*.step"))
            board = cq.importers.importStep(str(file)).val()
            a = bounds(board)
            assert abs((a[3] - a[0]) - PCB) < 1e-6
            board = board.translate((x, -134.53186 / 2, 89.5 - a[5]))
            for sx in [-1, 1]:
                pcbs.append(
                    part(
                        f"{key}-{sx}",
                        board if sx == 1 else board.mirror("YZ"),
                        prefix + " · t1.6",
                        "board",
                        "frame",
                        explode=[sx * 0.7, 0, 0.75],
                    )
                )
        return axes, pcbs
    pcbs = []
    src = json.loads((c.REF / "source-frame.json").read_text())
    axes = [
        [(p["box"][k] + p["box"][k + 3]) / 2 for k in (1, 2)]
        for p in src["items"]
        if p["id"].startswith("rail-end-bolt-1-")
    ]
    assert len(axes) == 6
    refs, _ = ref._load_reference()
    for p in refs:
        role = p["role"]
        if role in ("fixer", "padder"):
            sx = np.sign(p["box"][0]).item()
            # Translate the source contour by half the width increment.
            pcbs.append(
                part(
                    p["id"],
                    p["shape"].translate((sx * (L - 204) / 2, 0, 0)),
                    ("7U Fixer" if role == "fixer" else "Padder") + " · t1.6",
                    "board",
                    "frame",
                    explode=[sx * 0.7, 0, 0.75],
                )
            )
    return axes, pcbs


def stock_single():
    # Immutable R6 ZUDO nuts-v2 60 HP file. Some STL shells share faces.
    # Union the actual end caps and long-section outline instead of scaling
    # the 40 HP mesh or treating coincident shells as watertight solids.
    import shapely as sh

    path = R6 / "source-data/rail60/nuts-v2-60hp-single.stl"
    spec = json.loads((path.parent / "rail_dimensions.json").read_text())
    assert (
        sha(path) == spec["source"]["sha256"] and L == spec["exact_mesh_measurements"]["long_axis_length_mm"]
    )
    v = np.fromfile(path, offset=84, dtype=np.dtype([("n", "3f"), ("v", "(3,3)f"), ("a", "u2")]))["v"]
    end = union_all([Polygon(tri[:, :2]) for tri in v if (tri[:, 2] == 0).all()])
    lines = [
        sh.LineString(np.unique(tri[:, :2], axis=0)) for tri in v if tri[:, 2].min() < L / 2 < tri[:, 2].max()
    ]
    mid = list(sh.get_parts(sh.polygonize(list(sh.get_parts(sh.union_all(lines))))))
    assert len(mid) == 1
    a, d = spec["rail_end_attachment"]["source_center_xy_mm"]

    def prism(poly, x, l):
        pts = [cq.Vector(x, y - d, a - z) for z, y in list(poly.exterior.coords)[:-1]]
        return cq.Solid.extrudeLinear(cq.Wire.makePolygon(pts, close=True), [], cq.Vector(l, 0, 0))

    pieces = [prism(end, -L / 2, 10), prism(mid[0], 10 - L / 2, L - 20), prism(end, L / 2 - 10, 10)]
    rail = fuse(pieces)
    assert rail.isValid() and len(rail.Solids()) == 1
    assert np.allclose(
        np.subtract(bounds(rail)[3:], bounds(rail)[:3]), [305, 12.58647156, 20.1319885], atol=0.00001
    )
    return rail


def straight_unit():
    axes, pcbs = axes_and_pcbs()
    yield from pcbs
    rail = profile() if GIE else stock_single()
    strip = (
        (
            box(-STRIP / 2, STRIP / 2, -2.5, 2.5, 6.9, 8.9)
            .cut(*[disk((j - (NS - 1) / 2) * PITCH, 0, 6, 10, 1.5) for j in range(NS)])
            .clean()
        )
        if GIE
        else None
    )
    for i, (y, z) in enumerate(axes):
        n = i + 1
        for name, s, cat, title in [
            (
                "profile",
                rail,
                "rail",
                "Gie-Tec Profile 1 · 432 mm" if GIE else "既存 ZUDO nuts-v2 60HP · 305 mm",
            ),
            ("strip", strip, "strip", "M3 · 84穴 · 426.7 mm"),
        ]:
            if s is None:
                continue
            # Reverse rim on the near rail of each row. No inversion of Z.
            obj = s if i % 2 else s.rotate((0, 0, 0), (0, 0, 1), 180)
            yield part(
                f"{name}-{n}",
                obj.translate((0, y, z)),
                title + f" / {n}",
                cat,
                "frame",
                axis=[y, z],
                explode=[0, (i - (len(axes) - 1) / 2) * 0.28, 1.2 if name == "profile" else 1.9],
            )
        for sx in (-1, 1):

            def cyl(a, d, r, *, sx=sx, y=y, z=z):
                return ref._cylinder(0, sx * a, sx * d, (0, y, z), r)

            # Threads not modeled. Reduced Ø4.4 inside the purchased profile,
            # full Ø5 at both PCB clearances. Head envelope is provisional.
            # For existing ZUDO rails keep the installed end hardware. Only
            # expose head and PCB shank. Forming and recess fit are excluded.
            e = FRAME_EDGE
            segs = [cyl(e, e + 1.4, 4.75 if GIE else 4.5), cyl(L / 2, e, 2.5)]
            if GIE:
                segs.append(cyl(e - 20, L / 2, 2.2))
            screw = fuse(segs)
            yield part(
                f"end-{sx}-{n}",
                screw,
                "レール端 M5×20（仮）" if GIE else "既存端ねじ・露出部とPCB通過部",
                "end",
                "frame",
                explode=[sx * 1.3, 0, 0.75],
            )


def retained_solid(p):
    m = DATA["meshes"][p["mesh"]]
    v = np.array(m["p"]).reshape(-1, 3)
    f = np.array(m["i"]).reshape(-1, 3)
    # The supplied Z-up data already includes placement. Reconstruct the large
    # planar PCB faces from their cap triangles, retaining all internal slots.
    if p["cat"] in ("railPCB", "railPads"):
        x0, x1 = v[:, 0].min(), v[:, 0].max()
        cap = v[f][(np.abs(v[f][:, :, 0] - x0) < 1e-5).all(axis=1)]
        contour = union_all([Polygon(t[:, 1:]) for t in cap])

        def wire(ring):
            return cq.Wire.makePolygon([cq.Vector(x0, y, z) for y, z in list(ring.coords)[:-1]], close=True)

        s = cq.Solid.extrudeLinear(
            wire(contour.exterior), [wire(r) for r in contour.interiors], cq.Vector(x1 - x0, 0, 0)
        )
    else:
        tris = [
            cq.Face.makeFromWires(cq.Wire.makePolygon([cq.Vector(*v[j]) for j in tri], close=True))
            for tri in f
        ]
        s = cq.Solid.makeSolid(cq.Shell.makeShell(tris)).clean()
    assert s.isValid() and len(s.Solids()) == 1 and np.max(np.abs(np.array(bounds(s)) - p["box"])) < 0.001, p[
        "id"
    ]
    a, b0, d = v[f].transpose(1, 0, 2)
    volume = abs(float(np.einsum("ij,ij->", a, np.cross(b0, d))) / 6)
    assert abs(s.Volume() - volume) < max(0.1, volume * 0.0001), (p["id"], s.Volume(), volume)
    return s


def tenbox_unit():
    for p in DATA["parts"]:
        if p["cat"] not in ("feet", "rails", "railPCB", "railPads"):
            continue
        s = retained_solid(p)
        cat = dict(feet="stand", rails="rail", railPCB="board", railPads="board")[p["cat"]]
        if cat == "stand":
            # The source rear stand plane tips by 0.0353 over 150 mm.
            # Lower the complete stand by the peak at the start of rear floor.
            s = s.translate((0, 0, -0.01775))
        label = {
            "r8-rail-center-double": "中央ダブルレール",
            "r8-rail-front-single-1": "前シングルレール",
            "r8-rail-rear-single-0": "後シングルレール",
        }.get(p["id"], p["name"])
        yield part(
            p["id"],
            s,
            label,
            cat,
            "retained",
            explode=[0, 0, -1.7]
            if cat == "stand"
            else ([0, 0, 1] if cat == "rail" else [np.sign(s.Center().x).item() * 0.75, 0, 0.8]),
        )


def frame():
    return list(mounts()) + (list(tenbox_unit()) if TB else list(straight_unit()))
