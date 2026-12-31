"""Check Studio readbacks and package the editable projects with a portable plate map."""

import argparse
import html
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

from build import TOOL
from sheets import digest, save

LABELS = {"body": "本体", "lid30": "浅蓋 30 mm", "lid50": "深蓋 50 mm"}


def stable(data):
    # Compare all fields except floating estimates. Keep each run's actual report.
    copy = json.loads(json.dumps(data))
    for case in copy.values():
        assert case["studio"]["status"] == "sliced" and case["studio"]["version"] == "02.09.02.65"
        # Fail closed on an unreviewed warning or path in an otherwise good slice.
        assert case["studio"]["diagnostics"] == {
            "cli mode, Current BambuStudio Version 02.09.02.65": 1,
            "can not find system preset file: ": 2,
            "no filament colors found in projects": 1,
            "building nozzle list from filament map and volume types": 11,
            "tree support default to organic support": sum(
                len(p["objects"]) for p in case["plates"]
            ),
            "error_code 65544, description: Wayland: Failed to connect to display": 1,
            "glfwInit return error, code 65544": 1,
            **{f"Invalid T command ({cmd}).": 11 for cmd in ("T1001", "T65535", "T65279")},
        }
        for plate in case["plates"]:
            assert not plate["warning_message"] and plate["filament"] == "GFA00"
            assert plate.pop("seconds") > 0 and plate.pop("grams") > 0
    return copy


def render(body, reports):
    # Retain the pinned writer's actual silhouettes with their original plate-local coordinates.
    plots = iter(re.findall(r"<svg .*?</svg>", body, re.DOTALL))
    fragments = [(Path(__file__).with_name("header.html")).read_text()]
    for case, report in reports.items():
        short = case.split("-")[0]
        title = "10BOX-v2" if short == "10BOX" else "zudo-block-v2-7U40HP"
        count = sum(len(p["objects"]) for p in report["plates"])
        fragments += [
            f'<section id="c{short}"><h2>{title}</h2>',
            f'<p>全{count}部品・11プレート　<a href="{case}.3mf" download>編集用3MF</a></p>',
        ]
        diag = report["studio"]
        fragments.append("<details><summary>Studio の診断と発生回数</summary><ul>")
        for msg, n in diag["diagnostics"].items():
            ids = diag["errors_by_plate"].get(msg)
            context = f"（処理中の番号 {', '.join(map(str, ids))}）" if ids else ""
            fragments.append(f"<li>{html.escape(msg)} × {n}{context}</li>")
        fragments.append("</ul></details>")
        for key, label in LABELS.items():
            low, high = report["ranges"][key + " board"]
            fragments.append(f'<h3>{label}　{low}–{high}</h3><div class="grid">')
            for plate in report["plates"][low - 1 : high]:
                i = plate["id"]
                assert plate["label"] == f"{key} board {i}"
                svg = next(plots)
                names = [part["name"] for part in plate["objects"]]
                assert names == re.findall(r"<title>(.*?)</title>", svg)
                svg = svg.replace(
                    "<svg ", f'<svg role="img" aria-label="{title} {label} {i}番 上面図" '
                )
                fragments.append(f"<article><h4>{i:02d} <span>{len(names)}部品</span></h4>{svg}")
                fragments.append(
                    f"<p>試算 {plate['seconds']:.1f} s ／ {plate['grams']:.2f} g</p><ul>"
                )
                for part in plate["objects"]:
                    assert part["support"] is False
                    name = part["name"].split("-board-")[1][:-2]
                    fragments.append(f"<li>{name}　{part['angle']}°</li>")
                fragments.append("</ul></article>")
            fragments.append("</div>")
        fragments.append("</section>")
    assert next(plots, None) is None
    fragments.append("</main></body></html>")
    return "\n".join(fragments) + "\n"


def main():
    parser = argparse.ArgumentParser()
    for key in ("work", "tool", "out", "baseline"):
        parser.add_argument(
            "--" + key, type=lambda s: Path(s).resolve(), required=key != "baseline"
        )
    args = parser.parse_args()
    for path, expected in TOOL.items():
        assert digest(args.tool / path) == expected
    sys.path.insert(0, str(args.tool / "scripts"))
    from project import archive

    source = args.work / "output"
    reports = json.loads((source / "manifest.json").read_bytes())
    index = json.loads((source / "index.json").read_bytes())
    assert [e["case"] for e in index["files"]] == list(reports)
    for case, report in reports.items():
        again = json.loads((args.work / (case + ".verify.json")).read_bytes())
        copy = json.loads(json.dumps(report))
        del copy["ranges"]
        for plate in copy["plates"]:
            for obj in plate["objects"]:
                del obj["angle"]
        assert stable({case: again}) == stable({case: copy}), case
    if args.baseline:
        reference = json.loads(args.baseline.read_bytes())
        assert stable(reports) == stable(reference)
        reports = reference
    with zipfile.ZipFile(source / "projects.zip") as z:
        names = [
            p.relative_to(source).as_posix()
            for p in source.rglob("*")
            if p.is_file() and p.name != "projects.zip"
        ]
        # The pinned CLI stores this bytes-valued preset only inside the ZIP.
        preset = z.read("source/h2d.json")
        assert preset == (args.tool / "assets/h2d.json").read_bytes()
        assert sorted(z.namelist()) == sorted(names + ["source/h2d.json"]) and z.testzip() is None
        assert all(z.read(name) == (source / name).read_bytes() for name in names)
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    for name in names:
        dest = out / name
        dest.parent.mkdir(exist_ok=True)
        shutil.copyfile(source / name, dest)
    (out / "source/h2d.json").write_bytes(preset)
    names.append("source/h2d.json")
    save(out / "manifest.json", reports, 2)
    (out / "Plates.html").write_text(render((source / "Plates.html").read_text(), reports))
    archive(out / "projects.zip", {n: (out / n).read_bytes() for n in names})
    assets = {
        n: {"bytes": (out / n).stat().st_size, "sha256": digest(out / n)}
        for n in sorted(names + ["projects.zip"])
    }
    save(args.work / "assets.json", assets, 2)


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Assertions must be enabled")
    main()
