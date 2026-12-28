"""Combine checked STEP assemblies, individual masters, hole tables and BOM."""

import argparse
import csv
import io
import json
from collections import Counter
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from assemble import HERE, LIMIT, RECORDS, assets, check, read_rows, sha, zip_member

REVISION = "EXPOSED-RAIL-02"


# A fitting's function does not specify how each family obtains it.
PRINT_FITTINGS = {
    "printed-5mm": {"shim-20x12", "inner-10-5.5"},
    "tenbox-v2": {"spacer-8"},
}


def home_print(model, role, step):
    master = Path(step)
    if master.parent.as_posix() == "aux/fittings":
        return master.stem in PRINT_FITTINGS.get(model, ())
    return role in ("自宅造形", "樹脂外座金")


def package(root, assembly, stage, out, model):
    inventory = HERE / "placements.csv"
    rows = [r for r in read_rows(inventory) if r["model"] == model]
    files = {p.relative_to(root).as_posix(): p.read_bytes() for p in assets(root, rows)}
    for file in sorted((root / model).iterdir()):
        if file.suffix in (".csv", ".dxf"):
            files[file.relative_to(root).as_posix()] = file.read_bytes()
    directory = assembly / model
    manifest = json.loads((directory / "review.json").read_text())
    check(manifest["inventory_sha256"] == sha(inventory), model)
    for name, digest in manifest.pop("files").items():
        file = directory / name
        check(sha(file) == digest, file)
        if name != "native.gz":
            files[name] = file.read_bytes()
    check(list(csv.DictReader(io.StringIO(files["BOM.csv"].decode()))) == rows, model)
    quantities = Counter((r["lid_mm"], r["role"], r["step"]) for r in rows)
    table = io.StringIO()
    writer = csv.writer(table, lineterminator="\n")
    writer.writerow(["lid_mm", "role", "step", "quantity", "home_print"])
    writer.writerows(
        (depth, role, step, qty, int(home_print(model, role, step)))
        for (depth, role, step), qty in sorted(quantities.items())
    )
    files["quantities.csv"] = table.getvalue().encode()
    table = io.StringIO()
    writer = csv.writer(table, lineterminator="\n")
    writer.writerow(["lid_mm", "role", "stl", "quantity"])
    for (depth, role, step), qty in sorted(quantities.items()):
        if home_print(model, role, step):
            writer.writerow(
                [depth, role, Path(step).with_suffix(".stl").as_posix(), qty]
            )
    files["print-parts.csv"] = table.getvalue().encode()
    poses = {
        f"{p['model']}/{p['part']}.step": p["placement"]
        for p in json.loads((root / "manifest.json").read_text())["parts"]
        if p["placement"]
    }
    lids = {r["step"] for r in rows if r["role"] == "自宅造形" and int(r["lid_mm"])}
    files["lid-placement.json"] = (
        json.dumps({p: poses[p] for p in sorted(lids)}, indent=2) + "\n"
    ).encode()
    manifest.update(
        revision=REVISION,
        supplier_order=False,
        strength_verified=False,
        inputs_sha256={p.name: sha(p) for p in sorted(HERE.glob("*.py"))},
        stage_sha256=sha(stage / model / "assembly.stage.json"),
        glb_sha256=sha(stage / model / "assembly.glb"),
        files={name: sha256(data).hexdigest() for name, data in sorted(files.items())},
    )
    # Keep the provenance of unchanged releases. Rebuild every payload and
    # compare it with the immutable published manifest before reusing its metadata.
    if model in {"10box-metal", "printed-5mm", "tenbox-v2"}:
        repo = HERE.parents[1]
        prior = json.loads((repo / "project/exposed-rail-01.json").read_text())[
            "models"
        ][model]
        path = repo / ("public" + prior["download"]["path"])
        check(sha(path) == prior["download"]["sha256"], path)
        with ZipFile(path) as archive:
            old = json.loads(archive.read("manifest.json"))
        for field in ("revision", "inventory_sha256", "inputs_sha256"):
            manifest[field] = old[field]
        check(manifest == old, model)
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    out.mkdir(exist_ok=True, parents=True)
    target = out / f"{model}-{manifest['revision'].lower()}.zip"
    with ZipFile(target, "x") as archive:
        for name, data in sorted(files.items()):
            zip_member(archive, name, data)
    with ZipFile(target) as archive:
        check(archive.testzip() is None, target)
    check(target.stat().st_size < LIMIT, target)
    print(target.name, target.stat().st_size, sha(target), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for arg in ("root", "assembly", "stage", "out"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("model", choices=[r["model"] for r in RECORDS])
    package(**vars(parser.parse_args()))
