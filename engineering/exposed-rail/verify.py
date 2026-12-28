"""Candidate inventory invariants independent of private source or public routes."""

import argparse
import csv
from collections import Counter
from pathlib import Path

import numpy as np

from assemble import HERE, RECORDS, assets, matrix, read_rows
from audit import check


def axis(row):
    pose = matrix(row)
    column = 0 if row["role"] == "樹脂外座金" else 2
    vector = pose[:, column]
    index = int(np.argmax(abs(vector)))
    check(abs(vector[index]) == 1, row["part"])
    center = pose[:, 3]
    return index, np.delete(center, index), center[index]


def match(washer, candidates, used):
    axis_index, center, origin = axis(washer)
    hits = []
    for item in candidates:
        other, location, station = axis(item)
        if other != axis_index or abs(station - origin) >= 35:
            continue
        error = float(np.linalg.norm(location - center))
        if error < 0.02:
            hits.append((item["part"], error))
    check(len(hits) == 1, (washer["part"], hits))
    name, error = hits[0]
    check(name not in used, name)
    used.add(name)
    return name, error


def stacks(rows):
    result = []
    for i, record in enumerate(RECORDS):
        model = record["model"]
        for depth in ("0", "30", "50"):
            group = [r for r in rows if r["model"] == model and r["lid_mm"] == depth]
            washers = [r for r in group if r["role"] == "樹脂外座金"]
            nuts = [r for r in group if r["role"] == "ナット"]
            shafts = [
                r
                for r in group
                if r["role"] == "ねじ" or r["role"].startswith("ねじ軸")
            ]
            heads = {r["part"] for r in group if r["role"].startswith("ねじ頭")}
            split = {
                r["part"].replace("shaft-", "head-", 1)
                for r in shafts
                if r["part"].startswith("shaft-")
            }
            check(heads == split, (model, heads ^ split))
            small = sum(r["step"] == "resin/washer-12.step" for r in washers)
            check(
                small == ([8, 8, 0, 2, 4, 4, 8, 0][i] if depth == "0" else 0),
                (model, depth),
            )
            used = set()
            for washer in washers:
                nut, err_n = match(washer, nuts, used)
                bolt, err_b = match(washer, shafts, used)
                result.append(
                    (model, depth, washer["part"], nut, bolt, max(err_n, err_b))
                )
            check(all(r["part"] in used for r in nuts), model)
            spare = [r["part"] for r in shafts if r["part"] not in used]
            check(all("end-" in n for n in spare), spare)
            check(
                len(spare) == ([12, 12, 12, 0, 4, 4, 12, 0][i] if depth == "0" else 0),
                model,
            )
    check(len(result) == 512, len(result))
    return result


def check_common(rows):
    def parts(model, depth):
        return {
            r["part"]: {k: v for k, v in r.items() if k not in ("model", "group")}
            for r in rows
            if r["model"] == model
            and (r["lid_mm"] == depth if depth else r["part"].startswith("stand-"))
        }

    for depth in ("30", "50", None):
        a = parts("10box-metal", depth)
        b = parts("tenbox-v2", depth)
        check(len(a) == (77 if depth else 4) and a == b, (depth, "10BOX shared parts"))


def run(root=None, out=None):
    rows = read_rows(HERE / "placements.csv")
    if root:
        assets(root, rows)
    check(len({r["step"] for r in rows}) == 341, "part files")
    check_common(rows)
    results = stacks(rows)
    if out:
        with out.open("x", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(
                ("model", "lid_mm", "washer", "nut", "bolt", "axis_difference_mm")
            )
            writer.writerows(results)
    print(len(results), "fastener axes, maximum offset mm", max(r[-1] for r in results))
    print(Counter(r["role"] for r in rows))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path)
    parser.add_argument("--out", type=Path)
    run(**vars(parser.parse_args()))
