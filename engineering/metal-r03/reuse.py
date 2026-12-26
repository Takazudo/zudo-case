"""Compare geometry in local datums. Part filenames are not evidence of equality."""

from pathlib import Path
import json
import numpy as np
import cadquery as cq
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib

here = Path(__file__).resolve().parent
base = here.parent / "r15-no-corner-brackets-01" / "out"


def zero(path):
    shape = cq.importers.importStep(str(path)).val()
    bb = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape.wrapped, bb, False, False)
    x, y, z, x1, y1, z1 = bb.Get()
    return shape.translate((-x, -y, -z)), np.array([x1 - x, y1 - y, z1 - z])


def compare(first, second, a, b):
    result = {}
    for folder in ("aluminum", "PA12"):
        for dest in sorted((second / folder).glob("*.step")):
            source = first / ("pa12" if first == base and folder == "PA12" else folder) / dest.name
            if not source.exists():
                continue
            s, ds = zero(source)
            t, dt = zero(dest)
            if np.max(np.abs(ds - dt)) < 1e-5 and abs(s.Volume() - t.Volume()) < 1e-4:
                diff = s.cut(t).Volume() + t.cut(s).Volume()
                if diff < 1e-5:
                    result[dest.stem] = round(diff, 8)
    print(a, b, len(result), list(result))
    return dict(source=a, target=b, same_shape_mm3=result)


if __name__ == "__main__":
    x = here / "out/7u60-metal"
    y = here / "out/10box-metal"
    a = here / "out/3u84-metal"
    b = here / "out/7u84-metal"
    checks = [
        compare(base, x, "7u40 R15", "7u60-metal"),
        compare(base, b, "7u40 R15", "7u84-metal"),
        compare(x, b, "7u60-metal", "7u84-metal"),
        compare(a, b, "3u84-metal", "7u84-metal"),
        compare(x, y, "7u60-metal", "10box-metal"),
    ]
    for c in checks[:3]:
        assert {"panel-left", "panel-right"}.issubset(c["same_shape_mm3"])
    (here / "out/reuse.json").write_text(json.dumps(checks, indent=2) + "\n")
