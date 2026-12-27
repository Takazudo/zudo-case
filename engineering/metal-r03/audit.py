"""Independently measure the exported binary STLs and verify the complete print list."""

import csv, hashlib, json, struct
from pathlib import Path
import numpy as np
from scipy.spatial import ConvexHull
from scipy.spatial.distance import pdist
import ezdxf

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"
OLD = ROOT.parent / "r12-build-feedback-01/out/pa12"
SPLIT = ROOT.parent / "r15-no-corner-brackets-01/out/pa12"
MODELS = ("10box-metal", "7u60-metal", "3u84-metal", "7u84-metal")


def dims(path):
    raw = path.read_bytes()
    n = struct.unpack_from("<I", raw, 80)[0]
    assert len(raw) == 84 + n * 50 and n > 3
    pts = (
        np.frombuffer(raw, offset=84, dtype=[("n", "3f"), ("v", "(3,3)f"), ("a", "u2")])["v"]
        .astype(float)
        .reshape(-1, 3)
    )
    assert np.isfinite(pts).all()
    hull = pts[ConvexHull(pts).vertices]
    xyz = np.ptp(pts, axis=0)
    return dict(
        file=path.name,
        mm=xyz.round(4).tolist(),
        axis=round(max(xyz).item(), 4),
        diagonal=round(np.linalg.norm(xyz).item(), 4),
        diameter=round(float(pdist(hull).max()), 4),
        sha256=hashlib.sha256(raw).hexdigest(),
    )


def table(p):
    with p.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def run():
    old = [
        dims(OLD / f"body-{place}-{side}.stl") for place in ("top", "bottom") for side in ("left", "right")
    ]
    split = [
        dims(SPLIT / f"body-{place}-{side}-{hand}.stl")
        for place in ("top", "bottom")
        for side in ("left", "right")
        for hand in ("under", "over")
    ]
    limit = min(r["axis"] for r in old)
    assert set(r["axis"] for r in old) == {209.6}
    assert set(r["axis"] for r in split) == {114.6}
    audit = {
        "basis": "R12 one-piece, R15 split, binary STL; diameters are farthest vertex pairs on the convex hull. The CAD bounding-box diagonal also bounds the entire analytic solid.",
        "R12": old,
        "R15": split,
        "rejected_one_piece_mm": limit,
        "scope": "PA12 guards and lid, washers and spacers. The original home-printed stand is listed separately under stand_home, outside both limits.",
        "models": {},
    }
    csvrows = []
    for name in MODELS:
        base = OUT / name
        checks = json.loads((base / "checks.json").read_text())
        expected = checks["print_instances"]
        assert checks["passed"]
        items = [r for r in table(base / "parts.csv") if r["material"] != "aluminum"]
        measured = {}
        for r in items:
            loc = r["material"] + "/" + r["ID"] + ".stl"
            m = dims(base / loc)
            assert np.allclose(m["mm"], [float(r[k + "_mm"]) for k in ("dx", "dy", "dz")], atol=0.011), loc
            assert (
                m["axis"] < 180
                and m["axis"] <= m["diameter"] <= m["diagonal"] + 0.0001
                and m["diagonal"] < limit
            )
            measured[loc] = {**m, "qty": int(r["qty"])}
            csvrows.append(
                [
                    name,
                    loc,
                    r["qty"],
                    *m["mm"],
                    m["axis"],
                    m["diameter"],
                    m["diagonal"],
                    limit,
                    round(limit - m["axis"], 4),
                    "PASS",
                ]
            )
        retained = {}
        if name == "10box-metal":
            # This separate home-printed set uses the existing 10BOX-v2 originals intact.
            # It is priced and printed separately and is explicitly outside the guard rule.
            root = ROOT.parent / "tenbox-v2/current/retained/original-stl"
            expected_stand = {"10box-leg-base.stl": 2, "10box-leg-connector.stl": 2}
            assert checks["datum"]["stand_exempt_from_length_limit"]
            assert checks["datum"]["home_stand_qty"] == expected_stand
            quantities = table(base / "stand-home/quantities.csv")
            assert len(quantities) == 2
            assert {r["file"]: int(r["qty"]) for r in quantities} == expected_stand
            for row in quantities:
                relpath = "stand-home/" + row["file"]
                mesh = base / relpath
                stats = dims(mesh)
                assert mesh.read_bytes() == (root / row["file"]).read_bytes()
                assert stats["sha256"] == row["sha256"]
                assert row["length_limit"] == "対象外"
                retained[relpath] = {**stats, "qty": int(row["qty"]), "length_rule_applies": False}
        assert {f.relative_to(base).as_posix() for f in base.rglob("*.stl")} == set(measured) | set(retained)
        assert len(expected) == sum(m["qty"] for m in measured.values())
        assert sorted(round(p["max_axis_mm"], 2) for p in expected) == sorted(
            round(m["axis"], 2) for m in measured.values() for _ in range(m["qty"])
        )
        features = table(base / "holes.csv")
        for file in (base / "aluminum").glob("*.dxf"):
            doc = ezdxf.readfile(file)
            assert doc.units == 4 and not doc.audit().has_errors
            circles = [e for e in doc.modelspace() if e.dxf.layer == "HOLES"]
            slots = [e for e in doc.modelspace() if e.dxf.layer == "SLOTS"]
            assert all(e.dxftype() == "CIRCLE" and abs(e.dxf.radius - 2.75) < 1e-6 for e in circles)
            lines = [e for e in slots if e.dxftype() == "LINE"]
            arcs = [e for e in slots if e.dxftype() == "ARC"]
            assert len(slots) % 4 == 0 and len(lines) == len(arcs) == len(slots) // 2
            assert all(abs(e.dxf.radius - 2.75) < 1e-6 for e in arcs)
            assert all(abs(e.dxf.start.distance(e.dxf.end) - 3) < 1e-6 for e in lines)
            count = len(circles) + len(slots) // 4
            rows = [r for r in features if r["plate"] == file.stem]
            assert count == len(rows), (file, count, len(rows))
            assert all(r["type"] != "vent" and float(r["length_mm"]) <= 8.5 for r in rows)
            if name == "10box-metal" and file.stem in ("panel-left", "panel-right"):
                assert len(rows) == 10
        groups = {}
        for prefix in ["PA12/body-", "PA12/lid-", "home/"]:
            group = [m["axis"] for k, m in measured.items() if k.startswith(prefix)]
            groups[prefix] = max(group) if group else None
        summary = dict(
            files=len(measured),
            pieces=len(expected),
            max_axis_mm=max(m["axis"] for m in measured.values()),
            max_vertex_distance_mm=max(m["diameter"] for m in measured.values()),
            max_box_diagonal_mm=max(m["diagonal"] for m in measured.values()),
            longest_by_group_mm=groups,
            plate_features=len(features),
        )
        print(name, summary, flush=True)
        audit["models"][name] = dict(summary=summary, parts=measured, stand_home=retained)
    (OUT / "print-audit.json").write_text(json.dumps(audit, indent=2) + "\n")
    with (OUT / "print-audit.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(
            [
                "model",
                "file",
                "qty",
                "X_mm",
                "Y_mm",
                "Z_mm",
                "longest_axis_mm",
                "farthest_vertices_mm",
                "bounding_box_diagonal_mm",
                "R12_reference_axis_mm",
                "axis_reduction_mm",
                "result",
            ]
        )
        w.writerows(csvrows)


if __name__ == "__main__":
    run()
