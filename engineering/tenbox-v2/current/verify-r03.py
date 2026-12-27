"""Compare published CAD with the pinned parent, independently of the generator."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq
import numpy as np

ROOT = Path(__file__).resolve().parent
PARENT = ROOT / "package/10box-v2-feedback-r02.zip"
CURRENT = ROOT / "package/10box-v2-feedback-r03.zip"
PARENT_SHA = "51ae0cc7614e609bd3f829bb94da8ba5e1484ce8bdd673798b2c43db39aabbae"
WALLS = ("lid-front", "lid-back", "lid-left", "lid-right")


def same(a, b, label):
    delta = a.cut(b).Volume() + b.cut(a).Volume()
    if delta > 1e-5:
        raise ValueError(f"{label}: symmetric difference {delta} mm³")
    return delta


def step(archive, name, directory):
    path = Path(directory) / "part.step"
    path.write_bytes(archive.read(f"step/{name}.step"))
    solid = cq.importers.importStep(str(path)).val()
    if not solid.isValid() or len(solid.Solids()) != 1:
        raise ValueError(name)
    return solid


def verify_walls(old, new, directory):
    # The split is deliberately inside the straight band, away from the
    # generator's Z82 cut. Upper features include every mounting slot and window.
    def slab(lo, hi):
        return cq.Solid.makeBox(400, 400, hi - lo, (-200, -200, lo))

    for name in WALLS:
        a, b = (step(z, name, directory) for z in (old, new))
        low = a.intersect(slab(0, 90))
        upper = a.intersect(slab(90, 200))
        cap = [f for f in low.Faces() if abs(f.Center().z - 90) < 1e-6]
        if len(cap) != 1 or cap[0].innerWires():
            raise ValueError(f"{name}: interrupted cross section")
        band = cq.Solid.extrudeLinear(cap[0].outerWire(), [], (0, 0, 10))
        errors = [
            same(low, b.intersect(slab(0, 90)), name + " seat"),
            same(band, b.intersect(slab(90, 100)), name + " straight band"),
            same(upper.translate((0, 0, 10)), b.intersect(slab(100, 200)), name + " slots"),
        ]
        print(name, "lower/band/upper symmetric differences (mm³)", errors)
    roof = "lid-top-single"
    same(step(old, roof, directory).translate((0, 0, 10)), step(new, roof, directory), roof)


def verify_bolts(new, parts, directory):
    """Pass a nominal Ø5 shaft through every wall and roof slot, using placed bolt axes."""
    panels = {name: step(new, name, directory) for name in (*WALLS, "lid-top-single")}
    seen = set()
    for p in parts:
        if p["group"] != "lid" or p.get("fastenerRole") != "bolt":
            continue
        roof = p["fastenerAxis"] == "roof"
        panel = "lid-top-single" if roof else p["attachmentWall"]
        axis = 2 if roof else (0 if panel in ("lid-left", "lid-right") else 1)
        lo, hi = np.reshape(p["box"], (2, 3))
        origin = (lo + hi) / 2
        origin[axis] = lo[axis]
        shaft = cq.Solid.makeCylinder(2.5, hi[axis] - lo[axis], tuple(origin), tuple(np.eye(3)[axis]))
        if panels[panel].intersect(shaft).Volume() > 1e-5:
            raise ValueError(f'{p["id"]} intersects {panel}')
        seen.add((p["attachmentBracket"], p["fastenerAxis"]))
    if seen != {(f"bracket-lid-{i}", a) for i in range(1, 9) for a in ("wall", "roof")}:
        raise ValueError(seen)
    print("16 nominal M5 shafts clear printed wall and roof slots")


def main():
    if hashlib.sha256(PARENT.read_bytes()).hexdigest() != PARENT_SHA:
        raise ValueError("R02 input changed")
    with ZipFile(PARENT) as old, ZipFile(CURRENT) as new, TemporaryDirectory() as directory:
        verify_walls(old, new, directory)
        for name in old.namelist():
            if name.startswith(("step/body-", "stl/10box-v2-body-", "stl/10box-v2-floor-", "source/reference/")):
                if old.read(name) != new.read(name.replace("-r02.stl", "-r03.stl")):
                    raise ValueError(name)
        a, b = (json.loads(z.read("evidence/assembly-model.json")) for z in (old, new))
        verify_bolts(new, b["parts"], directory)
        prior = {p["id"]: p for p in a["parts"]}
        counts = {"fixed": 0, "translated": 0, "walls": 0}
        for p in b["parts"]:
            q = prior.pop(p["id"])
            if q["id"] in WALLS:
                counts["walls"] += 1
                continue
            shift = 10 if q["group"] == "lid" else 0
            counts["translated" if shift else "fixed"] += 1
            left, right = a["meshes"][q["mesh"]], b["meshes"][p["mesh"]]
            if left["i"] != right["i"]:
                raise ValueError(p["id"])
            for src, dst in [(left["p"], right["p"]), (q["box"], p["box"])]:
                np.testing.assert_allclose(np.reshape(src, (-1, 3)) + [0, 0, shift],
                                           np.reshape(dst, (-1, 3)), atol=1e-7, rtol=0, err_msg=p["id"])
        if prior or counts != {"fixed": 125, "translated": 73, "walls": 4}:
            raise ValueError(counts)
        print(counts)


if __name__ == "__main__":
    main()
