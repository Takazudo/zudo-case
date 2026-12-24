"""Tessellate the six P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01 assembly STEP panels.

Run with the package's own locked environment (Python 3.13 / CadQuery 2.8.0):

    uv sync --locked --project <extracted package>/source
    uv run --locked --project <extracted package>/source \
        python engineering/printed-5mm/current/tools/tessellate_body_panels.py [--check]

With --check the committed derived/body-panel-meshes.json must match the fresh
tessellation byte for byte; nothing is written.
The STEP solids are already in millimetre assembly coordinates (X width,
Y front-to-back, Z up). No transform is applied. The output is a display mesh
for the browser viewer only; the STEP/STL files remain the authoritative CAD.
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
import tempfile
import zipfile
from pathlib import Path

import cadquery as cq

HERE = Path(__file__).resolve().parent
FAMILY = HERE.parent
PACKAGE = FAMILY / "package" / "7u40-5mm-no-corner-brackets-r01.zip"
PACKAGE_SHA256 = "e43aa545cd194a2c110491f0112923c5e7760820e8ec677b9acdb2523bb5989d"
OUT = FAMILY / "derived" / "body-panel-meshes.json"
PANELS = ["wall-front", "wall-back", "floor-1", "floor-2", "wall-left", "wall-right"]
TOLERANCE = 0.02
ANGULAR_TOLERANCE = 0.15


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> int:
    data = PACKAGE.read_bytes()
    if sha256(data) != PACKAGE_SHA256:
        raise SystemExit(f"package hash mismatch: {PACKAGE}")
    archive = zipfile.ZipFile(io.BytesIO(data))
    parts = []
    with tempfile.TemporaryDirectory() as tmp:
        for part_id in PANELS:
            member = f"step/{part_id}.step"
            raw = archive.read(member)
            path = Path(tmp) / f"{part_id}.step"
            path.write_bytes(raw)
            shape = cq.importers.importStep(str(path)).val()
            if not shape.isValid():
                raise SystemExit(f"invalid STEP solid: {member}")
            vertices, triangles = shape.tessellate(TOLERANCE, ANGULAR_TOLERANCE)
            points = []
            for vertex in vertices:
                points.extend(round(value, 5) + 0.0 for value in (vertex.x, vertex.y, vertex.z))
            indices = [index for triangle in triangles for index in triangle]
            box = shape.BoundingBox()
            parts.append({
                "id": part_id,
                "member": member,
                "step_sha256": sha256(raw),
                "volume_mm3": round(shape.Volume(), 4),
                "box": [round(v, 5) for v in (box.xmin, box.ymin, box.zmin, box.xmax, box.ymax, box.zmax)],
                "vertices": len(vertices),
                "triangles": len(triangles),
                "p": points,
                "i": indices,
            })
    payload = {
        "schema": "zudo-case-derived-display-mesh-1",
        "revision": "P8-PRINTED-5MM-NO-CORNER-BRACKETS-R01",
        "units": "mm",
        "coordinates": "assembly: X width / Y front-to-back / Z up (STEP coordinates, no transform)",
        "role": "Display tessellation for the browser viewer. STEP/STL in the package remain authoritative.",
        "package": {"path": "engineering/printed-5mm/current/package/7u40-5mm-no-corner-brackets-r01.zip", "sha256": PACKAGE_SHA256},
        "toolchain": {"python": sys.version.split()[0], "cadquery": cq.__version__},
        "tessellation": {"tolerance_mm": TOLERANCE, "angular_tolerance_rad": ANGULAR_TOLERANCE},
        "parts": parts,
    }
    text = json.dumps(payload, separators=(",", ":")) + "\n"
    if "--check" in sys.argv[1:]:
        if not OUT.exists() or OUT.read_text() != text:
            print(f"DRIFT: {OUT.relative_to(FAMILY.parents[1])} differs from a fresh tessellation", file=sys.stderr)
            return 1
        print("OK: derived panel meshes match a fresh tessellation of the P8 STEP files")
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    for part in parts:
        print(part["id"], part["triangles"], "triangles", part["box"], part["volume_mm3"])
    print("wrote", OUT.relative_to(FAMILY.parents[1]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
