"""Standalone published-file checks. No CAD installation, viewer or network required."""

import json
import math
import struct
import unittest
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree

BASE = Path(__file__).resolve().parents[1]
ROOT = BASE / "public/downloads/studies/fdm-guard-01/metal"


def data(name):
    return json.loads((ROOT / name).read_bytes())


def verified(name, digest):
    file = (ROOT / name).resolve()
    assert file.is_relative_to(ROOT) and file.stat().st_size < 25 * 1024**2
    raw = file.read_bytes()
    assert sha256(raw).hexdigest() == digest, name
    return raw


class Published(unittest.TestCase):
    def test_inventory(self):
        manifest = data("manifest.json")
        self.assertEqual(manifest["revision"], "FDM-GUARD-01")
        self.assertEqual(manifest["units"], "mm")
        for flag in ("production_approved", "physical_validation", "slicer_validation"):
            self.assertIs(manifest[flag], False)
        rows = manifest["cases"]
        self.assertEqual(len(rows), 12)
        registry = json.loads((BASE / "project/exposed-rail.json").read_bytes())[
            "models"
        ]
        expected = {
            ("metal/" + m, d)
            for m in registry
            if m.endswith("-metal")
            for d in (30, 50)
        }
        self.assertEqual({(r["key"], r["lidMm"]) for r in rows}, expected)
        totals = [0, 0, 0]
        for r in rows:
            model = r["key"].split("/")[1]
            with self.subTest(case=r["key"], lid=r["lidMm"]):
                ref = registry[model]
                self.assertEqual(ref["revision"], r["sourceRevision"])
                self.assertEqual(ref["download"]["sha256"], r["sourceSha256"])
                a, b = r["before"], r["after"]
                self.assertEqual(a["holeCount"], b["holeCount"])
                self.assertEqual(a["screwCount"], b["screwCount"])
                self.assertEqual(len(r["parts"]), b["guardCount"] + b["bearingCount"])
                self.assertEqual(b["guardCount"], 6 if "84" in model else 4)
                self.assertGreater(b["visiblePct"], a["visiblePct"])
                for old, new in zip(a["panels"], b["panels"], strict=True):
                    self.assertEqual(old["panelAreaMm2"], new["panelAreaMm2"])
                    self.assertGreater(new["visiblePct"], old["visiblePct"])
                for v in (a, b):
                    self.assertEqual(
                        len(v["floorPanels"]), 2 if model.startswith("10box") else 1
                    )
                    for item in v["floorPanels"]:
                        self.assertLess(item["coveredMm2"], item["panelAreaMm2"])
                        self.assertGreater(item["coveredMm2"], 0)
                self.assertEqual(
                    b["bearingCount"],
                    6 if model.startswith("10box") else 0 if "84" in model else 4,
                )
                self.assertEqual(
                    len(b["candidates"]),
                    6 if model == "7u40-metal" else 2 if model == "10box-metal" else 0,
                )
                c = r["checks"]
                self.assertGreaterEqual(c["minWasherGapMm"], 1)
                self.assertEqual(c["newIntersections"], 0)
                self.assertEqual(c["seatZ"], ref["wall_top_mm"])
                self.assertEqual(c["coverage"]["topExposedMm2"], 0)
                self.assertFalse(any(v["exposedMm2"] for v in c["coverage"]["bottom"]))
                report = data(c["report"])
                self.assertEqual(len(report["holes"]), a["holeCount"])
                if r["lidMm"] == 30:
                    totals[0] += len(report["small"])
                    totals[1] += len(report["holes"])
                    totals[2] += b["guardCount"]
                assembly_triangles = {}
                for v, path in r["views"].items():
                    if isinstance(path, dict):
                        self.assertEqual(path["upper"], r["views"]["top"])
                        self.assertEqual(path["lower"], r["views"]["bottom"])
                        descriptor = data(path["descriptor"])
                        self.assertEqual(
                            [item["glb"] for item in path["scene"]],
                            [item["path"] for item in descriptor["sources"]],
                        )
                        self.assertEqual(
                            [item["role"] for item in path["scene"]],
                            ["body", "guard", "lid"],
                        )
                        path = path["descriptor"]
                    if path.endswith(".svg"):
                        svg = ElementTree.parse(ROOT / path)
                        self.assertTrue(svg.findall(".//{*}path"))
                        continue
                    scene = data(path)
                    self.assertEqual(scene["key"], r["key"])
                    depth = 0 if v.endswith("Body") else r["lidMm"]
                    self.assertEqual(scene["lidMm"], depth)
                    self.assertEqual((scene["units"], scene["up"]), ("m", "Y"))
                    self.assertEqual(len(scene["sources"]), 3 if depth else 2)
                    nodes = []
                    for block in scene["sources"]:
                        raw = verified(block["path"], block["sha256"])
                        magic, version, size, n, tag = struct.unpack_from(
                            "<4sIII4s", raw
                        )
                        self.assertEqual(
                            (magic, version, size, tag), (b"glTF", 2, len(raw), b"JSON")
                        )
                        glb = json.loads(raw[20 : 20 + n])
                        self.assertEqual(
                            glb["buffers"][0]["byteLength"], len(raw) - 28 - n
                        )
                        self.assertEqual(len(glb["nodes"]), block["nodes"])
                        nodes.extend(glb["nodes"])
                        if block["group"] == "after" and not depth:

                            def read_array(index, fmt, glb=glb, n=n, raw=raw):
                                accessor = glb["accessors"][index]
                                view = glb["bufferViews"][accessor["bufferView"]]
                                start = 28 + n + view["byteOffset"]
                                end = start + view["byteLength"]
                                values = list(struct.iter_unpack(fmt, raw[start:end]))
                                self.assertEqual(len(values), accessor["count"])
                                return values

                            for node in glb["nodes"]:
                                data_mesh = glb["meshes"][node["mesh"]]["primitives"][0]
                                positions = read_array(
                                    data_mesh["attributes"]["POSITION"], "<3f"
                                )
                                indices = read_array(data_mesh["indices"], "<I")
                                assembly_triangles[node["name"]] = [
                                    positions[index] for (index,) in indices
                                ]
                    n = int(ref["placements"]["0"]) + (
                        ref["placements"][str(depth)] if depth else 0
                    )
                    self.assertEqual(
                        len(nodes),
                        n
                        + (
                            len(r["parts"]) - a["guardCount"]
                            if v.startswith("after")
                            else 0
                        ),
                    )
                    self.assertEqual(len({x["name"] for x in nodes}), len(nodes))
                    self.assertTrue(
                        all(len(x["extras"]["explode"]) == 3 for x in nodes)
                    )
                for p in r["parts"]:
                    self.assertGreaterEqual(
                        len(p["fixingAxesMm"]), 1 if p["role"] == "bearing" else 2
                    )
                    self.assertEqual(p["qty"], 1)
                    self.assertTrue(
                        verified(p["step"], p["stepSha256"]).startswith(b"ISO-10303-21")
                    )
                    raw = verified(p["stl"], p["sha256"])
                    count = struct.unpack_from("<I", raw, 80)[0]
                    self.assertEqual(len(raw), 84 + 50 * count)
                    if r["lidMm"] == 30:
                        # Verify every corner of the published part against the
                        # indexed glTF triangles in the assembled Y-up scene.
                        points = assembly_triangles[p["id"]]
                        self.assertEqual(len(points), count * 3)
                        errors = []
                        for i, xyz in enumerate(
                            struct.iter_unpack("<12x9f2x", raw[84:])
                        ):
                            for j in range(3):
                                v = xyz[j * 3 : j * 3 + 3] + (1,)
                                x, y, z = (
                                    math.sumprod(row, v)
                                    for row in p["assemblyTransform"][:3]
                                )
                                X, Y, Z = points[3 * i + j]
                                errors.append(
                                    max(
                                        abs(1000 * X - x),
                                        abs(1000 * Y - z),
                                        abs(1000 * Z + y),
                                    )
                                )
                        self.assertLess(max(errors), 0.00005)
                    self.assertEqual(count, p["mesh"]["triangles"])
                    self.assertGreater(p["mesh"]["contactMm2"], 100)
                    self.assertGreater(p["mesh"]["volumeMm3"], 0)
                    for extent, limit in zip(p["bboxMm"], (300, 320)):
                        self.assertLessEqual(extent + 6, limit)
                    for i, row in enumerate(p["printTransform"]):
                        for j, col in enumerate(zip(*p["assemblyTransform"])):
                            self.assertAlmostEqual(
                                math.sumprod(row, col), int(i == j), places=7
                            )
        self.assertEqual(totals, [34, 190, 28])

    def test_sha(self):
        records = (ROOT / "SHA256SUMS").read_text().splitlines()
        names = set()
        for record in records:
            sha, name = record.split("  ")
            verified(name, sha)
            names.add(name)
        self.assertEqual(
            names,
            {str(p.relative_to(ROOT)) for p in ROOT.rglob("*") if p.is_file()}
            - {"SHA256SUMS"},
        )


if __name__ == "__main__":
    unittest.main()
