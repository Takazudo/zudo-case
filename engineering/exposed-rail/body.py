"""Metal guard datums applied to the retained R15 shell construction."""

from unittest.mock import patch

from revision import body as b

from sheets import BASE_SHEETS, SHEETS


def long_guards(model):
    x, y, rim, station = SHEETS[model]
    datum = BASE_SHEETS[model][2]
    axis = datum - 11.8105735
    faces = dict(b.FACES)
    for name, origin in {
        "front": (0, -y, 0),
        "back": (0, y, 0),
        "right": (x, 0, 0),
        "left": (-x, 0, 0),
    }.items():
        faces[name] = (origin, *faces[name][1:])
    with (
        patch.dict(b.FACES, faces),
        patch.multiple(
            b,
            H=rim - 1,
            W=2 * x,
            D=2 * y,
            XM=x - 1.5,
            YM=y - 1.5,
            JX=station,
            JY=95,
            UPPER_Z=65.5 if datum == 80 else axis + 1.5,
            TOP_HOLE_V=axis,
            MOUNT_Z=axis,
            LOWER_Z=14.7,
            EAR_LOW=BASE_SHEETS[model][2] - 25,
        ),
    ):
        pieces = b.body_nylon()
    result = {}
    for p in pieces:
        shape = p["shape"]
        if p.get("kind") == "top" and p.get("half") and datum == 65:
            shape = shape.cut(b.box(-x - 5, x + 5, -16, 16, 30, 40))
        result[p["id"]] = shape.clean()
    return result


def short_guards(model):
    x, y, rim, station = SHEETS[model]
    faces = dict(b.FACES)
    for name, origin in {
        "front": (0, -y, 0),
        "back": (0, y, 0),
        "right": (x, 0, 0),
        "left": (-x, 0, 0),
    }.items():
        faces[name] = (origin, *faces[name][1:])
    with (
        patch.dict(b.FACES, faces),
        patch.multiple(
            b,
            H=rim - 1,
            W=2 * x,
            D=2 * y,
            XM=x - 1.5,
            YM=y - 1.5,
            JX=station,
            JY=0,
            UPPER_Z=65.5,
            TOP_HOLE_V=65.5,
            EAR_LOW=BASE_SHEETS[model][2] - 25,
        ),
    ):
        return short_parts(x, y, station)


def short_parts(x, y, j):
    result = {}
    floor = b.world(b.panel_blank("floor", True), "floor")
    for kind in ("top", "bottom"):
        top = kind == "top"
        end = b.span_top_end(j) if top else b.span_bottom_end(j)
        middle = (
            [b.top_profile(10 - j, j - 10, True)]
            if top
            else [b.bottom_profile(10 - j, j - 10), b.gap_rib(10 - j, j - 10)]
        )
        span = b.fuse([end, b.mirror_u(end), *middle])
        for f in ("front", "back"):
            result[f"body-{kind}-{f}"] = b.world(span, f).cut(floor).clean()
    blanks = [b.world(b.panel_blank(f), f) for f in b.FACES]
    for sy in (-1, 1):
        end_face = "front" if sy < 0 else "back"
        end = b.fuse(
            [
                b.top_profile(j + 10, x + b.N1, False),
                b.corner_top_end(j),
                b.bottom_profile(j + 10, x + b.N1),
                b.corner_bottom_end(j),
                b.gap_rib(j - 10 + b.SEAM, x),
            ]
        )
        # Both short-edge halves use one common screw and one floor bracket.
        if sy < 0:
            arm = b.fuse(
                [
                    b.top_profile(10, y + b.N1, False),
                    # Continuous 0.8 mm groove wall passes the 1 mm sheet-end gap.
                    b.box(10, y + b.N1, b.H - b.COVER, b.H, *b.FIN_N),
                    b.mirror_u(b.span_top_end(0)),
                    b.bottom_profile(10, y + b.N1),
                    b.mirror_u(b.span_bottom_end(0)),
                    b.gap_rib(10, y),
                    *b.side_groove(29.5, "bottom"),
                ]
            )
            arm = arm.cut(b.box(10, 14, 0, 1.5, 0, 0.1))
        else:
            arm = b.fuse(
                [
                    b.top_profile(10, y + b.N1, False),
                    b.corner_top_end(0),
                    b.bottom_profile(10, y + b.N1),
                    b.corner_bottom_end(0),
                    b.gap_rib(-9.8, y),
                    *b.side_groove(0, "bottom"),
                    *b.side_groove(0, "top"),
                ]
            )
        for sx in (-1, 1):
            side = "left" if sx < 0 else "right"
            xx = sorted([sx * (x + b.N0), sx * (x + b.N1)])
            yy = sorted([sy * (y + b.N0), sy * (y + b.N1)])
            ix = sorted([sx * (x - 5), sx * (x + b.N1)])
            iy = sorted([sy * (y - 5), sy * (y + b.N1)])
            shape = b.fuse(
                [
                    b.world(end if sx * sy < 0 else b.mirror_u(end), end_face),
                    b.world(arm if sx * sy > 0 else b.mirror_u(arm), side),
                    b.corner_land(sx, sy),
                    b.box(*xx, *iy, -3, b.H + 1),
                    b.box(*ix, *yy, -3, b.H + 1),
                ]
            )
            for blank in blanks:
                shape = shape.cut(blank)
            result[f"body-corner-{sx}-{sy}"] = shape.clean()
    return result
