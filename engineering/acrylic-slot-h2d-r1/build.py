"""Rebuild from the public R1 CAD archives. No viewer meshes or print code."""

import argparse
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

from sheets import compact, digest, export, save

CAD = {
    "10box-v2": "6b9f3a340524c7110db30d8f224d5b1c097d3ee8c20353bcb8a98e5fa728e9c9",
    "7u40hp-v2": "f4b939ac424d996449616b06da6bfe904ce8741ed8578f52540470acbceed596",
}
TOOL = {
    "scripts/zslice.py": "47f4ac5545a3873aaa8384b374bea49f763aced25eb8dc9d2bd48fd4d7d744e2",
    "scripts/geometry.py": "241738b08efa59ef4d3de528e8506019614cf6d330574fbfff9b361ee068c557",
    "scripts/project.py": "2aa3c7bebb14d4e01e94bf5c80fb9160879b229c5b99e0463846e32423fcd789",
    "scripts/studio.py": "d2a37866d747cc69d920a4ba0a4fa627d5dcf349ac8ee0f7d46685324e91d5af",
    "assets/h2d.json": "16b2ece3f819bd41f4c3a58d4b0c7b7a29e526c68e0d663249405c7a4899702f",
    "fixtures/parts.json": "908f7bb24213f206f00505ce187c0bf3b0c8c977967ba601d6c1675118d05fc1",
    "fixtures/tile.json": "6ad51e627552103deaeebcb978e50bd2902d59ec018b0c417f754a9095560a64",
}


def prepare(cad, tool, work):
    assert sys.version_info[:3] == (3, 12, 14)
    for path, expected in TOOL.items():
        assert digest(tool / path) == expected, path
    work.mkdir(parents=True, exist_ok=False)
    for name, expected in CAD.items():
        path = cad / (name + "-cad.zip")
        assert digest(path) == expected, path
        with zipfile.ZipFile(path) as archive:
            assert archive.testzip() is None
            prefix = name + "/"
            manifest = archive.read(prefix + "SHA256SUMS").decode().splitlines()
            hashes = {prefix + line[66:].removeprefix("./"): line[:64] for line in manifest}
            assert len(hashes) + 1 == len(archive.namelist()) and len(hashes) in (29, 30)
            for key, h in hashes.items():
                assert hashlib.sha256(archive.read(key)).hexdigest() == h
            # Only exact digest-pinned ordinary generators, never metadata commands.
            for file in (
                "source/design.py",
                "source/plates.py",
                "profiles.json",
                "checks.json",
                "sheets.csv",
            ):
                archive.extract(prefix + file, work)
    source = work / "10box-v2/source"
    for module in ["design.py", "plates.py"]:
        assert digest(source / module) == digest(work / "7u40hp-v2/source" / module)
    sys.path[:0] = [str(source), str(tool / "scripts")]


def inputs(work):
    import design
    import geometry

    rebuilt = work / "rebuilt"
    folder = work / "input"
    folder.mkdir()
    items, records, checks = [], [], {}
    for name in CAD:
        design.build(name == "10box-v2", rebuilt / name)
        for file in ("profiles.json", "checks.json", "sheets.csv"):
            assert digest(work / name / file) == digest(rebuilt / name / file), file
        panels = json.loads((rebuilt / name / "profiles.json").read_bytes())
        checks[name] = json.loads((rebuilt / name / "checks.json").read_bytes())
        parents, parts = export(name, panels, folder, design, geometry)
        records.extend(parents)
        items.extend(parts)
    assert len(records) == 39 and len(items) == 46 and sum(bool(r["seam"]) for r in records) == 7
    compact(items)
    save(folder / "parts.json", {"units": "mm", "items": items}, 2)
    save(
        work / "geometry.json",
        {
            "production_approved": False,
            "physical_validation": False,
            "price_jpy": None,
            "units": "mm",
            "cad_sha256": CAD,
            "checks": checks,
            "sheets": records,
        },
        2,
    )


def generate(work, tool, studio, fixture=False):
    src = tool / "fixtures/parts.json" if fixture else work / "input/parts.json"
    out = work / ("fixture" if fixture else "output")
    flags = ["--studio", studio] if studio else []

    def cli(*args):
        result = subprocess.check_output([sys.executable, "-B", tool / "scripts/zslice.py", *args])
        return json.loads(result)

    first = cli("build", "--manifest", src, "--out", out, *flags)
    index = cli("verify-set", "--manifest", src, "--index", out / "index.json")
    if fixture:
        assert (index["objects"], index["plates"]) == (5, 4)
        assert (
            digest(out / "Example.3mf")
            == "0e82d70938802531ba77cb1f73017916175822543a689c4cc44369a991d8cde5"
        )
    else:
        assert index["objects"] == 46 and len(index["files"]) == 2
    for project in sorted(out.glob("*.3mf")):
        again = cli("verify", "--project", project, *flags)
        assert again["sha256"] == first[project.stem]["sha256"]
        assert again["studio"]["status"] == first[project.stem]["studio"]["status"]
        save(work / (project.stem + ".verify.json"), again, 2)
    print(index, flush=True)


def main():
    parser = argparse.ArgumentParser()
    for key in ("cad", "tool", "work", "studio"):
        parser.add_argument("--" + key, type=lambda s: Path(s).resolve(), required=key != "studio")
    args = parser.parse_args()
    prepare(args.cad, args.tool, args.work)
    generate(args.work, args.tool, args.studio, fixture=True)
    inputs(args.work)
    generate(args.work, args.tool, args.studio)


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Assertions must be enabled")
    main()
