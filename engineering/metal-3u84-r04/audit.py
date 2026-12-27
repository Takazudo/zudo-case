"""Independent measurements on the shipped STEP, meshes, bores and R03 baseline."""
import base64
import csv
import gzip
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import zipfile
import tempfile

import cadquery as cq
import numpy as np

os.environ.setdefault("METAL", "3u84-metal")
from design import HERE, MODEL, OUT, R03, c
from verify import overlaps
from drawing import draw

ROOT = HERE.parents[1]
OLD = ROOT / "public/downloads/candidate/metal-r03/3u84-metal.zip"
PREVIEW = ROOT / "public/previews/metal-r03.html"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def scene(data):
    rows = json.loads(gzip.decompress(base64.b64decode(data, validate=True)))
    result = {r[0]: r for r in rows}
    assert len(result) == len(rows)
    for row in rows:
        assert len(row) == 8 and len(row[5]) % 3 == len(row[6]) % 3 == 0
        assert 0 <= min(row[6]) <= max(row[6]) < len(row[5]) // 3
    return result


def table(name, archive=None):
    data = archive.read(MODEL + "/" + name) if archive else (OUT / name).read_bytes()
    return list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))


def compare(current):
    assert digest(OLD) == "289a91b46d41dcb8aefd30f83cce9240122e64568a5716a5345322dfd3dd3259"
    assert digest(PREVIEW) == "01f657ff72061ff1e9ea0e6b007386ed7309324f946c38abdd97f5e607da853c"
    old = scene(PREVIEW.read_text().split("const raw=['")[1].split("']")[0].split("','")[2])
    # Coordinates, IDs, bounds, categories, colors and explode vectors. OCC may
    # order the triangles differently, so don't compare face indices directly.
    unchanged = sorted(k for k in current.keys() & old.keys()
                       if current[k][:6] + current[k][7:] == old[k][:6] + old[k][7:])
    changed = sorted(current.keys() & old.keys() - set(unchanged))
    assert len(old) == 230 and len(current) == 200 and len(unchanged) == 159
    assert set(changed) == {
        "panel-left", "panel-right", "panel-floor",
        *(f"body-{level}-{side}" for level in ("top", "bottom") for side in ("left", "right")),
        *(f"body-corner-{i}-{j}" for i in (-1, 1) for j in (-1, 1)),
    }
    assert all(k in unchanged for k, r in old.items() if
               r[2] in ("board", "mount", "rail", "strip", "end") or
               k.startswith("lid-") or "-front" in k or "-back" in k)
    preserved = {}
    with zipfile.ZipFile(OLD) as archive, tempfile.TemporaryDirectory(dir=HERE) as tmp:
        # Read the non-revised local part STEPs, including all lid parts,
        # long guards and sheets. The header and entity ordering can change.
        for p in sorted(OUT.glob("*/*.step")):
            if p.stem in changed:
                continue
            ref = Path(tmp) / p.name
            ref.write_bytes(archive.read(str(p.relative_to(OUT.parent))))
            old_part, new_part = [cq.importers.importStep(str(q)).val() for q in (ref, p)]
            diff = old_part.cut(new_part).Volume() + new_part.cut(old_part).Volume()
            assert diff < .001, (p.stem, diff)
            preserved[p.stem] = round(diff, 7)
        assert len(preserved) == 17
        assert archive.testzip() is None
        def quantities(source):
            parts = table("parts.csv", source)
            holes = table("holes.csv", source)
            return {
                "solids": len(old if source else current), "holes": len(holes),
                "slots": sum(bool(r["angle_deg"]) for r in holes),
                "body_joints": len(table("joints.csv", source)),
                "prints": sum(int(r["qty"]) for r in parts if r["material"] != "aluminum"),
                **{r["ID"]: int(r["qty"]) for r in parts if r["material"] == "home"},
                **{r["part"] + " / " + r["note"]: int(r["qty"]) for r in table("hardware.csv", source)},
            }
        before, after = quantities(archive), quantities(None)
        assert before.keys() == after.keys()
        assert table("rail-stock.csv", archive) == table("rail-stock.csv")
        def retained(row):
            return row["type"] in ("rail", "lid", "floor-front") or row["plate"] in ("panel-front", "panel-back")
        assert list(filter(retained, table("holes.csv", archive))) == list(filter(retained, table("holes.csv")))
        def independent(source):
            return [r for r in table("joints.csv", source)
                    if r["ID"].startswith(("front-", "back-")) or r["ID"] in {f"floor-{i}" for i in range(4)}]
        assert independent(archive) == independent(None)
    return dict(quantities={k: [before[k], after[k]] for k in before},
                preserved_step_difference_mm3=preserved,
                unchanged_preview_vertices=unchanged, revised_geometry=changed,
                removed_ids=sorted(old.keys() - current.keys()), new_ids=sorted(current.keys() - old.keys()))


def tools(parts, mesh, face, u, v, upper):
    # Driver from outside. Hold the AF8 nut stationary with a 2.5 thick
    # open spanner, handle 14 wide, 8.2 between jaws. Enter from above
    # then slide 13 along the local u axis. Both lower screws are present.
    floor = face == "floor"
    inward = -1 if floor and u < 0 else 1
    n = -6.0 if upper else -8.0
    def block(a, d, low, high, lift=False):
        x = sorted((u + a * inward, u + d * inward))
        return c.box(*x, v + low, v + high + (105 if lift and not floor else 0),
                     n - (105 if lift and floor else 0), n + 2.5)
    fixtures = [
        c.disk(u, v, 5.4, 55.4, 5.5),
        block(-69, -7.5, -7, 7, True),
        block(-69, -5.5, -7, 7),
        block(-18.5, 5.5, -7, -4.1), block(-18.5, 5.5, 4.1, 7),
    ]
    tests = 0
    for fixture in fixtures:
        shape = c.world(fixture, face)
        for key, part in parts.items():
            if mesh[key][2] in ("mount", "rail", "strip", "board", "end") or key.startswith("lid-"):
                continue
            if overlaps(c.bounds(shape), mesh[key][7]):
                tests += 1
                assert shape.intersect(part).Volume() < 1e-5, (face, u, v, key)
    return tests


def inspect_sides(parts, mesh):
    # Test the actual material and void using independent nominal coupons.
    def match(key, face, coupon, expected):
        actual = parts[key].intersect(c.world(coupon, face))
        target = c.world(expected, face)
        diff = actual.cut(target).Volume() + target.cut(actual).Volume()
        assert diff < 1e-5, (key, diff)

    result = []
    for sign, f in [(-1, "left"), (1, "right")]:
        panel = "panel-" + f
        bracket = "bracket-" + f + "-center"
        top, bottom = "body-top-" + f, "body-bottom-" + f
        for y in (-24, 24):
            for face, u, v, name in [(f, y, 77.5, panel), (f, y, 14.7, panel),
                                      ("floor", sign * 214, y, "panel-floor")]:
                solid = c.disk(u, v, -1.5, 0, 4.4)
                assert c.world(solid, face).cut(parts[name]).Volume() < 1e-5
        # No former tab, shoulder or second ear inside the flat side field.
        for a, d in [(-71, -12.01), (12.01, 71)]:
            gauge = c.world(c.box(a, d, 5.01, 85.99, 0, 3.2), f)
            for key in (top, bottom, f"body-corner-{sign}-1", f"body-corner-{sign}--1"):
                assert gauge.intersect(parts[key]).Volume() < 1e-5, key
        for level, lo, hi in [(top, 64, 86), (bottom, 5, 25)]:
            # A transverse section just outside each washer cuts one 24 mm tab.
            z = lo + 1.6 if level == top else hi - 1.6
            gauge = c.world(c.box(-72, 72, z, z + .05, 0, 3), f)
            section = parts[level].intersect(gauge)
            assert len(section.Solids()) == 1 and abs(section.Volume() - 24 * .05 * 3) < 1e-5
        for face, u, v, site, span, upper in [
            (f, 0, 74.5, f + "-upper", top, True),
            (f, 0, 14.7, f + "-lower", bottom, False),
            ("floor", sign * 214, 0, "floor-side-" + f, bottom, False),
        ]:
            # Local n is positive outwards, zero at the outside of the sheet.
            bore = c.disk(u, v, -10, 6, 2.75)
            opening = bore if upper else c.slot(u, v, 8.5, 5.5, -10, 6, 0 if face == "floor" else 90)
            layers = [(span, 0, 3, opening), ("panel-" + face, -1.5, 0, opening)]
            if upper:
                layers.append((span, -2.5, -1.5, bore))
            else:
                layers.append((bracket, -4.5, -2.5, bore))
            for key, start, end, cut in layers:
                coupon = c.disk(u, v, start, end, 4.9)
                match(key, face, coupon, coupon.cut(cut))
            for tag, a, d in [("washer-out-", 3, 4)] + ([] if upper else [("washer-bracket-", -2.5, -1.5)]):
                match(tag + site, face, c.disk(u, v, a, d, 8), c.disk(u, v, a, d, 7.5, 2.5))
            length = 8 if upper else 14
            nut0, nut1 = (-6.5, -2.5) if upper else (-9.5, -4.5)
            match("shaft-" + site, face, c.disk(u, v, -11, 4, 3), c.disk(u, v, 4-length, 4, 2.5))
            match("nut-" + site, face, c.disk(u, v, -10, 0, 5), c.hexprism(u, v, nut0, nut1, 8, 0, 2.5))
            center = c.worldpoint(face, u, v, 4.7)
            assert np.allclose(np.mean(np.reshape(c.bounds(parts["head-" + site]), (2, 3)), axis=0), center)
            engagement = nut1 - max(nut0, 4 - length)
            axis = c.worldpoint(face, u, v)
            result.append(dict(site=site, xyz_mm=axis, engagement_mm=engagement,
                               nominal_pitches=engagement/.8, projection_mm=nut0 - (4-length),
                               tool_pairs=tools(parts, mesh, face, u, v, upper)))
        nut, lid = parts["nut-" + f + "-upper"], parts["lid-middle-" + f]
        assert abs(nut.distance(lid) - 1.5) < 1e-5
        # Negative control. Recreate the rejected unshifted central nut.
        overlap = nut.translate((0, 0, 3)).intersect(lid).Volume()
        assert abs(overlap - 16.45448) < .001
    return dict(sites=result, old_sheet_holes_filled=12, unshifted_overlap_each_mm3=round(overlap, 6),
                lid_nut_gap_mm=1.5, worst_AF8_rotation_gap_mm=round(80-74.5-8/np.sqrt(3), 5),
                tool_assumptions="Before rail frame and lid. OD11 x 50 driver; stationary AF8 spanner, 8.2 opening, 14 wide, 2.5 thick, 56 reach. No hands, torque or tolerance test.")


def run():
    spec = importlib.util.spec_from_file_location("r03_audit", R03 / "audit.py")
    audit = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(audit)
    audit.OUT, audit.MODELS = OUT.parent, (MODEL,)
    audit.run()
    mesh = scene((OUT / "viewer.b64").read_text())
    report = compare(mesh)
    path = OUT / "3u84-metal-R04.step"
    ids = re.findall(r"= PRODUCT\('([^']+)'", path.read_text())[1:]
    assert ids == list(mesh)
    parts = dict(zip(ids, cq.importers.importStep(str(path)).solids().vals(), strict=True))
    for key, part in parts.items():
        assert np.allclose(c.bounds(part), mesh[key][7], rtol=0, atol=.00051), key
    bb = np.array([c.bounds(p) for k, p in parts.items() if k.startswith("panel-")])
    assert np.allclose(bb[:, 3:].max(0)-bb[:, :3].min(0), [457.4, 154, 91])
    report.update(inspect_sides(parts, mesh))
    assert len(table("holes.csv")) == 30
    assert {(r["plate"], r["type"], float(r["x_mm"]), float(r["y_mm"])) for r in table("holes.csv")
            if (r["plate"] in ("panel-left", "panel-right") and r["type"] != "rail")
            or r["type"] == "floor-side"} == {
        *(("panel-" + side, level, 77, y) for side in ("left", "right")
          for level, y in [("upper", 72), ("lower", 12.2)]),
        ("panel-floor", "floor-side", 14.7, 77), ("panel-floor", "floor-side", 442.7, 77),
    }
    by_id = {r["ID"]: r for r in table("joints.csv")}
    assert len(by_id) == 18
    for stack in report["sites"]:
        r = by_id[stack["site"]]
        assert stack["xyz_mm"] == [float(r[a+"_mm"]) for a in "XYZ"]
        assert stack["engagement_mm"] == float(r["nominal_engagement_mm"])
        assert stack["projection_mm"] == float(r["projection_mm"])
    with (OUT / "assembly.csv").open("w", encoding="utf-8-sig", newline="") as fp:
        writer = csv.writer(fp, lineterminator="\n")
        writer.writerow(["id", "name", "category", "rgb", "xmin", "ymin", "zmin", "xmax", "ymax", "zmax"])
        writer.writerows([*r[:4], *r[7]] for r in mesh.values())
    draw(mesh, OUT / "sides.svg")
    (OUT / "side-audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print("Verified STEP axes, former stations, tool paths, preview and R03 deltas", flush=True)


if __name__ == "__main__":
    run()
