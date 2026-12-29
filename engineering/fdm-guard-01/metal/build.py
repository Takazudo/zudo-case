"""Regenerate and compare FDM-GUARD-01 metal study artifacts from locked STEP packages."""

import argparse
import importlib.metadata
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

if not __debug__:
    raise RuntimeError("Run with normal Python checks enabled")
HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE.parents[1] / "exposed-rail"))
from audit import check

from analysis import coverage, masks
from catalog import viewer_fields
from draw import drawings
from mesh import digest, export, points, pose, write_json
from shape import FACES, Face
from source import LOCK, OUTPUT, Source
from validate import bore_and_slide, collisions, indexes, travel


def build_model(args):
    try:
        return generate_model(args)
    except Exception as error:
        print(args[0], repr(error), flush=True)
        raise


def generate_model(args):
    model, root = args
    print(model, "start", flush=True)
    folder = root / model
    folder.mkdir()
    with TemporaryDirectory() as tmp:
        src = Source(model, Path(tmp))
        frames = {}
        parts = []
        meshes = []
        whole = {}
        for name in FACES:
            f = Face(model, name)
            shape = f.build()
            fit = pose(f, points(f.world(shape)))[1]
            whole[name] = fit
            split = min(fit["marginPerSideMm"]) < 0
            check(split == (not f.side and "84" in model), fit)
            reason = (
                "外ブリム各3 mm込みで全回転候補が300×320 mmを超過。X=0で内段付き分割。"
                if split
                else None
            )
            for i, piece in enumerate(f.divide(shape, 0) if split else [shape]):
                key = name + ("-" + "AB"[i] if split else "")
                axes = [
                    [u, v] for u, v, *_ in f.tabs() if not split or (u > 0) == bool(i)
                ]
                check(
                    len(axes) >= 2 and (not split or min(abs(u) for u, v in axes) > 17),
                    key,
                )
                solid, tri, part = export(folder, key, f, f.world(piece), reason, axes)
                frames[key] = solid
                parts.append(part)
                meshes.append((key, "guard", "body", part["explode"], tri))
            for i, (u, v, solid) in enumerate(f.pads()):
                key = f"{name}-pad-{i + 1}"
                solid, tri, part = export(folder, key, f, solid, None, [[u, v]])
                frames[key] = solid
                part.update(
                    role="bearing", explode=(-f.normal[[0, 2, 1]] * [1, 1, -1]).tolist()
                )
                parts.append(part)
                meshes.append((key, "bearing", "body", part["explode"], tri))
        print(model, "STEP / STL", flush=True)
        old = [points(src.solid(n)) for n in src.old]
        new = [r[-1] for r in meshes]
        lids = [[src.mesh[n] for n in src.rows if src.depth[n] == d] for d in (30, 50)]
        cover = coverage(src, new)
        check(
            cover["topExposedMm2"] == 0
            and not any(p["exposedMm2"] for p in cover["bottom"]),
            cover,
        )
        results, contours, tabs, diffs = masks(src, old, new, lids)
        check(max(t["xorMm2"] for t in tabs) < 0.02, tabs)
        drawings(src, folder, old, new, contours)
        motion = travel(src, frames, new)
        src.scenes(folder, meshes)
        print(model, "projection / scenes", flush=True)
        holes, small, candidates = indexes(src, frames)
        channels = bore_and_slide(src, frames, holes)
        interference = collisions(src, frames)
        audit = {
            "channels": channels,
            "sourceSha256": src.hashes,
            "holes": holes,
            "small": small,
            "tabs": tabs,
            "outlineXorMm2": diffs,
            "wholeFaceFit": whole,
            "coverage": cover,
            "motion": motion,
            "collision": interference,
        }
        write_json(folder / "checks.json", audit)
        rows = []
        for depth, lift in zip((30, 50), motion["lids"]):
            counts = [
                sum(
                    (r["role"] == "ねじ" or r["role"].startswith("ねじ軸"))
                    and int(r["lid_mm"]) == d
                    for r in src.rows.values()
                )
                for d in (0, depth)
            ]
            before, after = [
                dict(
                    r[depth],
                    guardCount=num,
                    bearingCount=0
                    if not i
                    else sum(p["role"] == "bearing" for p in parts),
                    holeCount=len(holes),
                    screwCount=sum(counts),
                    bodyScrewCount=counts[0],
                    lidScrewCount=counts[1],
                    guardHoleCount=sum(h["guardHole"] for h in holes),
                    candidates=candidates if i else [],
                )
                for i, (r, num) in enumerate(
                    zip(results, [len(old), sum(p["role"] == "guard" for p in parts)])
                )
            ]
            check(
                all(
                    a["visiblePct"] > b["visiblePct"]
                    for a, b in zip(after["panels"], before["panels"])
                ),
                model,
            )
            views = {
                v: f"{model}/{v}.svg" for v in ["top", "bottom", "corner", "overlay"]
            }
            for v in ("before", "after"):
                views[v] = f"{model}/{v}-{depth}.json"
                views[v + "Body"] = f"{model}/{v}-0.json"
            checks = dict(
                report=model + "/checks.json",
                coverage=cover,
                smallWashers=len(small),
                minWasherGapMm=min(s["washerMm"] for s in small),
                maxTabXorMm2=max(s["xorMm2"] for s in tabs),
                minToolGapMm=min(s["toolGapMm"] for s in holes),
                railSweepMm=motion["railVerticalSweepMm"],
                spacers8mm=motion["spacers8mm"],
                newIntersections=interference["newIntersections"],
                **lift,
            )
            rows.append(
                {
                    "key": "metal/" + model,
                    "sourceRevision": src.info["revision"],
                    "sourceSha256": src.download["sha256"],
                    "lidMm": depth,
                    "status": "study",
                    "before": before,
                    "after": after,
                    "views": views,
                    "parts": parts,
                    "checks": checks,
                    "limitations": [
                        "公称CADのみ。造形・工具・着脱・反り・輸送・耐衝撃は現物未確認。",
                        "上段内耳・段の裏側はサポート除去を要確認。",
                        "板穴は本体のみ。ねじ数には選択した蓋とレール端を含む。",
                    ],
                }
            )
        print(
            model,
            before["visiblePct"],
            after["visiblePct"],
            "%",
            len(parts),
            "parts",
            flush=True,
        )
        return rows


def hashes(root):
    return {
        p.relative_to(root).as_posix(): digest(p.read_bytes())
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


def generate(root, jobs):
    # Start the model with the largest STEP import first, preserving registry order.
    order = sorted(LOCK["models"], key=lambda model: model != "7u84-metal")
    with ProcessPoolExecutor(max_workers=jobs) as pool:
        by_model = dict(
            zip(
                order,
                pool.map(build_model, [(model, root) for model in order]),
                strict=True,
            )
        )
    cases = [row for model in LOCK["models"] for row in by_model[model]]
    check(
        len(cases) == 12 and sum(c["checks"]["smallWashers"] for c in cases[::2]) == 34,
        "totals",
    )
    library = {}
    for case in cases:
        for part in case["parts"]:
            for field, sha in [("step", "stepSha256"), ("stl", "sha256")]:
                path = part[field]
                common = library.setdefault(part[sha], path)
                if common != path:
                    (root / path).unlink(missing_ok=True)
                    part[field] = common
    viewer_fields(root, cases)
    write_json(
        root / "manifest.json",
        {
            "revision": "FDM-GUARD-01",
            "units": "mm",
            "production_approved": False,
            "physical_validation": False,
            "slicer_validation": False,
            "sourceCommit": LOCK["base"],
            "cases": cases,
        },
    )
    (root / "SHA256SUMS").write_text(
        "".join(f"{sha}  {name}\n" for name, sha in hashes(root).items())
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="regenerate into an isolated directory and verify every byte",
    )
    parser.add_argument("--jobs", type=int, default=min(3, os.cpu_count() or 1))
    args = parser.parse_args()
    check(sys.version_info[:2] == (3, 12), "requires Python 3.12")
    for line in (
        (HERE.parents[1] / "metal-r03/requirements.txt").read_text().splitlines()
    ):
        if "==" in line:
            package, pin = line.split("==")
            check(importlib.metadata.version(package) == pin, line)
    with TemporaryDirectory() as directory:
        staging = Path(directory)
        generate(staging, args.jobs)
        built = hashes(staging)
        if args.check:
            existing = hashes(OUTPUT)
            delta = [
                k
                for k in built.keys() | existing.keys()
                if built.get(k) != existing.get(k)
            ]
            check(not delta, sorted(delta))
        else:
            shutil.copytree(staging, OUTPUT, dirs_exist_ok=True)
        print("PASS", len(built), "files, 12 cases, 34 small washers")


if __name__ == "__main__":
    main()
