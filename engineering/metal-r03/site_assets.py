"""Stage the candidate downloads, viewer and summary for zudo-case.

Run package.py first. Supply a fresh staging directory outside this design tree.
No reference input, other case, illustration or repository registry is edited.
"""

import argparse
import hashlib
import json
import shutil
import zipfile
from pathlib import Path

from package import HERE, MANIFEST, OUT, digest, get_outputs, sources, table

ROOT = "/downloads/candidate/metal-r03"
VIEWER = "/previews/metal-r03.html"
MODELS = (
    ("10box-metal", "10box", "10BOX-metal", 3),
    ("7u60-metal", "7u60", "7U 60HP", 6),
    ("3u84-metal", "3u84", "3U 84HP", 2),
    ("7u84-metal", "7u84", "7U 84HP", 6),
)


def write_model(target, files, expected):
    hashes = {name: expected[name] for name in sorted(files)}
    checksum = "".join(f"{h}  {name}\n" for name, h in hashes.items()).encode()
    with zipfile.ZipFile(target, "x") as archive:
        for name in [*hashes, "SHA256SUMS"]:
            info = zipfile.ZipInfo(name, date_time=(2026, 12, 27, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            data = checksum if name == "SHA256SUMS" else files[name].read_bytes()
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    with zipfile.ZipFile(target) as archive:
        assert archive.testzip() is None and archive.read("SHA256SUMS") == checksum
        for name, h in hashes.items():
            assert hashlib.sha256(archive.read(name)).hexdigest() == h, name
    print(target.name, target.stat().st_size, "bytes")


def stage(dest):
    if not __debug__:
        raise SystemExit("Run without Python optimization.")
    if dest.exists() or dest.is_relative_to(HERE):
        raise SystemExit("Use a fresh directory outside engineering/metal-r03.")
    manifest = json.loads(MANIFEST.read_text())
    expected = manifest["entries_sha256"]
    files = get_outputs()
    files["README.md"] = HERE / "README.md"
    assert sources() == manifest["input_sha256"]
    for name, path in files.items():
        assert digest(path) == expected[name], name
    for name, h in expected.items():
        if name.startswith("source/"):
            assert digest(HERE / Path(name).name) == h, name
        else:
            assert name in files, name

    public = dest / "public"
    downloads = public / ROOT[1:]
    downloads.mkdir(parents=True)
    preview = public / VIEWER[1:]
    preview.parent.mkdir(parents=True)
    shutil.copyfile(files["zudo-case-metal-r03.html"], preview)
    for name, path in files.items():
        if "/" not in name and name != "README.md" and path.suffix != ".html":
            shutil.copyfile(path, downloads / name)
    data = {
        "revision": "METAL-R03",
        "units": "mm",
        "production_approved": False,
        "physical_validation": False,
        "price_jpy": None,
        "preview": {"path": VIEWER, "sha256": digest(preview)},
        "print_limit": manifest["print_limit"],
        "models": {},
    }
    audit = json.loads(files["print-audit.json"].read_text())
    for name, fragment, title, qty in MODELS:
        checks = json.loads((OUT / name / "checks.json").read_text())
        cols = checks["datum"]
        stats = checks["counts"]
        parts = {k: v for k, v in files.items() if k.startswith(name + "/") or k == "README.md"}
        path = downloads / (name + ".zip")
        write_model(path, parts, expected)
        rails = (
            {"profile": "Gie-Tec 125013 0432", "strip": "138049 0000", "strip_mm": 426.7}
            if "84" in name
            else {
                "profile": "10BOX-v2 (2 single + 1 double)" if fragment == "10box" else "ZUDO nuts-v2 single"
            }
        )
        data["models"][name] = {
            "title": title,
            "preview_fragment": fragment,
            "download": {"path": f"{ROOT}/{path.name}", "bytes": path.stat().st_size, "sha256": digest(path)},
            "rail": {
                **rails,
                "quantity": qty,
                "stock_mm": cols["rail_stock_length_mm"],
                "cut_mm": cols["rail_cut_mm"],
            },
            "side_stack_mm": cols["side_stack_mm"],
            "metal_mm": cols["metal_mm"],
            "metal_plates_including_lid": stats["metal"],
            "pa12_body": stats["nylon"] - 8,
            "pa12_lid": 8,
            "floor_brackets": stats["bracket"],
            "plate_holes": sum(checks["features"].values()),
            "vents": 0,
            "print_audit": audit["models"][name]["summary"],
            "stand_home": cols.get("home_stand_qty", {}),
            "assembly_solids": checks["components"],
        }
        if fragment == "10box":
            assert sum(int(row["qty"]) for row in table(OUT / name / "stand-home/quantities.csv")) == 4
    for path in public.rglob("*"):
        if path.is_file():
            assert path.stat().st_size < 25 * 1024**2, path
    (dest / "project").mkdir()
    (dest / "project/metal-r03.json").write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    stage(parser.parse_args().dest.resolve())
