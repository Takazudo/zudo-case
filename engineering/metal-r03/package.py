"""Create and read back the review bundle. Source is an overlay onto BASE."""

import csv
import hashlib
import json
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
OUT = HERE / "out"
BASE = "d9432ec56fea9ec6209eabac2efeb9ac3d5ecdf6"
ARCHIVE = HERE / "zudo-case-metal-r03.zip"
MANIFEST = HERE / "manifest.json"
R15 = HERE.parent / "r15-no-corner-brackets-01"
R11 = HERE.parent / "r11-build-feedback-04/source/reference"
TB = HERE.parent / "tenbox-v2/current"
VENDOR = HERE.parent / "r6-body/vendor"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sources():
    refs = [R15 / "parameters.json", TB / "package/10box-v2-feedback-r02.zip"]
    refs.extend(
        R15 / "revision" / (name + ".py")
        for name in ("core", "body", "lid", "reference_check", "assembly_check", "export_io")
    )
    refs.extend(R11 / (name + ".json") for name in ("r10-parameters", "source-frame", "pcb-contours"))
    refs.extend(TB / "retained/original-stl" / f"10box-leg-{name}.stl" for name in ("base", "connector"))
    refs.extend(VENDOR / name for name in ("three-bundle.js", "THREE-LICENSE.txt"))
    for sub, expected in (("aluminum", 6), ("pa12", 24)):
        paths = list((R15 / "out" / sub).glob("*.step"))
        assert len(paths) == expected
        refs.extend(paths)
    refs.extend(
        REPO / "project/source-notes" / f"user-decisions{suffix}.md"
        for suffix in ("", "-r13", "-r14", "-r15")
    )
    refs.append(REPO / "project" / "tenbox-v2/current.json")
    r6 = VENDOR.parent
    refs.extend(
        r6 / "source-data/rail60" / name for name in ("nuts-v2-60hp-single.stl", "rail_dimensions.json")
    )
    refs.append(r6 / "engineering/3u60/model-summary.json")
    pcbs = list((r6 / "engineering/3u60/pcbs").glob("*.step"))
    assert len(pcbs) == 2
    refs.extend(pcbs)
    for level in ("top", "bottom"):
        for side in ("left", "right"):
            key = f"body-{level}-{side}"
            refs.append(HERE.parent / "r12-build-feedback-01/out/pa12" / f"{key}.stl")
            refs.extend(R15 / "out/pa12" / f"{key}-{leaf}.stl" for leaf in ("under", "over"))
    return {p.relative_to(REPO).as_posix(): digest(p) for p in sorted(refs)}


def table(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def get_outputs():
    paths = [
        OUT / name
        for name in (
            "reuse.json",
            "zudo-case-metal-r03.html",
            "gie-tec-84hp-A4.pdf",
            "gie-tec-84hp-A4.svg",
            "print-audit.json",
            "print-audit.csv",
        )
    ]
    assert [len(r["same_shape_mm3"]) for r in json.loads(paths[0].read_text())] == [14, 10, 12, 8, 0]
    audit = json.loads((OUT / "print-audit.json").read_text())
    assert audit["rejected_one_piece_mm"] == 209.6
    prints = table(OUT / "print-audit.csv")
    assert len(prints) == 100 and sum(int(p["qty"]) for p in prints) == 384
    assert all(p["result"] == "PASS" for p in prints)
    models = (
        ("10box-metal", 7, 48, 24, 17, 8, 108),
        ("7u60-metal", 6, 44, 24, 17, 10, 96),
        ("3u84-metal", 6, 36, 20, 13, 4, 84),
        ("7u84-metal", 6, 44, 24, 17, 10, 96),
    )
    for model, metal, features, nylon, moves, mounts, count in models:
        folder = OUT / model
        checks = json.loads((folder / "checks.json").read_text())
        assert checks["passed"] and not checks["production_approved"] and checks["price_jpy"] is None
        assert checks["counts"]["metal"] == metal and checks["counts"]["nylon"] == nylon
        assert len(checks["withdrawals"]) == moves and not checks["collisions"]
        assert len(checks["mount_head_approach"]) == mounts
        assert sum(checks["features"].values()) == features
        holes = table(folder / "holes.csv")
        assert len(holes) == features and all(h["type"] != "vent" for h in holes)
        datum = checks["datum"]
        L = 432.0 if "84" in model else 305.0
        assert datum["rail_stock_length_mm"] == L and datum["rail_cut_mm"] == 0
        assert datum["metal_mm"][0] == L + 2 * sum(datum["side_stack_mm"])
        if model == "10box-metal":
            assert checks["components"] == 294 and datum["stand_exempt_from_length_limit"]
            assert len(audit["models"][model]["stand_home"]) == 2 and datum["stand_interface_pairs"] == 8
            paths.append(folder / "stand-home/quantities.csv")
            for key, entry in audit["models"][model]["stand_home"].items():
                original = TB / "retained/original-stl" / entry["file"]
                assert (folder / key).read_bytes() == original.read_bytes()
                assert entry["qty"] == 2 and entry["length_rule_applies"] is False
                paths.append(folder / key)
            hardware = table(folder / "hardware.csv")
            assert not any("M5×40" in r["part"] for r in hardware)
        if "84" in model:
            rails = table(folder / "rail-stock.csv")
            assert [float(r["installed_mm"]) for r in rails] == [432.0, 426.7]
            assert all(
                int(r["qty"]) == (2 if model == "3u84-metal" else 6) and float(r["cut_mm"]) == 0
                for r in rails
            )
            paths.append(folder / "rail-stock.csv")
        paths.extend(
            folder / name
            for name in (
                "parts.csv",
                "hardware.csv",
                "holes.csv",
                "joints.csv",
                "checks.json",
                "readback.json",
                "print-lengths.csv",
                model + "-R03.step",
            )
        )
        audit_rows = audit["models"][model]["parts"]
        assert len(table(folder / "print-lengths.csv")) == len(checks["print_instances"]) == count
        assert sum(row["qty"] for row in audit_rows.values()) == count
        results = json.loads((folder / "readback.json").read_text())
        parts = {r["ID"]: r for r in table(folder / "parts.csv")}
        assert len(results) == len(parts) == metal + nylon + 2
        for r in results:
            assert r["step_readback"] and r["step_volume_delta_mm3"] < 0.001
            category = parts[r["id"]]["material"]
            if "dxf_features" in r:
                assert r["dxf_reextruded_difference_mm3"] < 0.001
                assert category == "aluminum"
                ext = ".dxf"
            else:
                assert r["watertight"] and r["winding_consistent"] and r["positive_volume"]
                ext = ".stl"
                key = category + "/" + r["id"] + ext
                row = audit_rows[key]
                assert digest(folder / key) == row["sha256"] and row["diagonal"] < 209.6 and row["axis"] < 180
            paths.extend(folder / category / (r["id"] + suffix) for suffix in (".step", ext))
    items = {p.relative_to(OUT).as_posix(): p for p in paths}
    assert len(items) == len(paths)
    actual = {
        p.relative_to(OUT).as_posix()
        for p in OUT.rglob("*")
        if p.is_file() and p.name not in ("viewer.b64", ".DS_Store")
    }
    assert actual == set(items), actual.symmetric_difference(items)
    assert all("r01" not in name.lower() and "rail-cut" not in name.lower() for name in items)
    return items


def package():
    if not __debug__:
        raise SystemExit("Use Python with assertions enabled.")
    files = get_outputs()
    files["README.md"] = HERE / "README.md"
    src = [
        *HERE.glob("*.py"),
        HERE / "viewer.html",
        HERE / "requirements.txt",
        HERE / ".gitignore",
        HERE / "README.md",
    ]
    files.update({"source/" + p.relative_to(REPO).as_posix(): p for p in src})
    manifest = {
        "design": "zudo-case-metal-r03",
        "date": "2026-12-27",
        "units": "mm",
        "production_approved": False,
        "physical_validation": False,
        "price_jpy": None,
        "baseline": "https://github.com/Takazudo/zudo-case/tree/" + BASE,
        "reference_7u40": "R15-NO-CORNER-BRACKETS-01",
        "reference_10box": "10BOX-V2-FEEDBACK-R02",
        "previous_design": {
            "archive": "zudo-case-metal-r02.zip",
            "sha256": "4270cad8112f67c38d21159002cbd0b2aa100ba097ba97dc15b2d7558458bb92",
        },
        "rail_stock": {
            "60HP": "Retain existing ZUDO 305 mm system and respective PCBs",
            "84HP": "125013 0432 (432 mm) and 138049 0000 (426.7 mm) uncut. Black profile section and screw fit unverified.",
        },
        "print_limit": {
            "scope": "All supplied print files except the retained 10BOX-v2 home stand (two legs, two connectors).",
            "failed_original_mm": 209.6,
            "axis_exclusive_mm": 180,
            "bounding_box_diagonal_exclusive_mm": 209.6,
        },
        "input_sha256": sources(),
        "entries_sha256": {name: digest(p) for name, p in sorted(files.items())},
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    files["manifest.json"] = MANIFEST
    with zipfile.ZipFile(ARCHIVE, "w") as archive:
        for name, path in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(2026, 12, 27, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    with zipfile.ZipFile(ARCHIVE) as archive:
        assert archive.testzip() is None and sorted(files) == sorted(archive.namelist())
        assert json.loads(archive.read("manifest.json")) == manifest
        for name, h in manifest["entries_sha256"].items():
            assert hashlib.sha256(archive.read(name)).hexdigest() == h, name
    print(ARCHIVE.name, len(files), "entries", ARCHIVE.stat().st_size, "bytes", digest(ARCHIVE))


if __name__ == "__main__":
    package()
