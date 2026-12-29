"""Independent underside comparison from the delivered part layers, excluding feet hardware."""

import json
import struct

import numpy as np
from audit import check

from analysis import metric, shadow


def meshes(path, prefix=""):
    data = path.read_bytes()
    n = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + n])

    def field(key, dtype):
        accessor = doc["accessors"][key]
        view = doc["bufferViews"][accessor["bufferView"]]
        return np.frombuffer(
            data, dtype, offset=28 + n + view["byteOffset"], count=accessor["count"]
        )

    for node in doc["nodes"]:
        if not node["name"].startswith(prefix):
            continue
        primitive = doc["meshes"][node["mesh"]]["primitives"][0]
        local = field(primitive["attributes"]["POSITION"], "(3,)<f4").astype(float)
        index = field(primitive["indices"], "<u4")
        tr = np.array(node.get("matrix", np.eye(4).ravel())).reshape(4, 4).T
        world = local @ tr[:3, :3].T + tr[:3, 3]
        xyz = (world[:, [0, 2, 1]] * [1000, -1000, 1000]).round(4)
        yield node["name"], xyz[index].reshape(-1, 3, 3)


def floor_panels(folder):
    panels = list(meshes(folder / "body.glb", "panel-floor"))
    check(len(panels) == (2 if folder.name.startswith("10box") else 1), "bottom count")
    layers = {}
    for version in ("before", "after"):
        guards = [tri for _, tri in meshes(folder / (version + ".glb"))]
        layers[version] = []
        for name, plate in panels:
            z = plate[:, :, 2].min()
            check(z in (0, 36) and np.ptp(plate[:, :, 2]) == 1.5, name)
            outer = shadow([plate], 2, -1, z + 0.01)
            visible = shadow(guards, 2, -1, z)
            layers[version].append(
                {
                    "id": name,
                    "zMm": float(z),
                    **metric(outer.area, outer.intersection(visible).area),
                }
            )
    return layers
