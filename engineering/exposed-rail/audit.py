"""Compare native exports against local, digest-locked assembly references."""

import argparse
import csv
import gzip
import json
from collections import Counter
from hashlib import sha256
from pathlib import Path

import numpy as np


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def measure(triangles):
    a, b, c = triangles.transpose(1, 0, 2)
    volume = abs(np.einsum("ij,ij->", a, np.cross(b, c))) / 6
    points = triangles.reshape(-1, 3)
    return np.stack((points.min(axis=0), points.max(axis=0))), volume


def stl(data):
    count = int.from_bytes(data[80:84], "little")
    check(len(data) == 84 + 50 * count, "invalid binary STL")
    records = np.frombuffer(
        data, dtype=[("normal", "<3f"), ("points", "<9f"), ("attr", "<u2")], offset=84
    )
    return records["points"].astype(float).reshape(-1, 3, 3)


def load_fittings(folder):
    manifest = json.loads((folder / "manifest.json").read_text())
    templates = {}
    for item in manifest["templates"]:
        key = item["part"]
        for ext in (".stl", ".step"):
            name = key + ext
            raw = (folder / "fittings" / name).read_bytes()
            check(sha256(raw).hexdigest() == item["files"][name], name)
            if ext == ".stl":
                templates[key] = stl(raw)
    placements = {(r["model"], r["part"]): r for r in manifest["placements"]}
    check(
        len(templates) == 8 and len(placements) == len(manifest["placements"]) == 652,
        "fittings",
    )
    return placements, templates


def inventory(model, assembly, parts, shared, counts, fittings, templates):
    for name, row in assembly.items():
        kind, depth = row[1], int(row[2])
        digest = sha256(json.dumps(row, separators=(",", ":")).encode()).hexdigest()
        owner = "10box-common" if shared and ("10box-common", name) in parts else model
        native = f"{owner}/{name}.step" if (owner, name) in parts else ""
        role = "assembly" if native else "reference-only"
        transform = np.eye(4) if native else None
        if (model, name) in fittings:
            record = fittings.pop((model, name))
            check(not native and kind != "polymer" and record["lid_mm"] == depth, name)
            key = record["template"]
            transform = np.asarray(record["local_to_assembly_mm"])
            rotation = transform[:3, :3]
            check(
                np.allclose(rotation.T @ rotation, np.eye(3))
                and np.isclose(np.linalg.det(rotation), 1),
                name,
            )
            positioned = templates[key] @ rotation.T + transform[:3, 3]
            target = np.asarray(row[4], dtype=float).reshape(-1, 3)[
                np.asarray(row[5]).reshape(-1, 3)
            ]
            bounds, volume = measure(positioned)
            box, nominal = measure(target)
            # Coarser radial segments in retained reference fasteners.
            check(
                abs(bounds - box).max() < 0.025 and abs(volume - nominal) < 1.5,
                (name, abs(bounds - box).max(), abs(volume - nominal)),
            )
            native = f"aux/fittings/{key}.step"
            role = "local-template"
        if kind == "polymer":
            vertices = np.asarray(row[4]).reshape(-1, 3)
            extent = np.ptp(vertices, axis=0)
            axis = int(np.argmin(extent))
            spans = np.sort(extent)
            center = (vertices.max(axis=0) + vertices.min(axis=0)) / 2
            # The template runs from X=0 to X=1. Cyclic axis permutations preserve handedness.
            transform = np.eye(4)
            transform[:3, :3] = np.roll(np.eye(3), axis, axis=0)
            transform[:3, 3] = center - transform[:3, 0] * 0.5
            local = (vertices - transform[:3, 3]) @ transform[:3, :3]
            radii = np.linalg.norm(local[:, 1:], axis=1)
            diameter = round(spans[-1])
            check(
                diameter in (12, 15)
                and np.allclose(spans, [1, diameter, diameter], atol=0.01),
                name,
            )
            check(not depth or diameter == 15, name)
            check(
                abs(radii.min() - 2.75) < 0.001
                and abs(radii.max() - diameter / 2) < 0.001,
                name,
            )
            counts[model, depth, diameter] += 1
            native = f"resin/washer-{diameter}.step"
            role = "local-template"
            kind = f"resin-OD{diameter}-ID5.5-T1"
        yield (
            model,
            depth,
            name,
            kind,
            role,
            native,
            digest,
            json.dumps(transform.tolist(), separators=(",", ":"))
            if transform is not None
            else "",
        )


def run(directory, reference, inventory_file=None, aux=False):
    fittings, templates = load_fittings(directory / "aux") if aux else ({}, {})
    refs = json.loads(Path(__file__).with_name("references.json").read_text())
    manifest = json.loads((directory / "manifest.json").read_text())
    parts = {}
    for record in manifest["parts"]:
        model, name = record["model"], record["part"]
        check((model, name) not in parts, (model, name))
        for file, digest in record["files"].items():
            raw = (directory / model / file).read_bytes()
            check(sha256(raw).hexdigest() == digest, file)
            if file == name + ".stl":
                parts[model, name] = measure(stl(raw))
    check(len(parts) == 233, len(parts))
    compared = []
    common = {}
    items = []
    counts = Counter()
    for i, ref in enumerate(refs):
        model = ref["model"]
        raw = (reference / f"{i}.gz").read_bytes()
        check(sha256(raw).hexdigest() == ref["digest"], model)
        rows = json.loads(gzip.decompress(raw))
        assembly = {row[0]: row for row in rows}
        check(len(rows) == len(assembly), model)
        shared = model in ("10box-metal", "tenbox-v2")
        items.extend(
            inventory(model, assembly, parts, shared, counts, fittings, templates)
        )
        check(counts[model, 0, 12] == (8, 8, 0, 2, 4, 4, 8, 0)[i], model)
        if shared:
            stand = {n: r[4:] for n, r in assembly.items() if n.startswith("stand-")}
            check(len(stand) == 4 and stand == common.setdefault("stand", stand), model)
            for depth in (30, 50):
                lid = {n: r[4:] for n, r in assembly.items() if r[2] == depth}
                check(
                    len(lid) == 77 and lid == common.setdefault(depth, lid),
                    (model, depth),
                )
        for (owner, name), (box, volume) in parts.items():
            if owner != model and not (shared and owner == "10box-common"):
                continue
            points, indices = assembly[name][4:6]
            triangles = np.asarray(points, dtype=float).reshape(-1, 3)[
                np.asarray(indices).reshape(-1, 3)
            ]
            target, nominal = measure(triangles)
            deviation = abs(target - box).max()
            delta = abs(volume - nominal)
            # Tessellation comparison only. Equal bounds and volumes do not prove equal solids.
            check(deviation < 0.001 and delta < 1, (model, name, deviation, delta))
            compared.append((deviation, delta))
    check(not fittings, "unmatched fittings")
    check(len(compared) == 245, len(compared))
    check(len(items) == 2779, len(items))
    for depth, total in ((0, 206), (30, 136), (50, 136)):
        check(sum(counts[ref["model"], depth, 15] for ref in refs) == total, depth)
    if inventory_file:
        with inventory_file.open("x", newline="", encoding="utf-8") as stream:
            output = csv.writer(stream)
            output.writerow(
                (
                    "model",
                    "lid_mm",
                    "id",
                    "kind",
                    "coordinates",
                    "step",
                    "reference_sha256",
                    "local_to_assembly_mm",
                )
            )
            output.writerows(items)
    print(
        "placements",
        len(compared),
        "maximum absolute bounds (mm) and volume (mm³) differences",
        np.max(compared, axis=0),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("reference", type=Path)
    parser.add_argument("--inventory", type=Path)
    parser.add_argument("--aux", action="store_true")
    args = parser.parse_args()
    run(args.directory, args.reference, args.inventory, args.aux)
