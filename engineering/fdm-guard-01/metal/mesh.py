"""Reversible print frames, STL readback and per-component glTF."""

import json
import re
import struct
from collections import Counter, defaultdict
from hashlib import sha256

import cadquery as cq
import numpy as np
from audit import check, stl
from scipy.spatial import ConvexHull


def digest(data):
    return sha256(data).hexdigest()


def write_json(path, obj):
    path.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


def points(shape):
    verts, faces = shape.tessellate(0.003, 0.08)
    return np.asarray([p.toTuple() for p in verts])[faces]


def pose(face, tri):
    # The minimum margin along either axis sets the conservative fit.
    n = -face.normal
    u = np.eye(3)[face.u]
    frame = np.stack([u, np.cross(n, u), n])
    xy = tri.reshape(-1, 3) @ frame[:2].T
    hull = xy[ConvexHull(xy).vertices]
    radians = np.deg2rad(np.arange(18000) / 100)
    c, s = np.cos(radians), np.sin(radians)
    matrices = np.stack([c, -s, s, c], 1).reshape(-1, 2, 2)
    spans = np.ptp(matrices @ hull.T, axis=2)
    margins = ([294, 314] - spans) / 2
    best = int(np.argmax(margins.min(axis=1)))
    k = next((j for j in (0, 9000) if margins[j].min() >= -1e-7), best)
    frame[:2] = matrices[k] @ frame[:2]
    tr = np.eye(4)
    tr[:3, :3] = frame
    tr[:3, 3] = -np.min(tri.reshape(-1, 3) @ frame.T, axis=0)
    return tr, {
        "angleDeg": k / 100,
        "marginPerSideMm": margins[k].round(5).tolist(),
        "footprintMm": spans[k].round(5).tolist(),
        "brimMm": 3,
    }


def inspect(data, original, T, volume):
    tri = stl(data)
    normals = np.ndarray((len(tri), 3), "<f4", buffer=data, offset=84, strides=(50, 4))
    a, b, c = tri.transpose(1, 0, 2)
    cross = np.cross(b - a, c - a)
    areas = np.linalg.norm(cross, axis=1)
    vol = np.sum(a * cross) / 6
    check(
        vol > 0 and abs(vol - volume) < volume * 0.0004 and areas.min() > 1e-9,
        ("volume", vol, volume, areas.min()),
    )
    check(np.min(np.sum(normals * cross, axis=1) / areas) > 0.99999, "STL normal")
    _, idx = np.unique(tri.reshape(-1, 3), axis=0, return_inverse=True)
    edges = Counter()
    graph = defaultdict(set)
    for x, y, z in idx.reshape(-1, 3):
        for i, j in [(x, y), (y, z), (z, x)]:
            edges[i, j] += 1
            graph[i].add(j)
    check(all(edges[i, j] == edges[j, i] == 1 for i, j in edges), "boundary")
    seen = set()
    todo = [0]
    while todo:
        item = todo.pop()
        if item not in seen:
            seen.add(item)
            todo.extend(graph[item] - seen)
    check(len(seen) == len(graph), "disconnected mesh")
    bed = areas[(tri[:, :, 2] == 0).all(axis=1)].sum() / 2
    dims = np.ptp(tri.reshape(-1, 3), axis=0)
    check(
        bed > 100 and tri[:, :, 2].min() == 0 and (dims[:2] <= [294, 314]).all(),
        ("bed", bed, dims),
    )
    err = np.max(abs((tri - T[:3, 3]) @ T[:3, :3] - original))
    check(err < 0.00004, "inverse transform")
    return dims.round(5).tolist(), {
        "volumeMm3": round(vol, 5),
        "contactMm2": round(bed, 5),
        "triangles": len(tri),
        "inverseErrorMm": round(err, 8),
        "closedComponents": 1,
    }


def export(folder, name, face, solid, reason, axes):
    path = folder / (name + ".step")
    cq.exporters.export(solid, str(path))
    raw = re.sub(
        r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", "1980-01-01T00:00:00", path.read_text()
    )
    path.write_text(
        re.sub(
            r"Open CASCADE STEP translator ([0-9.]+) [0-9]+",
            r"Open CASCADE STEP translator \1 0",
            raw,
        )
    )
    rebuilt = cq.importers.importStep(str(path)).val()
    check(
        rebuilt.isValid()
        and len(rebuilt.Solids()) == 1
        and abs(rebuilt.Volume() - solid.Volume()) < 0.001,
        path,
    )
    tri = points(rebuilt)
    transform, fit = pose(face, tri)
    print_tri = (tri @ transform[:3, :3].T + transform[:3, 3]).round(7).astype("<f4")
    a, b, c = print_tri.astype(float).transpose(1, 0, 2)
    normals = np.cross(b - a, c - a)
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    records = np.zeros(
        len(tri), dtype=[("normal", "<3f"), ("v", "<9f"), ("attr", "<u2")]
    )
    records["normal"] = normals
    records["v"] = print_tri.reshape(-1, 9)
    target = path.with_suffix(".stl")
    target.write_bytes(
        struct.pack("<80sI", b"FDM-GUARD-01 mm Z0", len(tri)) + records.tobytes()
    )
    data = target.read_bytes()
    dims, test = inspect(data, tri, transform, rebuilt.Volume())
    return (
        rebuilt,
        tri,
        {
            "id": name,
            "role": "guard",
            "qty": 1,
            "stl": f"{folder.name}/{target.name}",
            "step": f"{folder.name}/{path.name}",
            "sha256": digest(data),
            "stepSha256": digest(path.read_bytes()),
            "printTransform": transform.round(12).tolist(),
            "assemblyTransform": np.linalg.inv(transform).round(12).tolist(),
            "bboxMm": dims,
            "splitReason": reason,
            "fixingAxesMm": axes,
            "placement": fit,
            "mesh": test,
            "explode": (face.normal[[0, 2, 1]] * [1, 1, -1]).tolist(),
        },
    )


COLORS = {
    "bearing": [0.14, 0.19, 0.21],
    "sheet": [0.29, 0.34, 0.38],
    "guard": [0.052, 0.069, 0.095],
    "rail": [0.48, 0.54, 0.57],
    "pcb": [0.032, 0.21, 0.17],
    "hardware": [0.5, 0.56, 0.6],
    "washer": [0.04, 0.44, 0.4],
    "small": [0.99, 0.35, 0.04],
    "lid": [0.16, 0.23, 0.33],
    "base": [0.1, 0.12, 0.16],
}


def glb(path, items):
    # One node per actual placement. Reuse common bodies and lids between comparisons.
    data = bytearray()
    nodes, meshes, views, accessors = [], [], [], []

    def accessor(a):
        k = len(views)
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": a.nbytes})
        data.extend(a.tobytes())
        attr = {
            "bufferView": k,
            "componentType": 5126 if a.ndim == 2 else 5125,
            "count": len(a),
            "type": "VEC3" if a.ndim == 2 else "SCALAR",
        }
        if a.ndim == 2:
            attr.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        accessors.append(attr)
        return k

    library = {}
    basis = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
    for name, role, group, direction, tri, *instance in items:
        node = {
            "name": name,
            "extras": {"role": role, "group": group, "explode": direction},
        }
        nodes.append(node)
        if instance:
            key, placement = instance
            transform = np.eye(4)
            transform[:3, :3] = basis @ placement[:, :3] @ basis.T
            transform[:3, 3] = 0.001 * basis @ placement[:, 3]
            node["matrix"] = transform.T.ravel().tolist()
            if (key, role) in library:
                node["mesh"] = library[key, role]
                continue
            library[key, role] = len(meshes)
        node["mesh"] = len(meshes)
        xyz = tri.reshape(-1, 3)[:, [0, 2, 1]] * [0.001, 0.001, -0.001]
        pts, idx = np.unique(xyz.astype("<f4"), axis=0, return_inverse=True)
        mat = list(COLORS).index(role)
        mesh = {
            "primitives": [
                {
                    "attributes": {"POSITION": accessor(pts)},
                    "indices": accessor(idx.ravel().astype("<u4")),
                    "material": mat,
                }
            ]
        }
        meshes.append(mesh)

    doc = {
        "asset": {"version": "2.0", "generator": "FDM-GUARD-01"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "meshes": meshes,
        "nodes": nodes,
        "materials": [
            {
                "name": role,
                "pbrMetallicRoughness": {
                    "baseColorFactor": color + [1],
                    "metallicFactor": 0.45
                    if role in ("sheet", "hardware", "rail")
                    else 0.03,
                    "roughnessFactor": 0.62,
                },
            }
            for role, color in COLORS.items()
        ],
        "buffers": [{"byteLength": len(data)}],
        "bufferViews": views,
        "accessors": accessors,
    }
    raw = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    raw += b" " * (-len(raw) % 4)
    path.write_bytes(
        struct.pack(
            "<4sIIII", b"glTF", 2, 28 + len(raw) + len(data), len(raw), 0x4E4F534A
        )
        + raw
        + struct.pack("<I4s", len(data), b"BIN\0")
        + data
    )
    check(path.stat().st_size < 25 * 1024**2, path)
    return {
        "path": path.parent.name + "/" + path.name,
        "sha256": digest(path.read_bytes()),
        "nodes": len(nodes),
    }
