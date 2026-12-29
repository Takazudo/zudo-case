"""Locked data only. Never invoke the historical package writers."""

import csv
import io
import json
from collections import Counter
from functools import cache
from pathlib import Path
from zipfile import ZipFile

import cadquery as cq
import numpy as np
from assemble import matrix, read_rows
from audit import check, stl
from OCP.gp import gp_Trsf
from verify import check_common, stacks

from mesh import digest, glb, write_json

ROOT = Path(__file__).resolve().parents[3]
PROJECT = ROOT / "project/fdm-guard-01/metal"
OUTPUT = ROOT / "public/downloads/studies/fdm-guard-01/metal"
LOCK = json.loads((PROJECT / "inputs.json").read_text())
TABLE = ROOT / "engineering/exposed-rail/placements.csv"
REGISTRY = json.loads((ROOT / "project/exposed-rail.json").read_text())["models"]


def csvrows(data):
    return list(csv.DictReader(io.StringIO(data.decode())))


@cache
def inventory():
    check(digest(TABLE.read_bytes()) == LOCK["placements"], "placement digest")
    rows = read_rows(TABLE)
    check_common(rows)
    return rows, stacks(rows)


def category(r):
    if r["step"] == "resin/washer-12.step":
        return "small"
    if r["group"] in ("guide", "feet"):
        return "base"
    if r["group"] in ("lidEdges", "lidRoof", "splice"):
        return "lid"
    return {
        "ガード": "guard",
        "アルミ板": "sheet",
        "レール・ストリップ": "rail",
        "基板": "pcb",
        "樹脂外座金": "washer",
    }.get(r["role"], "hardware")


class Source:
    def __init__(self, model, tmp):
        self.tmp = tmp
        self.id = model
        self.info = REGISTRY[model]
        self.download = self.info["download"]
        self.solids = {}
        self.mesh = {}
        self.rows = {}
        self.files = {}
        self.master = {}
        self.depth = {}
        rows, axes = inventory()
        self.axes = {w: (nut, bolt, e) for m, d, w, nut, bolt, e in axes if m == model}
        selected = json.loads((ROOT / "project/current-selection.json").read_text())[
            "selections"
        ]
        check(
            any(
                r["project"] == "metal-case"
                and r["registry"]["key"] == "models." + model
                and r["revision"]
                == self.info["revision"]
                == LOCK["models"][model]["revision"]
                for r in selected
            ),
            model,
        )
        path = ROOT / ("public" + self.download["path"])
        check(
            digest(path.read_bytes())
            == self.download["sha256"]
            == LOCK["models"][model]["sha256"],
            model,
        )
        with ZipFile(path) as z:
            table = z.read("BOM.csv")
            bom = csvrows(table)
            check(bom == [r for r in rows if r["model"] == model], model)
            holes = z.read(model + "/holes.csv")
            self.holes = csvrows(holes)
            counts = z.read("quantities.csv")
            check(
                Counter((r["lid_mm"], r["role"], r["step"]) for r in bom)
                == {
                    (r["lid_mm"], r["role"], r["step"]): int(r["quantity"])
                    for r in csvrows(counts)
                },
                "quantities",
            )
            self.hashes = {
                "BOM.csv": digest(table),
                "holes.csv": digest(holes),
                "quantities.csv": digest(counts),
            }
            for r in bom:
                name = r["part"]
                key = r["step"]
                if key not in self.files:
                    native = z.read(key)
                    raw = z.read(key[:-5] + ".stl")
                    check(
                        digest(native) == r["step_sha256"]
                        and digest(raw) == r["stl_sha256"],
                        key,
                    )
                    self.files[key] = native
                    self.hashes[key] = digest(native)
                    self.master[key] = stl(raw)
                pose = matrix(r)
                self.rows[name] = r
                self.mesh[name] = self.master[key] @ pose[:, :3].T + pose[:, 3]
                self.depth[name] = int(r["lid_mm"])
        self.old = [n for n, r in self.rows.items() if r["role"] == "ガード"]

    def solid(self, name):
        r = self.rows[name]
        path = r["step"]
        if path not in self.solids:
            target = self.tmp / "master.step"
            target.write_bytes(self.files[path])
            s = cq.importers.importStep(str(target)).val()
            check(s.isValid() and len(s.Solids()) == 1, path)
            self.solids[path] = s
        tr = gp_Trsf()
        tr.SetValues(*matrix(r).ravel())
        return self.solids[path].moved(cq.Location(tr))

    def scenes(self, folder, guards):
        groups = {"body": [], "before": [], "after": guards, "lid30": [], "lid50": []}
        for n, r in self.rows.items():
            role = category(r)
            depth = self.depth[n]
            group = "lid" if depth else "body"
            layer = (
                "lid" + str(depth) if depth else "before" if n in self.old else "body"
            )
            tri = self.mesh[n]
            center = tri.reshape(-1, 3).mean(0)
            if depth or role in ("pcb", "rail"):
                d = [0, 1, 0]
            elif role == "base" or "floor" in n:
                d = [0, -1, 0]
            else:
                vec = center[[0, 2, 1]] * [1, 0, -1]
                d = (vec / max(1, np.linalg.norm(vec))).round(5).tolist()
            groups[layer].append(
                (n, role, group, d, self.master[r["step"]], r["step"], matrix(r))
            )
        files = {
            k: dict(glb(folder / (k + ".glb"), v), group=k) for k, v in groups.items()
        }
        for depth in (0, 30, 50):
            for version in ("before", "after"):
                data = {
                    "key": "metal/" + self.id,
                    "lidMm": depth,
                    "units": "m",
                    "up": "Y",
                    "version": version,
                    "sources": [
                        files[k]
                        for k in ["body", version]
                        + (["lid" + str(depth)] if depth else [])
                    ],
                }
                write_json(folder / f"{version}-{depth}.json", data)
