"""Read back delivered solids, independent of sheet and guard constructors."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq
from OCP.gp import gp_Trsf

from assemble import HERE, assets, check, matrix, read_rows, sha
from verify import stacks

# Half spans, original seat, end joint, module face.
CASES = {
    "7u40-metal": (114.7, 167, 65, 59.5, 76.5),
    "7u60-metal": (165.2, 167, 65, 59.5, 76.5),
    "7u84-metal": (228.7, 167, 80, 80, 87.005),
    "3u60-metal": (165.2, 77, 80, 56.1, 91.4),
    "3u84-metal": (228.7, 77, 80, 80, 86.970),
    "10box-metal": (165.2, 147, 80, 56, 90.131),
}


def placed(root, row):
    tr = gp_Trsf()
    tr.SetValues(*matrix(row).ravel())
    shape = cq.importers.importStep(str(root / row["step"])).val()
    check(shape.isValid() and len(shape.Solids()) == 1, row["part"])
    return shape.moved(cq.Location(tr))


def missing(parts, side, sign, wall, lo, hi, seat, stepped):
    # Subtract every real part from a continuous, rectangular outer skin.
    # Tenbox has a 4 mm skirt and 1 mm cap. All others have 5 + 1.
    n = 0 if stepped else 0.1
    h = 5 if stepped else 6
    a, b = sorted([sign * (wall + n), sign * (wall + 3.1)])
    start = (a, lo, seat - h) if side else (lo, a, seat - h)
    size = (b - a, hi - lo, h) if side else (hi - lo, b - a, h)
    band = cq.Solid.makeBox(*size, start)
    cap_lo, cap_hi = sorted([sign * (wall - 2.6), sign * (wall + n)])
    loc = (cap_lo, lo, seat - 1) if side else (lo, cap_lo, seat - 1)
    extent = (cap_hi - cap_lo, hi - lo, 1) if side else (hi - lo, cap_hi - cap_lo, 1)
    cap = cq.Solid.makeBox(*extent, loc)
    for shape in parts.values():
        if band.Solids():
            band = band.cut(shape)
        if cap.Solids():
            cap = cap.cut(shape)
    return band.Volume() + cap.Volume()


def audit(root, model, rows, nuts, temp):
    repo = HERE.parents[1]
    info = json.loads((repo / "project/exposed-rail-01.json").read_bytes())
    package = info["models"][model]["download"]
    path = repo / ("public" + package["path"])
    check(sha(path) == package["sha256"], model)
    x, y, old, j, panel = CASES[model]
    stepped = model == "10box-metal"
    seat = old if stepped else old + 1.5
    with ZipFile(path) as archive:
        for row in rows.values():
            if row["role"] == "ガード":
                archive.extract(row["step"], temp)
        check(
            archive.read(model + "/holes.csv")
            == (root / model / "holes.csv").read_bytes(),
            model,
        )
    before, after = [
        {k: placed(folder, r) for k, r in rows.items() if r["role"] == "ガード"}
        for folder in (temp, root)
    ]
    runs = []
    for side, wall, half in [(True, x, y), (False, y, x)]:
        if stepped:
            end = 141 if side else 159
            spans = [(-end, end)]
        else:
            # The 20 mm half laps cross a different nominal section.
            centers = ([0] if y == 77 else [-95, 0, 95]) if side else [-j, j]
            spans = list(
                zip(
                    [-half + 5] + [c + 10 for c in centers],
                    [c - 10 for c in centers] + [half - 5],
                )
            )
        for sign in (-1, 1):
            face = ("left", "right") if side else ("front", "back")
            label = face[int(sign > 0)]
            sheet = placed(root, rows["panel-" + label])
            check(abs(sheet.BoundingBox().zmax - seat + 1) < 1e-5, label)
            for lo, hi in spans:
                loss = missing(after, side, sign, wall, lo, hi, seat, stepped)
                check(abs(loss) < 1e-6, (model, label, lo, hi, loss))
                runs.append([label, lo, hi, loss])
    sites = []
    guards = cq.Compound.makeCompound(list(after.values()))
    for key, row in rows.items():
        if row["step"] != "resin/washer-12.step":
            continue
        px, u, z = matrix(row)[:, 3]
        sign = 1 if px > 0 else -1
        origin = (float(px), float(u), float(z))
        outer = cq.Solid.makeCylinder(6, 1, origin, (1, 0, 0))
        tool = cq.Solid.makeCylinder(6, 25, (px + int(sign > 0), u, z), (sign, 0, 0))
        nut = placed(root, rows[nuts[model, key]])
        gap = outer.distance(guards)
        tool_gap = tool.distance(guards)
        nut_gap = nut.distance(guards)
        check(
            gap >= 1 and tool_gap > 0 and nut_gap > 0,
            (model, key, gap, tool_gap, nut_gap),
        )
        loss = missing(before, True, sign, x, u - 1, u + 1, old, stepped)
        check(abs(loss - (0 if stepped else 9)) < 1e-5, (key, loss))
        sites.append(
            dict(
                part=key,
                origin=origin,
                washer_mm=gap,
                nut_mm=nut_gap,
                tool_mm=tool_gap,
                previous_missing_mm3=loss,
            )
        )
    check(len(sites) == (2 if stepped else 4 if y == 77 else 8), model)
    if not stepped:
        for depth in (30, 50):
            for k, row in rows.items():
                if k.startswith(f"{depth}-lid-edge-"):
                    edge = placed(root, row)
                    check(abs(edge.BoundingBox().zmin - seat + 7.5) < 1e-5, k)
                    check(
                        edge.distance(guards) < 1e-6
                        and edge.intersect(guards).Volume() < 1e-6,
                        k,
                    )
                if k.startswith((f"{depth}-lid-top-", f"{depth}-lid-pair-")):
                    check(
                        abs(placed(root, row).BoundingBox().zmin - depth - panel)
                        < 1e-5,
                        k,
                    )
    print(model, len(runs), min(s["washer_mm"] for s in sites), flush=True)
    return dict(seat=seat, runs=runs, sites=sites)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    inventory = read_rows(HERE / "placements.csv")
    assets(args.root, inventory)
    nuts = {(m, w): n for m, d, w, n, *_ in stacks(inventory) if d == "0"}
    with TemporaryDirectory() as directory:
        results = {
            m: audit(
                args.root,
                m,
                {r["part"]: r for r in inventory if r["model"] == m},
                nuts,
                Path(directory),
            )
            for m in CASES
        }
    args.out.write_text(json.dumps(results, indent=2) + "\n")
