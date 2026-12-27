#!/usr/bin/env python3
"""Build the current-only publication of zudo-block-v2-7U40HP and 10BOX-v2.

Inputs are the exact saved CAD packages and retained inputs under
engineering/printed-5mm/current/ and engineering/tenbox-v2/current/. Outputs:

* public/previews/viewer/models/<family>.json  complete current assembly (viewer)
* public/downloads/current/<full-set>.zip       complete current print/CAD set
* public/downloads/current/<package>.zip        exact saved replacement package
* project/<family>/current.json                 complete current inventory/registry

Standard library only. `--check` rebuilds into memory and fails on any drift of
the model/registry bytes or the full-set ZIP members (ZIP container bytes depend
on the local zlib, so the committed ZIP is checked member by member and its
recorded hash is checked against the committed file).

The script never alters geometry: placed assembly meshes are copied as given,
the six 7U40 body panels come from the package STEP tessellation recorded in
engineering/printed-5mm/current/derived/, and no inherited source transform is
applied a second time.
"""
from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import io
import json
import re
import struct
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXED_DATE = (2026, 11, 29, 0, 0, 0)
BUNDLE = {
    "name": "zudo-case-current-agent-resources-20261129-r01.zip",
    "bytes": 13722142,
    "sha256": "13f5d9693e138850fa55d93d8a3dbbdcb506cc393418133a3e0d5558a54eeb29",
    "index": "project/current-resources/resource-index-20261129-r01.json",
}
LIMITS = [
    "CAD・メッシュのソフトウェア検査のみ。Bambu Studioでの読込・スライス、実際の印刷、現物の嵌合・締結・強度・運搬は未実施。",
    "production_approved は false。現行の指定は製造承認ではない。",
]


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def dump_json(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=1) + "\n").encode("utf-8")


def dump_compact(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")


def stl_info(data: bytes) -> dict:
    require(len(data) >= 84, "STL too short")
    count = struct.unpack_from("<I", data, 80)[0]
    require(len(data) == 84 + 50 * count, "only binary STL is supported")
    lo = [float("inf")] * 3
    hi = [float("-inf")] * 3
    for index in range(count):
        offset = 84 + 50 * index + 12
        for corner in range(3):
            xyz = struct.unpack_from("<3f", data, offset + 12 * corner)
            for axis in range(3):
                lo[axis] = min(lo[axis], xyz[axis])
                hi[axis] = max(hi[axis], xyz[axis])
    return {"triangles": count, "min_mm": [round(v, 4) for v in lo], "max_mm": [round(v, 4) for v in hi],
            "size_mm": [round(hi[a] - lo[a], 3) for a in range(3)]}


def translate_stl(data: bytes, offset: list[float], header: bytes) -> bytes:
    count = struct.unpack_from("<I", data, 80)[0]
    out = bytearray(header.ljust(80, b" ")[:80])
    out += struct.pack("<I", count)
    for index in range(count):
        base = 84 + 50 * index
        normal = data[base:base + 12]
        out += normal
        for corner in range(3):
            xyz = struct.unpack_from("<3f", data, base + 12 + 12 * corner)
            out += struct.pack("<3f", *(xyz[a] + offset[a] for a in range(3)))
        out += data[base + 48:base + 50]
    return bytes(out)


def make_zip(members: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in sorted(members):
            info = zipfile.ZipInfo(name, FIXED_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.create_system = 3
            archive.writestr(info, members[name], compresslevel=9)
    return buffer.getvalue()


def box_of(points: list[float]) -> list[float]:
    xs, ys, zs = points[0::3], points[1::3], points[2::3]
    return [round(min(xs), 4), round(min(ys), 4), round(min(zs), 4), round(max(xs), 4), round(max(ys), 4), round(max(zs), 4)]


def union_box(boxes):
    boxes = list(boxes)
    return [round(min(b[i] for b in boxes), 4) for i in range(3)] + [round(max(b[i] for b in boxes), 4) for i in range(3, 6)]


def dims(box):
    return [round(box[3] - box[0], 3), round(box[4] - box[1], 3), round(box[5] - box[2], 3)]


def package_members(path: Path, expected_sha: str):
    data = path.read_bytes()
    require(sha256(data) == expected_sha, f"package hash mismatch {rel(path)}")
    archive = zipfile.ZipFile(io.BytesIO(data))
    require(archive.testzip() is None, f"corrupt ZIP {rel(path)}")
    members = {name: archive.read(name) for name in archive.namelist() if not name.endswith("/")}
    sums = members["SHA256SUMS.txt"].decode()
    for line in sums.splitlines():
        if not line.strip():
            continue
        digest, name = line.split(maxsplit=1)
        name = name.lstrip("*")
        require(sha256(members[name]) == digest, f"package member hash mismatch {name}")
    return data, members


RAIL_LABELS = {
    "printed-5mm": {"rails": "40HPレール（既存の印刷レール・元の204 mm形状）", "railPCB": "7U側面フレームPCB 1.6 mm（既存）",
                    "railPads": "パダーPCB 1.6 mm（既存）", "railSpacers": "8 mmスペーサー Ø10/Ø5.5（共通部品HOME-PRINT-SPACER-01）",
                    "railHardware": None},
    "tenbox-v2": {"rails": "60HPレール（中央ダブル1本＋前後シングル2本、元形状）", "railPCB": "3Uフレーム（元形状）",
                  "railPads": "3Uパダー（元形状）", "railHardware": None},
}


def hardware_name(family, part):
    label = RAIL_LABELS.get(family, {}).get(part["cat"])
    if label:
        return label
    name = re.sub(r"^(Left|Right)\s+", "", part["name"])
    name = re.sub(r"(?<!x)\s+\d+$", "", name)
    name = re.sub(r"\brail \d+ end screw", "rail end screw", name)
    return name


def model_document(family, display_name, revision, parts, meshes, extra):
    require(len(parts) == len(meshes) or len({p['mesh'] for p in parts}) == len(meshes), "mesh/part reference mismatch")
    for part in parts:
        require(part["mesh"] in meshes, f"missing mesh {part['mesh']}")
        require(all(isinstance(v, (int, float)) for v in part["box"]), "non-numeric box")
    overall = union_box(p["box"] for p in parts)
    doc = {
        "schema": "zudo-case-viewer-model-1",
        "family": family,
        "display_name": display_name,
        "revision": revision,
        "units": "mm",
        "up": "+Z",
        "coordinates": "X width / Y front-to-back / Z up; mesh positions are placed assembly coordinates in mm",
        "production_approved": False,
        "role": "Complete current assembly for display. Viewer settings (background, colour, camera, visibility, explosion, display-only lid motion) never modify the downloadable CAD or quantities.",
        "bounds": overall,
        "part_count": len(parts),
        "mesh_count": len(meshes),
    }
    doc.update(extra)
    doc["parts"] = parts
    doc["meshes"] = meshes
    return doc


# --------------------------------------------------------------------------- 7U40

P8 = ROOT / "engineering/printed-5mm/current"
P8_REVISION = "P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01"
P8_PACKAGE = P8 / "package/7u40-5mm-no-corner-brackets-r01.zip"
P8_PACKAGE_SHA = "e43aa545cd194a2c110491f0112923c5e7760820e8ec677b9acdb2523bb5989d"
P8_NAME = "zudo-block-v2-7U40HP"
P8_FULLSET = "zudo-block-v2-7u40hp-p8-r01-full-set.zip"

P8_CATEGORIES = [
    ("panels", "前後・左右の壁", "body"), ("floor", "底板", "body"), ("lidEdges", "フタの縁", "lid"),
    ("lidRoof", "フタ天板", "lid"), ("brackets", "L金具", "hardware"), ("hardware", "ネジ・ナット", "hardware"),
    ("washers", "保護パッド・座金", "hardware"), ("rails", "レール", "railUnit"), ("railPCB", "サイドフレームPCB", "railUnit"),
    ("railPads", "パダーPCB", "railUnit"), ("railSpacers", "8mmスペーサー", "railUnit"), ("railHardware", "レール固定金具", "railUnit"),
    ("feet", "ゴム足（参考）", "body"),
]


def pad_shape(part):
    """Classify an oblong protective pad by its long in-plane axis (see current.json)."""
    b = part["box"]
    size = [b[3] - b[0], b[4] - b[1], b[5] - b[2]]
    thin = min(range(3), key=lambda a: size[a])
    in_plane = [a for a in range(3) if a != thin]
    long_axis = max(in_plane, key=lambda a: size[a])
    return "pad-vertical" if long_axis == in_plane[-1] else "pad-horizontal"


def panel_note(part_id):
    if part_id.startswith("floor"):
        return "P7と同じ形状。外側へ4 mmの張り出し2個と、閉じた40.4 x 5.4 mmの受け穴。"
    if part_id in ("wall-front", "wall-back"):
        return "P8: 縦角のねじ穴4個を埋めた。ねじ穴なし、通気孔16本、40 x 5 mmの下側タブ2個。"
    return "P8: 縦角のねじ穴4個を埋めた。受け穴8個、下側の長穴4個、レール取付穴5個、通気孔25本。"


def print_shape_7u40(part):
    if part["cat"] != "washers":
        return None
    size = sorted(round(part["box"][a + 3] - part["box"][a], 1) for a in range(3))
    if size == [1.0, 10.0, 10.0]:
        return "washer-round"
    return pad_shape(part)


def build_7u40():
    inputs = P8 / "inputs"
    sums = (inputs / "SHA256SUMS.txt").read_text()
    for line in sums.splitlines():
        digest, name = line.split(maxsplit=1)
        require(sha256((inputs / name.lstrip("*")).read_bytes()) == digest, f"input hash mismatch {name}")
    mapping = read_json(inputs / "dependency-map.json")["7u40"]
    provenance = read_json(inputs / "provenance.json")
    delta_path = P8 / "p8-assembly-delta.json"
    delta = read_json(delta_path)
    raw = read_json(inputs / "7u40/inherited/p5-assembly-input.json")
    roofs = {p["id"]: p for p in read_json(inputs / "7u40/inherited/p6-current-roof-meshes.json")["parts"]}
    derived_path = P8 / "derived/body-panel-meshes.json"
    derived = read_json(derived_path)
    package_bytes, package = package_members(P8_PACKAGE, P8_PACKAGE_SHA)
    verification = json.loads(package["evidence/verification.json"])
    require(verification["revision"] == P8_REVISION and verification["passed"] is True, "P8 verification not passed")
    require(derived["package"]["sha256"] == P8_PACKAGE_SHA, "derived meshes from another package")

    records = raw["parts"]
    require(len(records) == mapping["expected_inherited_record_count"] == 346, "raw record count")
    inherited_removals, corner_removals = set(mapping["remove_part_ids"]), set(delta["remove_part_ids"])
    remove = inherited_removals | corner_removals
    require(delta["revision"] == P8_REVISION and len(inherited_removals) == 40 and len(corner_removals) == 72, "removal lists")
    require(len(remove) == 112 and remove <= {r["id"] for r in records}, "removal lists overlap or name unknown parts")
    replacements = {r["id"]: r for r in delta["replace_parts"]}
    derived_by_id = {p["id"]: p for p in derived["parts"]}
    step_by_id = {p["id"]: p for p in verification["parts"]}

    parts, meshes = [], {}
    for record in records:
        if record["id"] in remove:
            continue
        part = {k: v for k, v in record.items() if k not in ("print", "solids")}
        if record["id"] in replacements and record["id"] in derived_by_id:
            mesh = derived_by_id[record["id"]]
            step = step_by_id[record["id"]]
            require(sha256(package[f"step/{record['id']}.step"]) == mesh["step_sha256"] == step["step_sha256"], f"STEP hash {record['id']}")
            key = f"p8-r01-{record['id']}"
            meshes[key] = {"p": mesh["p"], "i": mesh["i"]}
            box = box_of(mesh["p"])
            for a in range(6):
                require(abs(box[a] - step["assembly_bounds_mm"][a]) < 0.01, f"{record['id']} mesh bounds differ from STEP evidence")
            part.update({"mesh": key, "box": step["assembly_bounds_mm"], "volume": round(step["volume_mm3"], 4),
                         "revision": P8_REVISION, "source": f"package step/{record['id']}.step",
                         "note": panel_note(record["id"])})
        elif record["id"] in roofs:
            roof = roofs[record["id"]]
            key = f"p6-roof-{record['id']}"
            meshes[key] = {"p": roof["p"], "i": roof["i"]}
            part.update({"mesh": key, "box": box_of(roof["p"]), "revision": "P6-PRINTED-5MM-LID-SLOTS",
                         "source": "inputs/7u40/inherited/p6-current-roof-meshes.json",
                         "note": "Retained P6 slotted roof: four 10.5 x 5.5 mm capsule slots."})
        else:
            meshes[record["mesh"]] = raw["meshes"][record["mesh"]]
            part["revision"] = "P5-PRINTED-5MM-TAB-JOINTS-J3 (retained)" if record["group"] != "railUnit" else "shared rail/PCB source (retained)"
            part["source"] = "inputs/7u40/inherited/p5-assembly-input.json"
        parts.append(part)

    require(mapping["expected_current_record_count_if_same_inventory"] == delta["expected_record_count_before"] == 306, "P7 record count")
    require(len(parts) == delta["expected_record_count_after"] == 234, "current record count")
    require(not any("corner" in p["id"] for p in parts), "corner bracket left in the assembly")
    brackets = collections.Counter(p["group"] for p in parts if p["cat"] == "brackets")
    require(brackets == {"body": 8, "lid": 8}, f"bracket counts {brackets}")
    replaced_count = sum(1 for p in parts if p.get("revision") == P8_REVISION)
    require(replaced_count == 6, "six package panels")

    # Print catalogue ---------------------------------------------------------
    retained = inputs / "7u40/current-retained"
    def retained_file(kind, name):
        path = retained / kind / name
        return path.read_bytes(), rel(path)
    prov_by_path = {f["path"]: f for f in provenance["files"]}
    printed = [
        {"id": "front-back-wall", "name": "前後の壁（下側タブ付き）", "assembly_part_ids": ["wall-front", "wall-back"],
         "stl": ("package", "stl/7u40-5mm-front-back-no-corner-brackets-r01.stl"), "step": [("package", "step/wall-front.step"), ("package", "step/wall-back.step")],
         "revision": P8_REVISION, "changed": True, "note": "角の長穴なし。同じSTLを2枚。組立では片方を水平面内で180°回す。鏡像化は不要。"},
        {"id": "floor-half", "name": "底板（受け穴付き）", "assembly_part_ids": ["floor-1", "floor-2"],
         "stl": ("package", "stl/7u40-5mm-floor-bottom-slots-r01.stl"), "step": [("package", "step/floor-1.step"), ("package", "step/floor-2.step")],
         "revision": P8_REVISION, "note": "形状とファイルはP7と同じ。同じSTLを2枚。組立では片方を水平面内で180°回す。"},
        {"id": "wall-left", "name": "左の側板", "assembly_part_ids": ["wall-left"], "stl": ("package", "stl/7u40-5mm-wall-left-no-corner-brackets-r01.stl"), "step": [("package", "step/wall-left.step")],
         "revision": P8_REVISION, "changed": True, "note": "角の長穴なし。45°の平置きに配置済み。"},
        {"id": "wall-right", "name": "右の側板", "assembly_part_ids": ["wall-right"], "stl": ("package", "stl/7u40-5mm-wall-right-no-corner-brackets-r01.stl"), "step": [("package", "step/wall-right.step")],
         "revision": P8_REVISION, "changed": True, "note": "角の長穴なし。45°の平置きに配置済み。"},
        {"id": "lid-edge-front-back", "name": "フタの前後の縁", "assembly_part_ids": ["lid-edge-front", "lid-edge-back"],
         "stl": ("retained", "lid-edge-front.stl"), "step": [("retained", "lid-edge-front.step"), ("retained", "lid-edge-back.step")],
         "note": "前後は同じ形状（STLのバイト列が同一）。2枚印刷する。"},
        {"id": "lid-edge-left-right", "name": "フタの左右の縁", "assembly_part_ids": ["lid-edge-left", "lid-edge-right"],
         "stl": ("retained", "lid-edge-left.stl"), "step": [("retained", "lid-edge-left.step"), ("retained", "lid-edge-right.step")],
         "note": "左右は同じ形状（STLのバイト列が同一）。2枚印刷する。"},
        {"id": "lid-top", "name": "フタ天板（長穴付き）", "assembly_part_ids": ["lid-top-1", "lid-top-2"],
         "stl": ("retained", "lid-top-1.stl"), "step": [("retained", "lid-top-1.step"), ("retained", "lid-top-2.step")],
         "revision": "P6-PRINTED-5MM-LID-SLOTS",
         "note": "P6で確認した同形状の天板を2枚印刷する（lid-top-2は180°回転で一致）。"},
        {"id": "pad-horizontal", "name": "保護パッド 20×12×1 mm（横長）", "shape": "pad-horizontal", "stl": ("retained", "pad-horizontal.stl"), "step": [("retained", "pad-horizontal.step")]},
        {"id": "pad-vertical", "name": "保護パッド 12×20×1 mm（縦長）", "shape": "pad-vertical", "stl": ("retained", "pad-vertical.stl"), "step": [("retained", "pad-vertical.step")]},
        {"id": "washer-round", "name": "丸座金 Ø10×1 mm", "shape": "washer-round", "stl": ("retained", "washer-round.stl"), "step": [("retained", "washer-round.step")]},
    ]
    shape_counts = collections.Counter(print_shape_7u40(p) for p in parts if p["cat"] == "washers")
    raw_shape_counts = collections.Counter(print_shape_7u40(p) for p in records if p["cat"] == "washers")
    require(raw_shape_counts == {"pad-horizontal": 48, "pad-vertical": 48, "washer-round": 28}, f"inherited pad classification {raw_shape_counts}")
    require(shape_counts == {"pad-horizontal": 16, "pad-vertical": 32, "washer-round": 24}, f"current pad counts {shape_counts}")
    by_id = {p["id"]: p for p in parts}
    members, catalogue = {}, []
    for item in printed:
        source_kind, name = item["stl"]
        if source_kind == "package":
            data, source_path, original = package[name], f"{rel(P8_PACKAGE)}#{name}", None
        else:
            data, source_path = retained_file("stl", name)
            original = prov_by_path.get(f"7u40/current-retained/stl/{name}", {}).get("source")
        if "assembly_part_ids" in item:
            ids = item["assembly_part_ids"]
            quantity = len(ids)
        else:
            ids = [p["id"] for p in parts if p["cat"] == "washers" and print_shape_7u40(p) == item["shape"]]
            quantity = shape_counts[item["shape"]]
        for part_id in ids:
            require(part_id in by_id, f"assembly part missing {part_id}")
        member = f"stl/{item['id']}.stl"
        members[member] = data
        step_rows = []
        for step_kind, step_name in item["step"]:
            if step_kind == "package":
                step_data, step_source, step_original = package[step_name], f"{rel(P8_PACKAGE)}#{step_name}", None
            else:
                step_data, step_source = retained_file("step", step_name)
                step_original = prov_by_path.get(f"7u40/current-retained/step/{step_name}", {}).get("source")
            step_member = f"step/{Path(step_name).name}"
            members[step_member] = step_data
            step_rows.append({"member": step_member, "sha256": sha256(step_data), "bytes": len(step_data), "source": step_source,
                              **({"original": step_original} if step_original else {})})
        info = stl_info(data)
        require(info["min_mm"][2] == 0.0, f"{name} not on Z=0")
        catalogue.append({
            "id": item["id"], "name": item["name"], "print_quantity": quantity,
            "optional": item["id"] in ("pad-horizontal", "pad-vertical", "washer-round"),
            "role": "protective pad / washer (home print)" if item["id"].startswith(("pad", "washer")) else "structural printed panel",
            "material": "ASA想定（家庭印刷）。STL自体に材料・設定は含まない。",
            "revision": item.get("revision", "P5-PRINTED-5MM-TAB-JOINTS-J3"), "changed_in_current": item.get("changed", False),
            "stl": {"member": member, "sha256": sha256(data), "bytes": len(data), "source": source_path, **({"original": original} if original else {}),
                    "print_pose": "広い面を下、Z=0。100%・mmで読み込む。", **info},
            "step": step_rows,
            "assembly_part_ids": ids,
            "assembly_boxes_mm": {pid: by_id[pid]["box"] for pid in ids} if len(ids) <= 4 else "see model parts",
            **({"note": item["note"]} if item.get("note") else {}),
        })

    non_printed = collections.Counter()
    for part in parts:
        if part["cat"] in ("panels", "floor", "lidEdges", "lidRoof", "washers"):
            continue
        non_printed[(part["cat"], part["group"], hardware_name("printed-5mm", part))] += 1
    hardware = [{"category": c, "group": g, "name": n, "quantity": q} for (c, g, n), q in sorted(non_printed.items())]

    model = model_document("printed-5mm", P8_NAME, P8_REVISION, parts, meshes, {
        "categories": [{"id": c, "label": label, "group": group} for c, label, group in P8_CATEGORIES],
        "groups": {"body": "本体", "lid": "フタ", "railUnit": "レールユニット"},
        "lid": {"group": "lid", "open_lift_mm": 60, "display_only": True},
        "dimensions": {
            "body": union_box(p["box"] for p in parts if p["group"] == "body" and p["cat"] in ("panels", "floor")),
            "lid": union_box(p["box"] for p in parts if p["cat"] in ("lidEdges", "lidRoof")),
            "closed": union_box(p["box"] for p in parts if p["cat"] in ("panels", "floor", "lidEdges", "lidRoof")),
        },
        "sources": {"package_sha256": P8_PACKAGE_SHA, "raw_inherited_records": 346, "removed_records": len(remove), "replaced_panels": 6,
                    "roof_substitutions": 2, "derived_panel_meshes": rel(derived_path)},
    })

    readme = render_readme_7u40(catalogue, hardware, model)
    members["README.md"] = readme.encode()
    parts_csv = io.StringIO()
    writer = csv.writer(parts_csv, lineterminator="\n")
    writer.writerow(["id", "name", "print_quantity", "optional", "stl", "stl_sha256", "revision"])
    for row in catalogue:
        writer.writerow([row["id"], row["name"], row["print_quantity"], row["optional"], row["stl"]["member"], row["stl"]["sha256"], row["revision"]])
    members["print-parts.csv"] = parts_csv.getvalue().encode()
    hw_csv = io.StringIO()
    writer = csv.writer(hw_csv, lineterminator="\n")
    writer.writerow(["category", "group", "name", "quantity"])
    for row in hardware:
        writer.writerow([row["category"], row["group"], row["name"], row["quantity"]])
    members["hardware-and-retained-parts.csv"] = hw_csv.getvalue().encode()
    members["evidence/p8-verification.json"] = package["evidence/verification.json"]

    registry = {
        "schema": "zudo-case-current-family-1",
        "family": "printed-5mm",
        "display_name": P8_NAME,
        "current_revision": P8_REVISION,
        "status": "current",
        "selected_on": "2026-12-24",
        "selection_basis": "explicit_user_instruction",
        "issue": "https://github.com/Takazudo/zudo-case/issues/167",
        "production_approved": False,
        "publication_policy": "latest-only: superseded P3-P7 reader pages, previews and downloads are no longer published",
        "resource_bundle": BUNDLE,
        "selected_package": {"path": rel(P8_PACKAGE), "sha256": P8_PACKAGE_SHA, "bytes": len(package_bytes),
                             "recorded_checks": {"total": len(verification["checks"]), "passed": sum(1 for c in verification["checks"] if c.get("passed"))},
                             "toolchain": verification["toolchain"]},
        "inputs": {"path": rel(inputs), "dependency_map": rel(inputs / "dependency-map.json"), "provenance": rel(inputs / "provenance.json"),
                   "assembly_delta": {"path": rel(delta_path), "sha256": sha256(delta_path.read_bytes())},
                   "derived_panel_meshes": {"path": rel(derived_path), "sha256": sha256(derived_path.read_bytes()),
                                             "toolchain": derived["toolchain"], "tessellation": derived["tessellation"]}},
        "assembly": {"records": len(parts), "inherited_records": len(records), "removed_records": sorted(remove),
                     "replaced_panels": [r["id"] for r in delta["replace_parts"]], "roof_substitutions": ["lid-top-1", "lid-top-2"],
                     "brackets": {"body": brackets["body"], "lid": brackets["lid"]}, "bounds_mm": model["bounds"],
                     "closed_case_bounds_mm": model["dimensions"]["closed"], "coordinates": model["coordinates"],
                     "pad_classification": "oblong pads: long axis on the panel's second in-plane axis (Z for walls, Y for floor) = pad-vertical, otherwise pad-horizontal; this reproduces the inherited 48/48/28 catalogue"},
        "preview": {"path": "/previews/viewer/zudo-block-v2-7u40hp/", "model": "/previews/viewer/models/zudo-block-v2-7u40hp.json"},
        "downloads": {
            "full_set": {"path": f"/downloads/current/{P8_FULLSET}", "role": "現行の完全な印刷・CADセット（全印刷部品のSTL/STEP、数量表、P8検証記録）"},
            "replacement_panels": {"path": "/downloads/current/7u40-5mm-no-corner-brackets-r01.zip", "sha256": P8_PACKAGE_SHA, "bytes": len(package_bytes),
                                   "role": "補助: 本体パネル6枚（4形状）だけの保存パッケージ（生成コード付き）。完全なセットではない。"},
        },
        "print_catalogue": catalogue,
        "hardware_and_retained_parts": hardware,
        "removed_hardware": {"p7_lower_front_back": mapping["hardware_delta"], "p8_vertical_corners": delta["hardware_delta"]},
        "not_provided": ["3MF/H2D projects (old projects contain obsolete meshes and are not current)"],
        "verification_limits": LIMITS,
    }
    return {
        "model_path": ROOT / "public/previews/viewer/models/zudo-block-v2-7u40hp.json",
        "model": model,
        "registry_path": ROOT / "project/printed-5mm/current.json",
        "registry": registry,
        "fullset_path": ROOT / "public/downloads/current" / P8_FULLSET,
        "fullset_members": members,
        "copies": {ROOT / "public/downloads/current/7u40-5mm-no-corner-brackets-r01.zip": package_bytes},
    }


def render_readme_7u40(catalogue, hardware, model):
    lines = [
        f"# {P8_NAME} — 現行の完全な印刷・CADセット",
        "",
        f"現行版: `{P8_REVISION}`（縦角のL金具と、そのねじ穴なし）。単位はmm。`production_approved: false`。",
        "",
        "このZIPだけで現行のケースの印刷部品をすべて用意できます。旧P3〜P7のファイルは不要です。",
        "",
        "## 印刷する部品",
        "",
        "| STL | 部品 | 印刷数 | 版 |",
        "|---|---|---:|---|",
    ]
    for row in catalogue:
        lines.append(f"| `{row['stl']['member']}` | {row['name']} | {row['print_quantity']} | {row['revision']} |")
    lines += [
        "",
        "STLは広い面を下にしてZ=0に配置済みです。100%・mmで読み込みます。STLに材料・ノズル・積層などの設定は含みません（ASA想定）。",
        "`step/`は組立座標（X幅／Y前後／Z上）のSTEPで、STLとは座標系が異なります。",
        "",
        "## 組立",
        "",
        "1. 各前後板を対応する底板へ上から差し込み、下側タブを受け穴に収めます。",
        "2. 前後の組を中央の0.3 mmのすき間で並べます。",
        "3. 左右の側板を横から合わせ、既存の側面タブを閉じた受け穴へ通します（側板を先に固定すると前後板を差し込めません）。",
        "4. 側板と底板をつなぐL金具8個を保護パッド・座金とともに締結し、レールユニットを取り付けます。",
        "5. フタの縁4枚と長穴付き天板2枚をフタのL金具8個で組み立てます。",
        "",
        "前後板は差し込みだけで位置が決まり、ねじ穴はありません。前後板と側板をつなぐ縦角のL金具8個、そのネジ・ナット16組、保護パッド32枚は使いません。",
        "縦角の金具がない状態での嵌合・剛性・荷重・運搬は現物で未確認です。",
        "",
        "## 金具・既存部品（印刷しないもの）",
        "",
        "| 区分 | グループ | 名称 | 数量 |",
        "|---|---|---|---:|",
    ]
    for row in hardware:
        lines.append(f"| {row['category']} | {row['group']} | {row['name']} | {row['quantity']} |")
    lines += ["", "## 検証の範囲", ""] + [f"- {text}" for text in LIMITS] + [
        "- `evidence/p8-verification.json`は本体パネル6枚の保存パッケージが記録した134項目の検査結果です。",
        "",
        "元リポジトリ: https://github.com/Takazudo/zudo-case",
        "",
    ]
    return "\n".join(lines)


# --------------------------------------------------------------------------- 10BOX

TB = ROOT / "engineering/tenbox-v2/current"
TB_REVISION = "10BOX-V2-FEEDBACK-R03"
TB_PACKAGE = TB / "package/10box-v2-feedback-r03.zip"
TB_PACKAGE_SHA = "d9354d1df46e04a51df95cf0a33eb3de224213196bf7cf2a30a1dd90595c3499"
TB_PARENT_SHA = "51ae0cc7614e609bd3f829bb94da8ba5e1484ce8bdd673798b2c43db39aabbae"
TB_NAME = "10BOX-v2"
TB_FULLSET = "10box-v2-feedback-r03-full-set.zip"
TB_CATEGORIES = [
    ("sides", "左右の側板", "body"), ("ends", "前後パネル", "body"), ("floor", "底板", "body"), ("lidEdges", "蓋の縁", "lid"),
    ("lidRoof", "蓋の天板", "lid"), ("brackets", "L金具", "hardware"), ("hardware", "ネジ・ナット", "hardware"),
    ("washers", "保護座金・座金", "hardware"), ("rails", "レール", "rails"), ("railPCB", "レールフレームPCB", "rails"),
    ("railPads", "パダーPCB", "rails"), ("railHardware", "レール固定金具", "rails"), ("spacers", "8mmスペーサー", "mounts"),
    ("feet", "スタンド", "stand"),
]
TB_RETAINED = {
    "lid-top": {"path": TB / "retained/r8-lid-ledge-01-review/lid-top-single.stl",
                "original": {"commit": "16785a5803fc9c87d1995b2bcf292e00b1a1398d", "path": "public/downloads/candidate/tenbox-v2-r8-lid-ledge-01-review.zip#stl-review/lid-top-single.stl",
                             "archive_sha256": "6db7381ce902eb2c099b52b06550060e48614ac084912875ffcd4ea759edd1e6"},
                "sha256": "ffe4c56801641144d61cc791c6d919d73edc18b97f604be460d67087b05c0d37",
                "print_translation_mm": [158.5, 145.0, -108.0]},
    "spacer": {"path": TB / "retained/r8-lid-ledge-01-review/spacer-8mm-reference.stl",
               "original": {"commit": "16785a5803fc9c87d1995b2bcf292e00b1a1398d", "path": "public/downloads/candidate/tenbox-v2-r8-lid-ledge-01-review.zip#stl-review/spacer-8mm-reference.stl",
                            "archive_sha256": "6db7381ce902eb2c099b52b06550060e48614ac084912875ffcd4ea759edd1e6"},
               "sha256": "5cb1f72b90fe9382648b3393e17e5c9dddc0354c1917fd8a89d2738a7fba72aa"},
    "spacer-step": {"path": TB / "retained/r8-lid-ledge-01-review/spacer-8mm-reference.step",
                    "original": {"commit": "16785a5803fc9c87d1995b2bcf292e00b1a1398d", "path": "public/downloads/candidate/tenbox-v2-r8-lid-ledge-01-review.zip#step/spacer-8mm-reference.step",
                                 "archive_sha256": "6db7381ce902eb2c099b52b06550060e48614ac084912875ffcd4ea759edd1e6"},
                    "sha256": "9d174f857cb865e489a151ec34da0f4422f3d33fbe7797ce79139f1c5edaea29"},
    "stand": {"path": TB / "retained/original-stl/10box-leg-base.stl",
              "original": {"path": "engineering/tenbox-v2/r5/source/10box-v2-r5/source-preserved/10box-leg-base.stl", "commit": "16785a5803fc9c87d1995b2bcf292e00b1a1398d"},
              "sha256": "6080f1acb413f9a0fc04b0cd79b28a036b70d01f9729e43b8c9cf10b337d04c1"},
    "stand-connector": {"path": TB / "retained/original-stl/10box-leg-connector.stl",
                        "original": {"path": "engineering/tenbox-v2/r5/source/10box-v2-r5/source-preserved/10box-leg-connector.stl", "commit": "16785a5803fc9c87d1995b2bcf292e00b1a1398d"},
                        "sha256": "61929fedcde650b06c57c13502cf880e9997dcc3d28abc72cfa467df6b080016"},
}


def build_tenbox():
    package_bytes, package = package_members(TB_PACKAGE, TB_PACKAGE_SHA)
    model_raw = json.loads(package["evidence/assembly-model.json"])
    verification = json.loads(package["evidence/verification.json"])
    require(model_raw["schema"] == "tenbox-feedback-assembly-1" and model_raw["revision"] == TB_REVISION, "assembly schema")
    require(model_raw["units"] == "mm" and model_raw["coordinates"] == "X width / Y front-to-back / Z up", "assembly coordinates")
    require(len(model_raw["parts"]) == 202 and len(model_raw["meshes"]) == 202, "202 parts / meshes")
    require(verification["passed"] is True and len(verification["checks"]) == 312 and all(c.get("passed") for c in verification["checks"]), "312 checks")
    parent = verification["parent_package"]
    require(parent["path"] == rel(TB / "package/10box-v2-feedback-r02.zip")
            and parent["sha256"] == sha256((ROOT / parent["path"]).read_bytes()) == TB_PARENT_SHA
            and parent["additional_rise_mm"] == 10, "R02 parent package")
    require(verification["revision"] == TB_REVISION and verification["production_approved"] is False
            and model_raw["production_approved"] is False, "R03 verification scope")
    lid = verification["lid"]
    require(lid["wall_main_height_after_mm"] == 71 and len(lid["lid_hardware_records_to_translate"]) == 72,
            "R03 walls and fasteners")
    for name, z_min, z_max in (("front", 64.5, 142.99986), ("back", 64.5, 142.99986),
                               ("left", 72.00019, 143), ("right", 72.00019, 143)):
        part = next(p for p in model_raw["parts"] if p["id"] == f"lid-{name}")
        require([round(z, 5) for z in part["box"][2::3]] == [z_min, z_max], f"lid-{name} seat/top")
    clearance = model_raw["lidClearance"]
    for key, expected in {"roof_underside_z_mm": 138, "rail_plane_z_mm": 88.131103,
                          "available_height_mm": 49.868897, "height_above_panel_mm": 47.868897,
                          "nominal_clearance_mm": 22.868897}.items():
        require(abs(clearance[key] - expected) < 1e-6, key)
    for key, item in TB_RETAINED.items():
        require(sha256(item["path"].read_bytes()) == item["sha256"], f"retained input hash {key}")

    parts, meshes = [], {}
    for record in model_raw["parts"]:
        # Mesh positions are already placed; source_matrix_z_up is provenance only and is NOT applied.
        part = {k: v for k, v in record.items() if k != "source_matrix_z_up"}
        part["box"] = [round(v, 6) for v in record["box"]]
        meshes[record["mesh"]] = model_raw["meshes"][record["mesh"]]
        computed = box_of(meshes[record["mesh"]]["p"])
        for a in range(6):
            require(abs(computed[a] - record["box"][a]) < 0.02, f"{record['id']} mesh bounds differ from its record")
        parts.append(part)

    by_id = {p["id"]: p for p in parts}
    brackets = collections.Counter(p["group"] for p in parts if p["cat"] == "brackets")
    require(brackets == {"body": 8, "lid": 8}, f"bracket counts {brackets}")
    require(by_id["lid-top-single"]["box"][2] == 138 and by_id["lid-top-single"]["box"][5] == 143, "roof Z138/143")
    removed = set(model_raw["changes"]["removed_brackets"])
    require(len(removed) == 10 and not removed & set(by_id), "ten lower front/back brackets removed")
    floor_pads = [p for p in parts if p["cat"] == "washers" and "floor washer" in p["name"]]
    require(len(floor_pads) == 8, "eight added floor protective pads")
    floor_bolts = [p for p in parts if p["id"].startswith("floor-bolt-")]
    require(len(floor_bolts) == 8 and all("M5×12" in p["name"] for p in floor_bolts), "eight M5x12 floor bolts")

    # Lid roof: R8 roof STL raised 30 mm is the R03 assembly roof (shape unchanged).
    roof_stl = TB_RETAINED["lid-top"]["path"].read_bytes()
    roof_info = stl_info(roof_stl)
    require(roof_info["min_mm"] == [-158.5, -145.0, 108.0] and roof_info["max_mm"] == [158.5, 145.0, 113.0], "R8 roof bounds")
    r03_roof = box_of(meshes[by_id["lid-top-single"]["mesh"]]["p"])
    require([round(v, 3) for v in r03_roof] == [-158.5, -145.0, 138.0, 158.5, 145.0, 143.0], "R03 roof = R8 roof + 30 mm")
    require(verification["reused_roof"] == {"shape_changed": False, "assembly_translation_mm": [0, 0, 30], "reprint_required": False}, "roof reuse")
    roof_print = translate_stl(roof_stl, TB_RETAINED["lid-top"]["print_translation_mm"], b"10BOX-v2 lid-top-single print pose: R8 roof translated to Z0")
    roof_print_info = stl_info(roof_print)
    require(roof_print_info["min_mm"][2] == 0.0 and abs(roof_print_info["max_mm"][2] - 5.0) < 1e-4, "roof print pose")

    print_files = {row["file"]: row for row in verification["print_files"]}
    stl_rows = [
        ("body-front", "本体・前パネル", "stl/10box-v2-body-front-r03.stl", ["body-front"]),
        ("body-back", "本体・後パネル", "stl/10box-v2-body-back-r03.stl", ["body-back"]),
        ("body-left", "本体・左側板", "stl/10box-v2-body-left-r03.stl", ["body-left"]),
        ("body-right", "本体・右側板", "stl/10box-v2-body-right-r03.stl", ["body-right"]),
        ("floor-common", "共通底板（前後共通）", "stl/10box-v2-floor-common-r03.stl", ["body-bottom-front", "body-bottom-back"]),
        ("lid-front-back", "蓋の前後縁（共通）", "stl/10box-v2-lid-frontback-r03.stl", ["lid-front", "lid-back"]),
        ("lid-sides", "蓋の左右縁（共通）", "stl/10box-v2-lid-sides-r03.stl", ["lid-left", "lid-right"]),
    ]
    members, catalogue = {}, []
    for shape_id, name, member, ids in stl_rows:
        data = package[member]
        row = print_files[member]
        require(row["sha256"] == sha256(data) and row["quantity"] == len(ids), f"{member} verification row")
        out = f"stl/{Path(member).name}"
        members[out] = data
        catalogue.append({"id": shape_id, "name": name, "print_quantity": len(ids), "optional": False, "role": "printed panel",
                          "revision": TB_REVISION, "changed_in_current": shape_id in ("lid-front-back", "lid-sides"),
                          "stl": {"member": out, "sha256": sha256(data), "bytes": len(data), "source": f"{rel(TB_PACKAGE)}#{member}",
                                  "print_pose": "広い外側面を下、Z=0、45°（底板は−45°）配置済み。追加で回転させない。", **stl_info(data)},
                          "assembly_part_ids": ids, "assembly_boxes_mm": {pid: by_id[pid]["box"] for pid in ids}})
    retained_rows = [
        ("lid-top", "蓋の天板（317×290×5 mm、形状は変更なし）", roof_print, "10box-v2-lid-top-single.stl", ["lid-top-single"], "R8-LID-LEDGE-01 (retained; assembly position +30 mm)",
         "R8の組立座標のSTLを(+158.5, +145, −108) mm平行移動してZ=0へ置いた印刷姿勢。形状は同一。"),
        ("stand", "スタンドの脚（左右共通）", TB_RETAINED["stand"]["path"].read_bytes(), "10box-leg-base.stl", ["stand-left", "stand-right"], "original supplied STL (retained)", None),
        ("stand-connector", "スタンドの連結パネル（前後共通）", TB_RETAINED["stand-connector"]["path"].read_bytes(), "10box-leg-connector.stl", ["stand-connector-front", "stand-connector-back"], "original supplied STL (retained)", None),
        ("spacer-8mm", "8 mmスペーサー OD10/ID5.5", TB_RETAINED["spacer"]["path"].read_bytes(), "spacer-8mm.stl", [p["id"] for p in parts if p["cat"] == "spacers"], "R8-LID-LEDGE-01 (retained)", None),
    ]
    for shape_id, name, data, filename, ids, revision, note in retained_rows:
        out = f"stl/{filename}"
        members[out] = data
        source_key = {"lid-top": "lid-top", "stand": "stand", "stand-connector": "stand-connector", "spacer-8mm": "spacer"}[shape_id]
        info = stl_info(data)
        require(abs(info["min_mm"][2]) < 1e-6, f"{filename} not on Z=0")
        catalogue.append({"id": shape_id, "name": name, "print_quantity": len(ids), "optional": False,
                          "role": "printed part (unchanged geometry)", "revision": revision, "changed_in_current": False,
                          "stl": {"member": out, "sha256": sha256(data), "bytes": len(data), "source": rel(TB_RETAINED[source_key]["path"]),
                                  "original": TB_RETAINED[source_key]["original"], "print_pose": "広い面を下、Z=0。", **info},
                          "assembly_part_ids": ids, "assembly_boxes_mm": {pid: by_id[pid]["box"] for pid in ids},
                          **({"note": note} if note else {})})
    for name, data in package.items():
        if name.startswith("step/"):
            members[name] = data
    members["step/spacer-8mm-reference.step"] = TB_RETAINED["spacer-step"]["path"].read_bytes()
    members["evidence/r03-verification.json"] = package["evidence/verification.json"]
    members["evidence/fastener-schedule-r8-reference.json"] = package["source/reference/fastener-schedule.json"]

    non_printed = collections.Counter()
    printed_ids = {pid for row in catalogue for pid in row["assembly_part_ids"]}
    for part in parts:
        if part["id"] in printed_ids:
            continue
        non_printed[(part["cat"], part["group"], hardware_name("tenbox-v2", part))] += 1
    hardware = [{"category": c, "group": g, "name": n, "quantity": q} for (c, g, n), q in sorted(non_printed.items())]

    model = model_document("tenbox-v2", TB_NAME, TB_REVISION, parts, meshes, {
        "categories": [{"id": c, "label": label, "group": group} for c, label, group in TB_CATEGORIES],
        "groups": {"body": "本体", "lid": "蓋", "rails": "レール", "mounts": "スペーサー", "stand": "スタンド"},
        "lid": {"group": "lid", "open_lift_mm": 90, "display_only": True},
        "lidClearance": model_raw["lidClearance"],
        "dimensions": {
            "body": union_box(p["box"] for p in parts if p["cat"] in ("sides", "ends", "floor")),
            "lid": union_box(p["box"] for p in parts if p["cat"] in ("lidEdges", "lidRoof")),
            "closed": union_box(p["box"] for p in parts if p["cat"] in ("sides", "ends", "floor", "lidEdges", "lidRoof")),
            "stand": union_box(p["box"] for p in parts if p["group"] == "stand"),
        },
        "sources": {"package_sha256": TB_PACKAGE_SHA, "assembly_member": "evidence/assembly-model.json",
                    "source_matrix_z_up": "omitted: provenance only, already applied to the placed meshes"},
        "changes": model_raw["changes"],
    })

    readme = render_readme_tenbox(catalogue, hardware)
    members["README.md"] = readme.encode()
    parts_csv = io.StringIO()
    writer = csv.writer(parts_csv, lineterminator="\n")
    writer.writerow(["id", "name", "print_quantity", "stl", "stl_sha256", "revision"])
    for row in catalogue:
        writer.writerow([row["id"], row["name"], row["print_quantity"], row["stl"]["member"], row["stl"]["sha256"], row["revision"]])
    members["print-parts.csv"] = parts_csv.getvalue().encode()
    hw_csv = io.StringIO()
    writer = csv.writer(hw_csv, lineterminator="\n")
    writer.writerow(["category", "group", "name", "quantity"])
    for row in hardware:
        writer.writerow([row["category"], row["group"], row["name"], row["quantity"]])
    members["hardware-and-retained-parts.csv"] = hw_csv.getvalue().encode()

    registry = {
        "schema": "zudo-case-current-family-1",
        "family": "tenbox-v2",
        "display_name": TB_NAME,
        "current_revision": TB_REVISION,
        "status": "current",
        "development_stage": "ongoing_prototype",
        "selected_on": "2026-12-27",
        "selection_basis": "explicit_user_instruction",
        "issue": "https://github.com/Takazudo/zudo-case/issues/175",
        "production_approved": False,
        "publication_policy": "latest-only: no superseded reader pages, previews or downloads",
        "parent_package": parent,
        "resource_bundle": {**BUNDLE, "role": "historical parent input only"},
        "selected_package": {"path": rel(TB_PACKAGE), "sha256": TB_PACKAGE_SHA, "bytes": len(package_bytes),
                             "recorded_checks": {"total": len(verification["checks"]), "passed": sum(1 for c in verification["checks"] if c.get("passed"))},
                             "toolchain": verification["toolchain"], "base_revision": verification["base_revision"]},
        "not_selected": ["10BOX-V2-BOTTOM-TABS-R01"],
        "retained_inputs": {k: {"path": rel(v["path"]), "sha256": v["sha256"], "original": v["original"]} for k, v in TB_RETAINED.items()},
        "assembly": {"records": len(parts), "meshes": len(meshes), "schema": model_raw["schema"], "bounds_mm": model["bounds"],
                     "closed_case_bounds_mm": model["dimensions"]["closed"], "coordinates": model["coordinates"],
                     "brackets": {"body": brackets["body"], "lid": brackets["lid"]}, "removed_brackets": sorted(removed),
                     "wall_main_height_mm": 71, "roof_underside_z_mm": 138, "roof_top_z_mm": 143, "lid_clearance": model_raw["lidClearance"],
                     "floor_protective_pads_added": 8, "floor_bolts": "M5×12 ×8 (was M5×10)"},
        "preview": {"path": "/previews/viewer/tenbox-v2/", "model": "/previews/viewer/models/tenbox-v2.json"},
        "downloads": {
            "full_set": {"path": f"/downloads/current/{TB_FULLSET}", "role": "現行の完全な印刷・CADセット（全印刷部品のSTL、組立座標STEP、数量表、R03検証記録）"},
            "replacement_panels": {"path": "/downloads/current/10box-v2-feedback-r03.zip", "sha256": TB_PACKAGE_SHA, "bytes": len(package_bytes),
                                   "role": "本体6枚と蓋の縁4枚の保存パッケージ（7形状・生成コード付き）。印刷形状の変更は蓋の縁2形状・4枚。"},
        },
        "print_catalogue": catalogue,
        "hardware_and_retained_parts": hardware,
        "not_provided": ["3MF/H2D projects (old projects contain obsolete meshes and are not current)"],
        "verification_limits": LIMITS,
    }
    return {
        "model_path": ROOT / "public/previews/viewer/models/tenbox-v2.json",
        "model": model,
        "registry_path": ROOT / "project/tenbox-v2/current.json",
        "registry": registry,
        "fullset_path": ROOT / "public/downloads/current" / TB_FULLSET,
        "fullset_members": members,
        "copies": {ROOT / "public/downloads/current/10box-v2-feedback-r03.zip": package_bytes},
    }


def render_readme_tenbox(catalogue, hardware):
    lines = [
        f"# {TB_NAME} — 現行の完全な印刷・CADセット",
        "",
        f"現行版: `{TB_REVISION}`。単位はmm。`production_approved: false`。",
        "",
        "このZIPだけで現行の10BOX-v2の印刷部品をすべて用意できます。旧R5〜R8・R8-LID-LEDGE-01のファイルは不要です。",
        "",
        "## 印刷する部品",
        "",
        "| STL | 部品 | 印刷数 | 版 |",
        "|---|---|---:|---|",
    ]
    for row in catalogue:
        lines.append(f"| `{row['stl']['member']}` | {row['name']} | {row['print_quantity']} | {row['revision']} |")
    lines += [
        "",
        "R03の7形状は斜め45°（底板は−45°）の印刷姿勢で配置済みです。追加で回転させず、ベッドの中央へ置きます。底板はブリムなしが前提です。",
        "天板・スタンド・スペーサーは形状を変えていません。天板は組立位置だけ前版から10 mm上がり、下面Z138、上面Z143です。蓋の主壁は71 mmです。",
        "STLに素材・ノズル・ブリム・サポートの設定は入りません。",
        "",
        "## 組立",
        "",
        "1. 前パネルと前底板、後パネルと後底板を、それぞれ先に差し込みます（各3か所のタブ）。",
        "2. 前後底板を36 mmの高さ差で並べます。共通底板は180°回転して使います。",
        "3. 左右側板を横から取り付け、既存のタブと受け穴を合わせます。",
        "4. 深さ0.5 mmの座に1 mm保護座金を置き、側面のL字金具8個を取り付けます。底板側はM5×12です。",
        "5. レールフレーム、8 mmスペーサー、スタンドを取り付けます。",
        "6. 高くした蓋の縁4枚と天板を、蓋のL字金具8個で組み立てます。",
        "",
        "## 金具・既存部品（印刷しないもの）",
        "",
        "| 区分 | グループ | 名称 | 数量 |",
        "|---|---|---|---:|",
    ]
    for row in hardware:
        lines.append(f"| {row['category']} | {row['group']} | {row['name']} | {row['quantity']} |")
    lines += ["", "## 検証の範囲", ""] + [f"- {text}" for text in LIMITS] + [
        "- `evidence/r03-verification.json`は保存パッケージが記録した312項目の検査結果です。",
        "- `evidence/fastener-schedule-r8-reference.json`はR03の入力として固定したR8の締結表です。現行の締結（底板側M5×12など）は上の表とverificationが優先します。",
        "",
        "元リポジトリ: https://github.com/Takazudo/zudo-case",
        "",
    ]
    return "\n".join(lines)


# --------------------------------------------------------------------------- main

def outputs(result):
    model_bytes = dump_compact(result["model"])
    fullset = make_zip(result["fullset_members"])
    return model_bytes, fullset


def finalize_registry(result, fullset_bytes_on_disk: bytes, model_bytes: bytes):
    registry = result["registry"]
    registry["downloads"]["full_set"].update({"sha256": sha256(fullset_bytes_on_disk), "bytes": len(fullset_bytes_on_disk),
                                               "members": len(result["fullset_members"])})
    registry["preview"]["model_sha256"] = sha256(model_bytes)
    registry["preview"]["model_bytes"] = len(model_bytes)
    return dump_json(registry)


def check_zip_members(path: Path, expected: dict[str, bytes]) -> list[str]:
    errors = []
    try:
        archive = zipfile.ZipFile(path)
    except (FileNotFoundError, zipfile.BadZipFile) as error:
        return [f"{rel(path)}: {error}"]
    names = sorted(n for n in archive.namelist() if not n.endswith("/"))
    if names != sorted(expected):
        errors.append(f"{rel(path)}: member list differs")
    for name in expected:
        if name in names and archive.read(name) != expected[name]:
            errors.append(f"{rel(path)}: {name} differs")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--family", choices=["printed-5mm", "tenbox-v2"], action="append")
    args = parser.parse_args()
    families = args.family or ["printed-5mm", "tenbox-v2"]
    errors = []
    for family in families:
        result = build_7u40() if family == "printed-5mm" else build_tenbox()
        model_bytes, fullset = outputs(result)
        if args.check:
            current_model = result["model_path"].read_bytes() if result["model_path"].exists() else b""
            if current_model != model_bytes:
                errors.append(f"{rel(result['model_path'])} differs; run scripts/build-current-cases.py")
            errors += check_zip_members(result["fullset_path"], result["fullset_members"])
            disk = result["fullset_path"].read_bytes() if result["fullset_path"].exists() else b""
            registry = finalize_registry(result, disk, model_bytes)
            if not result["registry_path"].exists() or result["registry_path"].read_bytes() != registry:
                errors.append(f"{rel(result['registry_path'])} differs")
            for path, data in result["copies"].items():
                if not path.exists() or path.read_bytes() != data:
                    errors.append(f"{rel(path)} is not the exact saved package")
        else:
            result["model_path"].parent.mkdir(parents=True, exist_ok=True)
            result["model_path"].write_bytes(model_bytes)
            result["fullset_path"].parent.mkdir(parents=True, exist_ok=True)
            existing = result["fullset_path"].read_bytes() if result["fullset_path"].exists() else None
            if existing is None or check_zip_members(result["fullset_path"], result["fullset_members"]):
                result["fullset_path"].write_bytes(fullset)
            for path, data in result["copies"].items():
                path.write_bytes(data)
            result["registry_path"].parent.mkdir(parents=True, exist_ok=True)
            result["registry_path"].write_bytes(finalize_registry(result, result["fullset_path"].read_bytes(), model_bytes))
        print(f"{family}: {result['model']['part_count']} parts / {result['model']['mesh_count']} meshes; "
              f"{len(result['fullset_members'])} full-set members; bounds {result['model']['bounds']}")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("OK" if args.check else "written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
