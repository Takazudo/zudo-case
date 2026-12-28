"""Sample both triangle surfaces at every vertex and triangle centroid."""

import argparse
import csv
import gzip
import json
from pathlib import Path

import numpy as np
import vtk
from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy

from assemble import HERE, RECORDS, assets, matrix, read_rows, sha
from audit import check, stl
from register import verify_overlapping_source


def sample(a, b, slot_panel=False, reverse=False):
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(np.ascontiguousarray(b.reshape(-1, 3)), deep=True))
    cells = vtk.vtkCellArray()
    cells.SetData(
        3, numpy_to_vtkIdTypeArray(np.arange(len(b) * 3, dtype=np.int64), deep=True)
    )
    surface = vtk.vtkPolyData()
    surface.SetPoints(points)
    surface.SetPolys(cells)
    fn = vtk.vtkImplicitPolyDataDistance()
    fn.SetInput(surface)
    source = vtk.vtkPoints()
    xyz = np.vstack([np.unique(a.reshape(-1, 3), axis=0), a.mean(axis=1)])
    source.SetData(numpy_to_vtk(xyz, deep=True))
    probes = vtk.vtkPolyData()
    probes.SetPoints(source)
    filt = vtk.vtkSampleImplicitFunctionFilter()
    filt.SetInputData(probes)
    filt.SetImplicitFunction(fn)
    filt.ComputeGradientsOff()
    filt.Update()
    distance = abs(vtk_to_numpy(filt.GetOutput().GetPointData().GetScalars()))
    if slot_panel:
        # Bound the intentional discrepancy independently at each rounded slot end.
        changed = np.zeros(len(xyz), dtype=bool)
        for y in (-126.5, -25, 25, 126.5):
            cap = (abs(xyz[:, 1] - y) < 1.7) & (xyz[:, 2] > 22.95) & (xyz[:, 2] < 23.46)
            check(
                (0.395 if reverse else 0.449) < distance[cap].max() < 0.451,
                (y, distance[cap].max()),
            )
            changed |= cap
        distance = distance[~changed]
    return distance.max()


def run(root, reference, out):
    rows = read_rows(HERE / "placements.csv")
    assets(root, rows)
    with out.open("x", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            (
                "model",
                "part",
                "native_to_reference_mm",
                "reference_to_native_mm",
                "source",
            )
        )
        for i, record in enumerate(RECORDS):
            model = record["model"]
            file = reference / f"{i}.gz"
            check(sha(file) == record["digest"], model)
            source = {r[0]: r for r in json.loads(gzip.decompress(file.read_bytes()))}
            for row in rows:
                if row["model"] != model:
                    continue
                name = row["part"]
                v, f = source[name][4:6]
                target = np.asarray(v, dtype=float).reshape(-1, 3)[
                    np.asarray(f).reshape(-1, 3)
                ]
                pose = matrix(row)
                mesh = stl((root / row["step"]).with_suffix(".stl").read_bytes())
                actual = mesh @ pose[:, :3].T + pose[:, 3]
                slot = model == "printed-5mm" and name in ("wall-left", "wall-right")
                forward = sample(actual, target, slot)
                reverse = sample(target, actual, slot, reverse=True)
                overlap = (
                    i in (0, 2, 4)
                    and name.split("-")[-2:-1] == ["rail"]
                    and name[-1].isdigit()
                )
                if overlap:
                    verify_overlapping_source(i, name, target)
                    # Reverse includes the internal face of the overlapping shells.
                    check(
                        forward < 0.00002 and abs(reverse - 1.79469) < 0.0001,
                        (name, forward, reverse),
                    )
                else:
                    check(max(forward, reverse) < 0.02, (model, name, forward, reverse))
                writer.writerow(
                    (
                        model,
                        name,
                        forward,
                        reverse,
                        "overlapping shells"
                        if overlap
                        else "outside slot caps"
                        if slot
                        else "reference",
                    )
                )
            stream.flush()
            print(model, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("root", "reference", "out"):
        parser.add_argument(name, type=Path)
    run(**vars(parser.parse_args()))
