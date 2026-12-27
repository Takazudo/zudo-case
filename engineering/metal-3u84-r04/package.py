"""Package only measured R04 files. --check needs only the standard library."""
import csv
import hashlib
import json
from pathlib import Path
import sys
import zipfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = "0e7e32bf81f9e4207bffcabc04f4c88fec3e4907"
MODEL = "3u84-metal"
OUT = HERE / "out"
FOLDER = OUT / MODEL
MANIFEST = HERE / "manifest.json"
ARCHIVE = HERE / "3u84-metal-r04.zip"
SUMS = HERE / "SHA256SUMS"


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def inputs():
    path = REPO / "engineering/metal-r03/manifest.json"
    assert digest(path) == "bd8a5d55a9c466dbce26db711f360900219daede5781c138256c14d734cf1261"
    old = json.loads(path.read_text())
    pins = {
        "engineering/metal-r03/manifest.json": digest(path),
        "public/downloads/candidate/metal-r03/3u84-metal.zip":
            "289a91b46d41dcb8aefd30f83cce9240122e64568a5716a5345322dfd3dd3259",
        "public/previews/metal-r03.html":
            "01f657ff72061ff1e9ea0e6b007386ed7309324f946c38abdd97f5e607da853c",
    }
    for name in ("audit.py", "build.py", "casework.py", "check.py", "frames.py", "README.md", "requirements.txt"):
        key = "engineering/metal-r03/" + name
        pins[key] = old["entries_sha256"]["source/" + key]
    for key, sha in old["input_sha256"].items():
        if key.startswith(("engineering/r15-no-corner-brackets-01/revision/", "project/source-notes/",
                           "engineering/r6-body/engineering/3u60/", "engineering/r12-build-feedback-01/out/pa12/")) or (
            key.endswith(("r10-parameters.json", "rail_dimensions.json", "r15-no-corner-brackets-01/parameters.json"))
            or ("r15-no-corner-brackets-01/out/pa12/" in key and key.endswith(".stl"))
        ):
            pins[key] = sha
    for key, sha in pins.items():
        assert digest(REPO / key) == sha, key
    return dict(sorted(pins.items()))


def outputs():
    checks = json.loads((FOLDER / "checks.json").read_text())
    assert checks["passed"] and checks["components"] == 200 and not checks["collisions"]
    assert checks["production_approved"] is checks["physical_validation"] is False and checks["price_jpy"] is None
    assert len(checks["withdrawals"]) == 13 and len(checks["mount_head_approach"]) == 4
    assert checks["datum"]["metal_mm"] == [457.4, 154, 91] and checks["datum"]["rail_stock_length_mm"] == 432
    summary = json.loads((OUT / "print-audit.json").read_text())["models"][MODEL]["summary"]
    assert summary["files"] == 22 and summary["pieces"] == 74 and summary["plate_features"] == 30
    assert summary["max_axis_mm"] < 180 and summary["max_box_diagonal_mm"] < 209.6
    results = json.loads((FOLDER / "readback.json").read_text())
    assert len(results) == 28 and all(r["step_readback"] and r["step_volume_delta_mm3"] < .001 for r in results)
    prints = [r for r in results if "watertight" in r]
    assert len(prints) == 22 and all(r["watertight"] and r["winding_consistent"] and r["positive_volume"] for r in prints)
    assert sum(r.get("dxf_reextruded_difference_mm3", 1) < .001 for r in results) == 6
    files = [OUT / "print-audit.csv", OUT / "print-audit.json"]
    files.extend(FOLDER / name for name in (
        "3u84-metal-R04.step", "viewer.b64", "sides.svg", "assembly.csv", "checks.json", "readback.json",
        "parts.csv", "hardware.csv", "joints.csv", "holes.csv", "rail-stock.csv", "print-lengths.csv", "side-audit.json",
    ))
    with (FOLDER / "parts.csv").open(encoding="utf-8-sig") as fp:
        for row in csv.DictReader(fp):
            for ext in (".step", ".dxf" if row["material"] == "aluminum" else ".stl"):
                files.append(FOLDER / row["material"] / (row["ID"] + ext))
    assert len(files) == len(set(files)) == 71
    assert set(files) == {p for p in OUT.rglob("*") if p.is_file()}
    return {p.relative_to(OUT).as_posix(): p for p in files}


def run(check):
    if not __debug__:
        raise SystemExit("Assertions must be enabled")
    files = outputs()
    files["README.md"] = HERE / "README.md"
    for p in [*HERE.glob("*.py"), HERE / ".gitattributes", HERE / "README.md"]:
        files["source/" + p.relative_to(REPO).as_posix()] = p
    manifest = dict(
        design="METAL-3U84-R04", model=MODEL, baseline=BASE, units="mm",
        production_approved=False, physical_validation=False, price_jpy=None,
        input_sha256=inputs(), entries_sha256={k: digest(p) for k,p in sorted(files.items())},
    )
    files["manifest.json"] = MANIFEST
    if not check:
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
        with zipfile.ZipFile(ARCHIVE, "w") as archive:
            for name, path in sorted(files.items()):
                info = zipfile.ZipInfo(name, date_time=(2026, 12, 28, 0, 0, 0))
                info.external_attr = 0o100644 << 16
                archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    assert json.loads(MANIFEST.read_text()) == manifest
    with zipfile.ZipFile(ARCHIVE) as archive:
        assert sorted(files) == sorted(archive.namelist()) and archive.testzip() is None
        for name, path in files.items():
            assert archive.read(name) == path.read_bytes(), name
    assert ARCHIVE.stat().st_size < 25 * 1024**2
    sums = "".join(f"{digest(p)}  {p.name}\n" for p in (MANIFEST, ARCHIVE))
    if not check:
        SUMS.write_text(sums)
    assert SUMS.read_text() == sums
    print(len(manifest["input_sha256"]), "pinned inputs,", len(files), "ZIP entries,", ARCHIVE.stat().st_size, "bytes")
    print(sums)


if __name__ == "__main__":
    assert sys.argv[1:] in ([], ["--check"])
    run("--check" in sys.argv)
