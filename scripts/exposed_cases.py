"""Verify the current CAD bundles and derive printed compatibility views from GLB."""

import csv
from collections import Counter
import hashlib
import io
import json
import struct
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REVISION = "EXPOSED-RAIL-02"
PREVIOUS = json.loads((ROOT / "project/exposed-rail-01.json").read_bytes())
RETAINED = {"10box-metal", "printed-5mm", "tenbox-v2"}
SOURCE = ROOT / "engineering/exposed-rail"
# Wall top and module face Z, in assembly mm.
DATUM = {
    "7u40-metal": (66.5, 76.5),
    "7u60-metal": (66.5, 76.5),
    "printed-5mm": (67.5, 80),
    "10box-metal": (80, 90.131),
    "3u60-metal": (81.5, 91.4),
    "3u84-metal": (81.5, 86.970),
    "7u84-metal": (81.5, 87.005),
    "tenbox-v2": (80, 90.131),
}
NAMES = {"printed-5mm": "zudo-block-v2-7U40HP", "tenbox-v2": "10BOX-v2"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def publish(path, data, check):
    if check:
        require(path.read_bytes() == data, path)
    else:
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)


def encode(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()


def sheets(data):
    return list(csv.DictReader(io.StringIO(data.decode())))


def bounds(boxes):
    return [(min if i < 3 else max)(b[i] for b in boxes) for i in range(6)]


def compatibility(key, rows, blob):
    # The original standalone route opens the deep lid. Both lids are in ModelStage.
    end = 20 + struct.unpack_from("<I", blob, 12)[0]
    gltf = json.loads(blob[20:end])

    def unpack(index, fmt):
        accessor = gltf["accessors"][index]
        view = gltf["bufferViews"][accessor["bufferView"]]
        start = end + 8 + view["byteOffset"]
        return struct.unpack_from(f"<{view['byteLength'] // 4}{fmt}", blob, start)

    groups = {"body": "本体", "lid": "深蓋", "stand": "スタンド"}
    categories = {}
    parts = []
    meshes = {}
    for node, row in zip(gltf["nodes"], rows, strict=True):
        ident = row["part"]
        require(node["name"] == ident, ident)
        if row["lid_mm"] == "30":
            continue
        prim = gltf["meshes"][node["mesh"]]["primitives"][0]
        points = [round(x, 5) for x in unpack(prim["attributes"]["POSITION"], "f")]
        meshes[ident] = {"p": points, "i": unpack(prim["indices"], "I")}
        box = [fn(points[i::3]) for fn in (min, max) for i in range(3)]
        group = (
            "lid"
            if row["lid_mm"] == "50"
            else "stand"
            if ident.startswith("stand-")
            else "body"
        )
        cat = row["group"]
        if group == "lid":
            cat = "lid-" + cat
        categories[cat] = {
            "id": cat,
            "group": group,
            "label": row["role"]
            if cat not in ("hardware", "railHardware", "lid-hardware")
            else "ねじ・ナット",
        }
        direction = [round((box[i] + box[i + 3]) / 300, 3) for i in range(3)]
        direction[2] = (
            1.5 if group == "lid" else -0.9 if group == "stand" else direction[2] - 0.4
        )
        parts.append(
            dict(
                id=ident,
                name=row["role"] + " · " + ident,
                mesh=ident,
                group=group,
                cat=cat,
                box=box,
                explode=direction,
                material=row["role"],
            )
        )
    dimensions = {
        g: bounds([p["box"] for p in parts if p["group"] == g])
        for g in groups
        if any(p["group"] == g for p in parts)
    }
    dimensions["closed"] = bounds([dimensions["body"], dimensions["lid"]])
    model = dict(
        schema="zudo-case-viewer-model-1",
        family=key,
        display_name=NAMES[key],
        revision=PREVIOUS["revision"],
        units="mm",
        up="+Z",
        production_approved=False,
        bounds=bounds(list(dimensions.values())),
        dimensions=dimensions,
        part_count=len(parts),
        mesh_count=len(meshes),
        groups=groups,
        lid=dict(
            group="lid",
            open_lift_mm=90 if key == "tenbox-v2" else 60,
            display_only=True,
        ),
        categories=list(categories.values()),
        parts=parts,
        meshes=meshes,
    )
    return json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode(), len(
        parts
    )


def verify_panel_axes(key, archive, rows):
    """Recover sheet origins independently from the exported binary STL vertices."""
    washers = {}
    for row in rows:
        if row["role"] == "樹脂外座金" and row["lid_mm"] == "0":
            pose = json.loads(row["transform_mm"])
            axis = next(i for i in range(3) if abs(pose[i][0]) == 1)
            washers[row["part"]] = (axis, [r[3] for r in pose])
    bounds = {}
    offsets = []
    for hole in sheets(archive.read(key + "/holes.csv")):
        panel = hole["panel"]
        if panel not in bounds:
            data = archive.read(f"{key}/{panel}.stl")
            points = [
                face[i : i + 3]
                for face in struct.iter_unpack("<12fH", data[84:])
                for i in (3, 6, 9)
            ]
            bounds[panel] = [(min(p), max(p)) for p in zip(*points)]
        box = bounds[panel]
        axis = next(i for i, (lo, hi) in enumerate(box) if abs(hi - lo - 1.5) < 0.0001)
        lo, hi = box[axis]
        dims = [i for i in range(3) if i != axis]
        target = [
            box[i][0] + float(hole[field]) for i, field in zip(dims, ("u_mm", "v_mm"))
        ]
        matches = []
        for name, (index, origin) in washers.items():
            if index != axis or not lo - 10 < origin[axis] < hi + 10:
                continue
            error = sum((origin[i] - t) ** 2 for i, t in zip(dims, target)) ** 0.5
            if error < 0.02:
                matches.append((name, error))
        require(len(matches) == 1, (key, hole, matches))
        name, error = matches[0]
        del washers[name]
        offsets.append(error)
    require(not washers, (key, list(washers)))
    require(
        len(offsets)
        == {
            "10box-metal": 38,
            "3u60-metal": 22,
            "3u84-metal": 22,
            "7u40-metal": 36,
            "7u60-metal": 36,
            "7u84-metal": 36,
        }[key],
        key,
    )


# Independent assembly totals (body, one shallow lid, one deep lid).
PRINT_COUNTS = {
    "printed-5mm": (56, 38, 38),
    "tenbox-v2": (42, 21, 21),
    "7u40-metal": (36, 22, 22),
    "7u60-metal": (36, 24, 24),
    "7u84-metal": (36, 32, 32),
    "10box-metal": (42, 21, 21),
    "3u60-metal": (22, 22, 22),
    "3u84-metal": (22, 30, 30),
}


def verify_print_list(key, archive, rows):
    quantities = sheets(archive.read("quantities.csv"))
    actual = sheets(archive.read("print-parts.csv"))
    expected = Counter((r["lid_mm"], r["role"], r["step"]) for r in rows)
    require(len(quantities) == len(expected), key)
    wanted = {}
    fittings = {
        "printed-5mm": {"shim-20x12": (16, 8, 8), "inner-10-5.5": (8, 8, 8)},
        "tenbox-v2": {"spacer-8": (8, 0, 0)},
    }.get(key, {})
    for r in quantities:
        depth, role, step = r["lid_mm"], r["role"], r["step"]
        qty = int(r["quantity"])
        require(qty > 0 and qty == expected.pop((depth, role, step), None), step)
        include = role in ("自宅造形", "樹脂外座金") or Path(step).stem in fittings
        require(r["home_print"] == str(int(include)), step)
        if include:
            wanted[depth, role, step[:-5] + ".stl"] = qty
    require(not expected and len(actual) == len(wanted), key)
    for r in actual:
        require(wanted.pop((r["lid_mm"], r["role"], r["stl"]), None)
                == int(r["quantity"]), r["stl"])
    for depth, total in zip(("0", "30", "50"), PRINT_COUNTS[key]):
        counts = Counter()
        for r in actual:
            if r["lid_mm"] == depth:
                counts[Path(r["stl"]).stem] += int(r["quantity"])
        require(sum(counts.values()) == total, (key, depth, counts))
        for name, values in fittings.items():
            require(counts[name] == values[("0", "30", "50").index(depth)], name)
        if key == "printed-5mm":
            require(counts["spacer-8"] == 0, key)
    if key == "printed-5mm":
        require(sum(r["step"] == "aux/fittings/spacer-8.step" and r["lid_mm"] == "0"
                    for r in rows) == 10, key)
    return actual


def build(key, check):
    previous = PREVIOUS["models"][key]
    old_zip = ROOT / ("public" + previous["download"]["path"])
    require(digest(old_zip.read_bytes()) == previous["download"]["sha256"], old_zip)
    old_stage = ROOT / ("public" + previous["stage"])
    with zipfile.ZipFile(old_zip) as prior:
        old = json.loads(prior.read("manifest.json"))
        require(digest(old_stage.read_bytes()) == old["stage_sha256"], old_stage)
        require(digest(old_stage.with_name("assembly.glb").read_bytes())
                == previous["glb_sha256"] == old["glb_sha256"], key)
        baseline = sheets(prior.read("BOM.csv"))
        holes = prior.read(key + "/holes.csv") if key not in NAMES else None
    revision = previous["revision"] if key in RETAINED else REVISION
    printed = key in NAMES
    folder = "current" if printed else "candidate/exposed-rail"
    url = f"/downloads/{folder}/{key}-{revision.lower()}.zip"
    data = (ROOT / ("public" + url)).read_bytes()
    require(len(data) < 25 * 1024**2, key)
    path = previous["stage"] if key in RETAINED else f"/models/exposed-rail-02/{key}/assembly.stage.json"
    stage = ROOT / ("public" + path)
    blob = stage.with_name("assembly.glb").read_bytes()
    require(len(blob) < 25 * 1024**2, key)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        require(manifest["model"] == key and manifest["revision"] == revision, key)
        for field in (
            "production_approved",
            "physical_validation",
            "slicer_validation",
            "release_approved",
            "supplier_order",
            "strength_verified",
        ):
            require(manifest[field] is False, field)
        require(
            manifest["price_jpy"] is None
            and manifest["units"] == "mm"
            and manifest["up"] == "+Z",
            key,
        )
        require(
            manifest["glb_sha256"]
            == digest(blob)
            == json.loads(stage.read_bytes())["sources"][0]["sha256"],
            key,
        )
        require(manifest["stage_sha256"] == digest(stage.read_bytes()), key)
        if key not in RETAINED:
            require(
                manifest["inventory_sha256"]
                == digest((SOURCE / "placements.csv").read_bytes()),
                key,
            )
            require(
                manifest["inputs_sha256"]
                == {p.name: digest(p.read_bytes()) for p in SOURCE.glob("*.py")},
                key,
            )
        files = manifest["files"]
        require(len(files) + 1 == len(archive.namelist()), key)
        for name, sha in files.items():
            require(
                digest(archive.read(name)) == sha and not name.lower().endswith(".3mf"),
                name,
            )
        rows = sheets(archive.read("BOM.csv"))
        require(
            rows
            == [
                r
                for r in sheets((SOURCE / "placements.csv").read_bytes())
                if r["model"] == key
            ],
            key,
        )
        for row in rows:
            for suffix in ("step", "stl"):
                require(
                    files[row["step"][:-4] + suffix] == row[suffix + "_sha256"],
                    row["part"],
                )
        if not printed:
            require(holes == archive.read(key + "/holes.csv"), key)
            verify_panel_axes(key, archive, rows)
        for before, after in zip(baseline, rows, strict=True):
            fields = set(before)
            if after["part"].startswith(("body-top-", "body-corner-", "panel-")) or "-lid-edge-" in after["part"]:
                fields -= {"step_sha256", "stl_sha256"}
            require(all(before[k] == after[k] for k in fields), after["part"])
        catalogue = []
        for r in verify_print_list(key, archive, rows):
            name = r["stl"]
            catalogue.append(
                dict(
                    id=Path(name).stem,
                    lid_mm=int(r["lid_mm"]),
                    print_quantity=int(r["quantity"]),
                    stl=dict(
                        member=name,
                        sha256=files[name],
                        bytes=archive.getinfo(name).file_size,
                    ),
                )
            )
    wall, panel = DATUM[key]
    entry = dict(
        revision=revision,
        production_approved=False,
        physical_validation=False,
        price_jpy=None,
        wall_top_mm=wall,
        panel_z_mm=panel,
        roof_inside_mm=[round(panel + h, 3) for h in (30, 50)],
        small_washers=sum(r["step"] == "resin/washer-12.step" for r in rows),
        placements=manifest["placements"],
        brackets={d: sum(r["lid_mm"] == d and r["role"] == "L金具" for r in rows)
                  for d in ("0", "30", "50")},
        stage=path,
        glb_sha256=digest(blob),
        download=dict(
            path=url, bytes=len(data), sha256=digest(data), members=len(files) + 1
        ),
    )
    if key in RETAINED:
        require(entry == previous, key)
    if printed:
        name = NAMES[key]
        slug = "tenbox-v2" if key == "tenbox-v2" else name.lower()
        model, count = compatibility(key, rows, blob)
        target = f"/previews/viewer/models/{slug}.json"
        require(len(model) < 25 * 1024**2, len(model))
        publish(ROOT / ("public" + target), model, check)
        registry = dict(
            schema="zudo-case-current-family-2",
            family=key,
            display_name=name,
            current_revision=revision,
            production_approved=False,
            publication_policy="latest-only",
            source="engineering/exposed-rail/placements.csv",
            downloads={"full_set": entry["download"]},
            preview=dict(
                path=f"/previews/viewer/{slug}/",
                model=target,
                model_bytes=len(model),
                model_sha256=digest(model),
                lid_mm=50,
                stage=path,
            ),
            assembly=dict(records=count, placements=manifest["placements"]),
            print_catalogue=catalogue,
        )
        publish(ROOT / "project" / key / "current.json", encode(registry), check)
    print(key, len(rows), len(data), flush=True)
    return entry


def run(check, families):
    selected = families or DATUM
    models = {key: build(key, check) for key in selected}
    if not families:
        publish(
            ROOT / "project/exposed-rail.json",
            encode(
                dict(
                    revision=REVISION,
                    production_approved=False,
                    physical_validation=False,
                    slicer_validation=False,
                    release_approved=False,
                    supplier_order=False,
                    price_jpy=None,
                    models=models,
                )
            ),
            check,
        )
