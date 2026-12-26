"""Generate the local design-review package from the unchanged source tree."""

import json, shutil
import numpy as np
import cadquery as cq
from casework import D, HERE, MODEL, STEP, T, TB, GIE, SHORT, b, build_case
from frames import L, NS, PITCH, STRIP, frame
from revision.core import bounds, disk
from check import inspect
from revision import export_io as io
import ezdxf, csv, re, gzip, base64
from collections import Counter

io.REVISION = MODEL.upper() + "-R03"
OUT = HERE / "out" / MODEL


def table(p, rows):
    with p.open("w", encoding="utf-8-sig", newline="") as fp:
        w = csv.writer(fp, lineterminator="\n")
        w.writerows(rows)


def local(shape):
    a = bounds(shape)
    return shape.translate(tuple(-x for x in a[:3]))


def make_dxf(p, path, rows):
    x, y, z, x2, y2, z2 = bounds(p["flat"])
    w, h = round(x2 - x, 6), round(y2 - y, 6)
    circles = []
    slots = []
    features = []
    for r in rows:
        u, v = round(r["uc"] - x, 6), round(r["vc"] - y, 6)
        angle = r["angle"]
        if angle is None:
            circles.append((u, v, r["width"]))
        else:
            slots.append((u, v, r["length"], r["width"], angle))
        features.append([p["id"], r["kind"], u, v, r["length"] or r["width"], r["width"], angle])
    io.dxf(path, w, h, circles, slots, 3 if p["face"] == "lid" else 0)
    if TB and p["face"] in ("right", "left"):
        doc = ezdxf.readfile(path)
        outer = doc.modelspace().query("LWPOLYLINE")[0]
        poly = [(0, STEP), (D / 2, STEP), (D / 2, 0), (D, 0), (D, h), (0, h)]
        if p["face"] == "left":
            poly = [(D - u, v) for u, v in reversed(poly)]
        outer.set_points(poly, format="xy")
        outer.closed = True
        ezdxf.options.write_fixed_meta_data_for_testing = True
        doc.saveas(path)
        ezdxf.options.write_fixed_meta_data_for_testing = False
    doc = ezdxf.readfile(path)
    assert doc.units == 4 and not doc.audit().has_errors
    s = cq.importers.importDXF(str(path)).wires().toPending().extrude(T).val()
    original = local(p["flat"])
    assert s.isValid() and len(s.Solids()) == 1
    diff = original.cut(s).Volume() + s.cut(original).Volume()
    assert diff < 0.001, (p["id"], diff)
    return features, round(diff, 8)


def export(parts, rows, stacks):
    features = [["plate", "type", "x_mm", "y_mm", "length_mm", "width_or_diameter_mm", "angle_deg"]]
    bill = [["ID", "material", "part", "qty", "dx_mm", "dy_mm", "dz_mm", "volume_mm3_each"]]
    results = []
    selected = [p for p in parts if p["role"] in ("metal", "nylon")]
    selected += [
        dict(
            id="washer-15x5-t1",
            role="home",
            shape=disk(0, 0, 0, 1, 7.5, 2.5),
            name="黒ASA 丸座金",
            qty=sum(p["role"] == "washer" for p in parts),
        ),
        dict(
            id="spacer-8mm",
            role="home",
            shape=disk(0, 0, 0, 8, 5, 2.75),
            name="フレーム用スペーサー",
            qty=len(b.MOUNT_Y) * 2,
        ),
    ]
    for p in selected:
        role = p["role"]
        ident = p["id"]
        folder = {"nylon": "PA12", "metal": "aluminum", "home": "home"}[role]
        dst = OUT / folder
        dst.mkdir(exist_ok=True)
        cad = dst / (ident + ".step")
        s = local(p.get("flat", p["shape"]))
        record = dict(id=ident)
        if role == "metal":
            ff, diff = make_dxf(p, cad.with_suffix(".dxf"), rows[p["face"]])
            record.update(dxf_features=len(ff), dxf_reextruded_difference_mm3=diff)
            features += ff
        else:
            stl = cad.with_suffix(".stl")
            io.stl(s, stl)
            record.update(io.inspect_stl(stl, s))
        io.step(s, cad)
        back = cq.importers.importStep(str(cad)).val()
        assert back.isValid() and len(back.Solids()) == 1
        e = abs(back.Volume() - s.Volume())
        assert e < 0.001 and np.max(np.abs(np.subtract(bounds(s), bounds(back)))) < 1e-4, (ident, e)
        record.update(step_readback=True, step_volume_delta_mm3=e)
        results.append(record)
        bill.append(
            [
                ident,
                folder,
                p["name"],
                p.get("qty", 1),
                *[round(v, 4) for v in bounds(s)[3:]],
                round(s.Volume(), 3),
            ]
        )
    table(OUT / "parts.csv", bill)
    table(OUT / "holes.csv", features)
    table(
        OUT / "joints.csv",
        [["ID", "X_mm", "Y_mm", "Z_mm", "M5_mm", "nut", "nominal_engagement_mm", "projection_mm"]]
        + [
            [
                s["id"],
                *s["axis_xyz"],
                s["length_mm"],
                s["nut_type"],
                round(s["nominal_overlap_mm"], 3),
                round(s["projection_mm"], 3),
            ]
            for s in stacks
        ],
    )
    if GIE:
        table(
            OUT / "rail-stock.csv",
            [
                [
                    "part",
                    "item",
                    "qty",
                    "stock_mm",
                    "installed_mm",
                    "cut_mm",
                    "holes",
                    "pitch_mm",
                    "first_to_last_mm",
                    "strip_end_clearance_each_mm",
                ],
                ["125013 0432", "Profile 1 black", 2 if SHORT else 6, L, L, 0, "", "", "", ""],
                [
                    "138049 0000",
                    "M3 strip",
                    2 if SHORT else 6,
                    STRIP,
                    STRIP,
                    0,
                    NS,
                    PITCH,
                    round((NS - 1) * PITCH, 2),
                    round((L - STRIP) / 2, 2),
                ],
            ],
        )
    hardware = [["part", "qty", "note"]]

    def item(name, n, note=""):
        hardware.append([name, n, note])

    item("L 20×20×16 t2", sum(p["role"] == "bracket" for p in parts), "底まわりのみ")
    for length, n in sorted(Counter(s["length_mm"] for s in stacks).items()):
        item("M5×%g" % length, n, "本体・低頭")
    item("M5×12", 16, "蓋の天板8、側面8")
    item("M5 通常ナット", sum(s["nut_type"] == "normal" for s in stacks), "M5×8の部分掛かりを要確認")
    item("M5 ナイロンロックナット", sum(s["nut_type"] == "nylon-lock" for s in stacks) + 16, "本体と蓋")
    for l, n in sorted(Counter(p["length"] for p in parts if p["id"].startswith("mount-bolt-")).items()):
        item(f"M5×{l}", n, "フレーム固定・仮")
    item("M5 ナイロンロックナット", len(b.MOUNT_Y) * 2, "フレーム外側")
    item("丸座金 Ø10/5.5 t1", len(b.MOUNT_Y) * 2, "フレーム外側")
    if TB:
        item(
            "3U60HP 既存レールセット",
            1,
            "中央ダブル1、前後シングル2、3Uフレーム4、パダー4。既存の組立済みユニットを使用",
        )
        home = OUT / "stand-home"
        home.mkdir(exist_ok=True)
        rows = [["file", "part", "qty", "method", "length_limit", "sha256"]]
        from casework import sha

        for suffix, name, expected in [
            ("base", "左右共通の脚", "6080f1acb413f9a0fc04b0cd79b28a036b70d01f9729e43b8c9cf10b337d04c1"),
            (
                "connector",
                "前後共通の連結板",
                "61929fedcde650b06c57c13502cf880e9997dcc3d28abc72cfa467df6b080016",
            ),
        ]:
            src = HERE.parent / "tenbox-v2/current/retained/original-stl" / f"10box-leg-{suffix}.stl"
            assert sha(src) == expected
            dest = home / src.name
            shutil.copyfile(src, dest)
            assert sha(dest) == expected
            rows.append([src.name, name, 2, "自宅造形・10BOX-v2現行品と共通", "対象外", expected])
        table(home / "quantities.csv", rows)
    else:
        item("3U fixer" if SHORT else "7U fixer", 2, "既存 PCB t1.6")
        item("3U padder", 2 if SHORT else 4, "既存 PCB t1.6")
        if not SHORT:
            item("1U padder", 2, "既存 PCB t1.6")
        if GIE:
            item("Gie-Tec Profile 1 125013 0432", 2 if SHORT else 6, "432 mm・無切断")
            item("M3 strip 138049 0000", 2 if SHORT else 6, "426.7 mm・84穴・無切断")
            item("レール端用 M5×20", 4 if SHORT else 12, "成形ねじの仕様、頭寸法、実物の溝を確認")
        else:
            item("既存 ZUDO nuts-v2 60HP single", 6, "305 mm・現物流用・追加造形なし")
            item("既存のレール端ねじ", 12, "手持ちレール用。ねじ込み部はモデル外")
        item("ゴム脚 Ø10×3", 4, "仮")
    item("外周バンド", 2, "寸法・品番未選定")
    table(OUT / "hardware.csv", hardware)
    io.write_json(OUT / "readback.json", results)


COLORS = dict(
    panels="444953",
    span="22252b",
    corner="262a31",
    lidFrame="282b33",
    lidMetal="474b51",
    rail="282b30",
    strip="b1afa6",
    end="767d83",
    mount="8c9396",
    board="405553",
    stand="33363b",
    brackets="9a9c9f",
    hardware="737982",
    lidHardware="7b8389",
    guide="151819",
    washer="34373b",
)


def rgb(p):
    return COLORS["washer" if p["role"] == "washer" else p["cat"]]


def assembly(parts):
    dst = OUT / (MODEL + "-R03.step")
    assembly = cq.Assembly(name=MODEL + "-review")
    for p in parts:
        color = rgb(p)
        assembly.add(
            p["shape"], name=p["id"], color=cq.Color(*[int(color[i : i + 2], 16) / 255 for i in (0, 2, 4)])
        )
    assembly.export(str(dst))
    txt = dst.read_text()
    txt = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", "2026-12-27T00:00:00", txt)
    dst.write_text(txt)
    solids = cq.importers.importStep(str(dst)).solids().vals()
    assert len(solids) == len(parts), (len(solids), len(parts))
    assert all(s.isValid() and s.Volume() > 0 for s in solids)
    print("assembly readback", len(solids), flush=True)


def viewer_data(parts):
    scene = []
    for p in parts:
        s = p["shape"]
        vv, ff = io.triangles(s, 0.04, 0.22)
        # Exact CAD is separate. Indexed display geometry rounded to 1 µm.
        coords, inv = np.unique(np.round(vv * 1000).astype(np.int32), axis=0, return_inverse=True)
        scene.append(
            [
                p["id"],
                p["name"],
                p["cat"],
                rgb(p),
                [round(x, 2) for x in p["explode"]],
                coords.ravel().tolist(),
                inv.ravel()[ff].ravel().tolist(),
                [round(v, 3) for v in bounds(s)],
            ]
        )
    raw = json.dumps(scene, separators=(",", ":"), ensure_ascii=False).encode()
    (OUT / "viewer.b64").write_text(base64.b64encode(gzip.compress(raw, mtime=0)).decode())


def run():
    print("building", MODEL, flush=True)
    OUT.mkdir(exist_ok=True, parents=True)
    ps, rs, st = build_case()
    ps += frame()
    print("checking", len(ps), flush=True)
    report = inspect(ps, rs, st)
    io.write_json(OUT / "checks.json", report)
    table(
        OUT / "print-lengths.csv",
        [
            [
                "instance",
                "x_mm",
                "y_mm",
                "z_mm",
                "max_axis_mm",
                "bbox_diagonal_mm",
                "failed_one_piece_mm",
                "pass",
            ]
        ]
        + [
            [r["id"], *r["extent_mm"], r["max_axis_mm"], r["diagonal_mm"], 209.6, r["diagonal_mm"] < 209.6]
            for r in report["print_instances"]
        ],
    )
    assert report["passed"], report["collisions"]
    print("export", flush=True)
    export(ps, rs, st)
    print("assembling", flush=True)
    assembly(ps)
    viewer_data(ps)
    print("done", flush=True)


if __name__ == "__main__":
    run()
