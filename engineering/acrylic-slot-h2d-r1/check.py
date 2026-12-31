"""Independent readback and mutation tests, Python standard library only."""

import hashlib
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from copy import deepcopy
from itertools import pairwise
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
EVIDENCE = ROOT / "project" / HERE.name
DIST = ROOT / "public/downloads/studies" / HERE.name
CASES = ["10BOX-v2-Acrylic-H2D-Right", "7U40HP-v2-Acrylic-H2D-Right"]
GROUPS = ["body", "lid30", "lid50"]


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def hull(points):
    def half(points):
        out = []
        for p in points:
            while len(out) > 1 and cross(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    pts = sorted(set(points))
    return half(pts) + half(reversed(pts))


def gap(a, b):
    # Distance from origin to the convex difference. Zero inside or on it.
    path = hull((x - u, y - v) for x, y in a for u, v in b)
    edges = list(pairwise(path + path[:1]))
    if all(cross(p, q, (0, 0)) >= 0 for p, q in edges):
        return 0

    def nearest(p, q):
        x, y = p
        u, v = q[0] - x, q[1] - y
        t = min(1, max(0, -(x * u + y * v) / (u * u + v * v)))
        return math.hypot(x + u * t, y + v * t)

    return min(nearest(p, q) for p, q in edges)


def clear(polys):
    exclusion = [(145, 310), (145, 326), (256, 326), (256, 310)]
    for i, poly in enumerate(polys):
        assert all(27 - 1e-6 <= x <= 348 + 1e-6 and 2 - 1e-6 <= y <= 318 + 1e-6 for x, y in poly)
        assert gap(poly, exclusion) >= 2 - 1e-6
        assert all(gap(poly, other) >= 4 - 1e-6 for other in polys[:i]), "overlap"


def seam(sheet):
    ten = sheet["parent"].startswith("10BOX-")
    assert sheet["case"] == CASES[0 if ten else 1]
    pieces = sheet["pieces"]
    assert sorted(i for p in pieces for i in p["hole_indices"]) == list(
        range(len(sheet["holes"]))
    ), "missing opening"
    if sheet["seam"] is None:
        assert sheet["trial"]["fits"] and len(pieces) == 1 and pieces[0]["id"] == sheet["parent"]
        return
    trial = sheet["trial"]
    assert not trial["fits"] and trial["sampled_excess_mm"] > trial["motion_bound_mm"]
    cut = sheet["seam"]
    n = "XY".index(cut["axis"])
    x = cut["at_mm"]
    d = min(abs(h[n + 1] - x) - h[n + 3] / 2 for h in sheet["holes"])
    assert d > 15 and abs(d - cut["hole_clearance_mm"]) < 1e-6, "socket cut"
    assert (n, x) == ((0, 48) if ten else (1, 0))
    assert max(map(abs, cut["cad_residuals_mm3"])) < 1e-5 and sheet["mesh_xor_mm2"] < 1e-5
    assert len(pieces) == 2
    for j, piece in enumerate(pieces):
        assert piece["id"] == sheet["parent"] + ("-plus" if j else "-minus"), "wrong side"
        assert piece["bounds"][1 - j][n] == x
        width = piece["bounds"][1][n] - piece["bounds"][0][n]
        target = (120.4 if j else 216.4) if ten else (174.5 if sheet["group"] == "body" else 173.9)
        assert abs(width - target) < 1e-6
        assert all((sheet["holes"][i][n + 1] > x) == bool(j) for i in piece["hole_indices"]), (
            "wrong side"
        )


def source(data, piece, holes):
    vertices = data["vertices"]
    assert [list(map(fn, zip(*vertices))) for fn in (min, max)] == piece["bounds"], "scale"
    assert piece["max_error_mm"] < 0.001 and len(data["triangles"]) == piece["triangles"]
    assert {p[2] for p in vertices} == {0, 5}
    edges = Counter()
    plane = Counter()
    volume = 0
    for tri in data["triangles"]:
        a, b, c = [vertices[k] for k in tri]
        norm = [
            a[i] * (b[(i + 1) % 3] * c[(i + 2) % 3] - b[(i + 2) % 3] * c[(i + 1) % 3])
            for i in range(3)
        ]
        volume += sum(norm) / 6
        for u, v in pairwise(tri + tri[:1]):
            assert u != v
            edges[u, v] += 1
            if a[2] == b[2] == c[2] == 0:
                plane[u, v] += 1
    assert volume > 0 and abs(volume - piece["mesh_mm3"]) < 1e-5, "inverted mesh"
    assert all(edges[e] == edges[e[::-1]] == 1 for e in edges)
    # Bottom cap winding is clockwise on the outer perimeter and CCW on holes.
    border = {a: b for a, b in plane if (b, a) not in plane}
    rings = []
    while border:
        start = next(iter(border))
        pts = []
        k = start
        while True:
            pts.append(vertices[k])
            k = border.pop(k)
            if k == start:
                break
        if sum(cross((0, 0), a, b) for a, b in pairwise(pts + pts[:1])) > 0:
            u, v, _ = zip(*pts)
            rings.append(
                ((max(u) + min(u)) / 2, (max(v) + min(v)) / 2, max(u) - min(u), max(v) - min(v))
            )
    assert len(rings) == len(holes), "missing opening"
    for _, *coords in holes:
        hits = [r for r in rings if all(abs(a - b) < 0.001 for a, b in zip(r, coords))]
        assert len(hits) == 1, "opening bounds"
        rings.remove(hits[0])


def inventory(items, pieces):
    assert len(items) == len({i["id"] for i in items}) == 46, "duplicate"
    assert set(pieces) == {i["id"] for i in items}
    for item in items:
        key = item["id"]
        sheet, piece = pieces[key]
        assert item["case"] == sheet["case"], "wrong case"
        assert item["group"] == sheet["group"] == key.split("-")[1], "misplaced lid"
        assert item["path"] == key + ".json" and item["qty"] == 1
        assert item["material"] == "board" and item["support"] is False
        assert item["protected_holes"] == [
            f"{i} {sheet['holes'][i][0]}" for i in piece["hole_indices"]
        ]
    for i, case in enumerate(CASES):
        assert Counter(e["group"] for e in items if e["case"] == case) == {
            "body": 8 - 2 * i,
            "lid30": 8,
            "lid50": 8,
        }


def index_check(index, folder):
    assert index["objects"] == 46 and index["plates"] == 22
    assert [i["case"] for i in index["files"]] == CASES, "missing case"
    for i, row in enumerate(index["files"]):
        assert row["file"] == row["case"] + ".3mf" and row["objects"] == 24 - 2 * i
        assert row["plates"] == 11 and row["case_range"] == [1, 11]
        assert row["sha256"] == sha(folder / row["file"]), "digest mismatch"


def settings(cfg):
    assert cfg["filament_map_mode"] == "Manual" and cfg["filament_map"] == ["2", "2"], (
        "wrong mapping"
    )
    assert cfg["filament_nozzle_map"] == ["1", "1"] and cfg["physical_extruder_map"] == ["1", "0"]
    assert cfg["nozzle_diameter"] == ["0.6", "0.6"]
    assert cfg["filament_settings_id"] == [
        "Bambu PLA Basic @BBL H2D 0.6 nozzle",
        "Generic PLA @BBL H2D",
    ]
    assert [
        cfg[k]
        for k in (
            "initial_layer_print_height",
            "layer_height",
            "wall_loops",
            "sparse_infill_density",
            "brim_type",
            "print_sequence",
        )
    ] == ["0.3", "0.24", "2", "15%", "auto_brim", "by layer"]


def metadata(e):
    return {m.get("key"): m.get("value") for m in e.findall("metadata")}


def check_project(case, report, items, charts):
    project = DIST / (case + ".3mf")
    assert sha(project) == report["sha256"]
    assert report["ranges"] == {"body board": [1, 4], "lid30 board": [5, 7], "lid50 board": [8, 11]}
    with zipfile.ZipFile(project) as z:
        assert len(z.namelist()) == 5 and set(z.namelist()) == {
            "[Content_Types].xml",
            "_rels/.rels",
            "3D/3dmodel.model",
            "Metadata/model_settings.config",
            "Metadata/project_settings.config",
        }
        assert z.testzip() is None
        assert z.read("Metadata/project_settings.config") == (DIST / "source/h2d.json").read_bytes()
        model = ET.fromstring(z.read("3D/3dmodel.model"))
        config = ET.fromstring(z.read("Metadata/model_settings.config"))
    assert model.get("unit") == "millimeter"
    for e in model.iter():
        e.tag = e.tag.split("}")[-1]
    objects = {e.get("id"): e for e in model.findall("resources/object")}
    placements = {e.get("objectid"): e.get("transform") for e in model.findall("build/item")}
    names = {e.get("id"): metadata(e) for e in config.findall("object")}
    assert placements == {
        e.get("object_id"): e.get("transform") for e in config.findall("assemble/assemble_item")
    }
    expected = {f"{e['group']}-board-{e['id']}.1": e for e in items if e["case"] == case}
    assert len(objects) == 2 * len(expected) and len(names) == len(placements) == len(expected)
    assert len(config.findall("plate")) == len(report["plates"]) == 11
    for i, (xml, plate) in enumerate(zip(config.findall("plate"), report["plates"], strict=True)):
        label = GROUPS[0 if i < 4 else 1 if i < 7 else 2]
        meta = metadata(xml)
        assert str(i + 1) == meta["plater_id"] == str(plate["id"])
        assert meta["plater_name"] == plate["label"] == f"{label} board {i + 1}"
        assert meta["filament_map_mode"] == "Manual" and meta["filament_maps"] == "2 2"
        assert (
            plate["paths"] == {} and plate["warning_message"] == "" and plate["filament"] == "GFA00"
        )
        assert plate["seconds"] > 0 and plate["grams"] > 0
        chart = next(charts)
        assert f"{plate['seconds']:.1f} s ／ {plate['grams']:.2f} g" in chart
        projections = re.findall(r'<path d="([^"]+)"><title>([^<]+)</title>', chart)
        polys = []
        for ref, obj, (svg, title) in zip(
            xml.findall("model_instance"), plate["objects"], projections, strict=True
        ):
            oid = metadata(ref)["object_id"]
            name = obj["name"]
            assert title == name and names[oid] == {"name": name, "extruder": "1"}
            entry = expected.pop(name)
            assert entry["group"] == label and entry["orientation"] == obj["angle"]
            assert obj["support"] is False
            data = read(DIST / "source" / entry["path"])
            transform = list(map(float, placements[oid].split()))
            assert transform[:9] == [1, 0, 0, 0, 1, 0, 0, 0, 1] and transform[11] == 0
            tx, ty = transform[9:11]
            dx, dy = 420 * (i % 4), -384 * (i // 4)
            comp = objects[oid].find("components/component")
            assert list(map(float, comp.get("transform").split())) == [
                1,
                0,
                0,
                0,
                1,
                0,
                0,
                0,
                1,
                0,
                0,
                0,
            ]
            mesh = objects[comp.get("objectid")].find("mesh")
            vertices = [tuple(float(v.get(k)) for k in "xyz") for v in mesh.find("vertices")]
            faces = [[int(f.get(k)) for k in ("v1", "v2", "v3")] for f in mesh.find("triangles")]
            assert faces == data["triangles"] and len(faces) == obj["triangles"]
            rad = math.radians(obj["angle"])
            s, c = math.sin(rad), math.cos(rad)
            rotated = [(x * c - y * s, x * s + y * c, z) for x, y, z in data["vertices"]]
            mx, my, mz = map(min, zip(*rotated))
            for (u, v, z), point in zip(rotated, vertices, strict=True):
                assert math.dist((u - mx, v - my, z - mz), point) < 1e-7
            bbox = [tx, ty, 0, *map(max, zip(*vertices))]
            assert math.dist(bbox, obj["bbox"]) < 1e-6
            px, py = tx - dx, ty - dy
            polys.append(hull((x + px, y + py) for x, y, z in vertices))
            # Compare every projected triangle in the portable HTML, allowing SVG rounding.
            screen = iter(re.findall(r"([-\d.]+),([-\d.]+)", svg))
            for a, b, h in faces:
                if cross(vertices[a], vertices[b], vertices[h]) > 0:
                    for j in (a, b, h):
                        x, y, _ = vertices[j]
                        assert (
                            math.dist((x + px, 320 - y - py), tuple(map(float, next(screen))))
                            < 1e-6
                        )
            assert next(screen, None) is None
        clear(polys)
    assert not expected
    studio = report["studio"]
    assert studio["status"] == "sliced" and studio["version"] == "02.09.02.65"
    for cmd in ("T1001", "T65535", "T65279"):
        msg = f"Invalid T command ({cmd})."
        assert studio["diagnostics"][msg] == 11 and studio["errors_by_plate"][msg] == list(
            range(1, 12)
        )
    assert not any(
        re.search("ZFiller|qhull|cantilever|overlap", m, re.IGNORECASE)
        for m in studio["diagnostics"]
    )


def compare_masters(ledger, folder):
    # In the integrated tree require both accepted CAD ZIPs, including the exact
    # transform of each sheet. The standalone H branch has neither archive.
    for model, expected in ledger["cad_sha256"].items():
        path = folder / (model + "-cad.zip")
        assert sha(path) == expected
        with zipfile.ZipFile(path) as z:
            assert ledger["checks"][model] == json.loads(z.read(model + "/checks.json"))
            panels = json.loads(z.read(model + "/profiles.json"))
        prefix = "10BOX" if model == "10box-v2" else "7U40HP"
        by_id = {s["parent"]: s for s in ledger["sheets"]}
        for panel in panels:
            s = by_id[prefix + "-" + panel["id"]]
            assert panel["holes"] == s["holes"] and panel["tabs"] == s["tabs"]
            c = panel["center"]
            for piece in s["pieces"]:
                assert piece["down"] == ["-X", "+Y", "-Z"][panel["axis"]]
                for u, v, w in piece["bounds"]:
                    mapped = [
                        sum(a * b for a, b in zip(row, [u, v, w, 1], strict=True))
                        for row in piece["to_assembly"]
                    ]
                    reference = [(c - 2.5 + w, u, v), (u, c + 2.5 - w, v), (u, v, c - 2.5 + w)][
                        panel["axis"]
                    ]
                    assert math.dist(mapped, reference) < 1e-7


def verify():
    ledger = read(EVIDENCE / "geometry.json")
    assert ledger["production_approved"] is ledger["physical_validation"] is False
    assert ledger["price_jpy"] is None and ledger["units"] == "mm"
    cad = DIST.parent / "acrylic-slot-r1"
    if cad.exists():
        compare_masters(ledger, cad)
    sheets = ledger["sheets"]
    assert len({s["parent"] for s in sheets}) == len(sheets) == 39
    assert sum(not s["trial"]["fits"] for s in sheets) == 7
    assert sum(len(s["holes"]) for s in sheets) == 401
    for s in sheets:
        seam(s)
    pieces = {p["id"]: (s, p) for s in sheets for p in s["pieces"]}
    manifest = read(DIST / "source/parts.manifest.json")
    assert manifest["units"] == "mm"
    items = manifest["items"]
    inventory(items, pieces)
    for key, (sheet, piece) in pieces.items():
        path = DIST / "source" / (key + ".json")
        source(read(path), piece, [sheet["holes"][i] for i in piece["hole_indices"]])
        assert sha(path) == piece["sha256"] and path.stat().st_size == piece["bytes"]
    preset = DIST / "source/h2d.json"
    assert sha(preset) == "16b2ece3f819bd41f4c3a58d4b0c7b7a29e526c68e0d663249405c7a4899702f"
    settings(read(preset))
    index_check(read(DIST / "index.json"), DIST)
    reports = read(DIST / "manifest.json")
    assert list(reports) == CASES
    page = (DIST / "Plates.html").read_text()
    assert not re.search(r"<script|<iframe|<image|/workspace/|/tmp/", page, re.IGNORECASE)
    assert set(re.findall(r'href="(?!#|data:)([^"]+)"', page)) == {
        "index.json",
        "manifest.json",
        *(c + ".3mf" for c in CASES),
    }
    charts = iter(re.findall(r"<article>(.*?)</article>", page, re.DOTALL))
    for case in CASES:
        check_project(case, reports[case], items, charts)
    assert next(charts, None) is None
    assets = read(EVIDENCE / "assets.json")
    files = {p.relative_to(DIST).as_posix() for p in DIST.rglob("*") if p.is_file()}
    assert (
        files
        == set(assets)
        == {
            "source/h2d.json",
            "source/parts.manifest.json",
            "Plates.html",
            "index.json",
            "manifest.json",
            "projects.zip",
            *(c + ".3mf" for c in CASES),
            *("source/" + e["path"] for e in items),
        }
    )
    with zipfile.ZipFile(DIST / "projects.zip") as z:
        assert sorted(z.namelist()) == sorted(files - {"projects.zip"}) and z.testzip() is None
        for name in z.namelist():
            assert z.read(name) == (DIST / name).read_bytes()
    for name in files:
        assert assets[name] == {"bytes": (DIST / name).stat().st_size, "sha256": sha(DIST / name)}
    print("39 sheets, 401 openings, 46 meshes, 22 plates, 2 projects, complete portable archive")


def reject(reason, fn, *args):
    try:
        fn(*args)
    except AssertionError as exc:
        assert reason in str(exc), (reason, str(exc))
        return
    raise AssertionError("mutation accepted: " + reason)


def negative():
    sheets = read(EVIDENCE / "geometry.json")["sheets"]
    floor = next(s for s in sheets if s["parent"] == "10BOX-body-floor-front")
    changed = deepcopy(floor)
    changed["seam"]["at_mm"] = 0
    reject("socket cut", seam, changed)
    changed = deepcopy(floor)
    changed["pieces"][0]["hole_indices"].pop()
    reject("missing opening", seam, changed)
    changed = deepcopy(floor)
    changed["pieces"].reverse()
    reject("wrong side", seam, changed)
    piece = floor["pieces"][0]
    mesh = read(DIST / "source" / (piece["id"] + ".json"))
    holes = [floor["holes"][i] for i in piece["hole_indices"]]
    # Close a real rectangular socket in both caps and remove its four inside
    # walls. The mutated solid still has positive volume and paired edges.
    _, u, v, w, h = next(h for h in holes if h[0] == "socket")
    pts = [
        (round(u + sx * w / 2, 8), round(v + sy * h / 2, 8))
        for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ]
    filled = deepcopy(mesh)
    rows = [[mesh["vertices"].index([x, y, z]) for x, y in pts] for z in [0, 5]]
    ids = set(rows[0] + rows[1])
    faces = [t for t in mesh["triangles"] if not set(t) <= ids]
    for i, j, k, l in [rows[0][::-1], rows[1]]:
        faces.extend([[i, j, k], [k, l, i]])
    filled["triangles"] = faces
    new_piece = dict(piece, triangles=len(faces), mesh_mm3=piece["mesh_mm3"] + 5 * w * h)
    reject("missing opening", source, filled, new_piece, holes)
    flipped = deepcopy(mesh)
    for tri in flipped["triangles"]:
        tri.reverse()
    reject("inverted mesh", source, flipped, piece, holes)
    for point in mesh["vertices"]:
        point[0] *= 0.95
    reject("scale", source, mesh, piece, holes)
    pieces = {p["id"]: (s, p) for s in sheets for p in s["pieces"]}
    items = read(DIST / "source/parts.manifest.json")["items"]
    reject("duplicate", inventory, items[:-1] + items[:1], pieces)
    reject("wrong case", inventory, [dict(items[0], case=CASES[1]), *items[1:]], pieces)
    reject("misplaced lid", inventory, [*items[:-1], dict(items[-1], group="body")], pieces)
    cfg = read(DIST / "source/h2d.json")
    cfg["filament_map"] = ["1", "1"]
    reject("wrong mapping", settings, cfg)
    reject("overlap", clear, [[(30, 20), (50, 20), (50, 40), (30, 40)]] * 2)
    index = read(DIST / "index.json")
    reject("missing case", index_check, dict(index, files=index["files"][:1]), DIST)
    index["files"][0]["sha256"] = "0" * 64
    reject("digest mismatch", index_check, index, DIST)
    print("13 mutations rejected")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Assertions must be enabled")
    {"verify": verify, "negative": negative}[sys.argv[1]]()
