"""Bundle four offline scenes and the checked part dimensions with Three.js."""

from pathlib import Path
import json, gzip, base64

root = Path(__file__).resolve().parent
vendor = root.parent / "r6-body/vendor"
src = (root / "viewer.html").read_text()
cards = []
for marker, name in zip(
    ("__TEN__", "__SEVEN__", "__SINGLE__", "__WIDE__"),
    ("10box-metal", "7u60-metal", "3u84-metal", "7u84-metal"),
):
    folder = root / "out" / name
    report = json.loads((folder / "checks.json").read_text())
    data = (folder / "viewer.b64").read_text()
    objects = json.loads(gzip.decompress(base64.b64decode(data)))
    assert report["passed"] and len(objects) == report["components"]
    assert all(max(o[6]) < len(o[5]) // 3 and min(o[6]) >= 0 for o in objects)
    src = src.replace(marker, data)
    sizes = {p["id"]: [p["max_axis_mm"], p["diagonal_mm"]] for p in report["print_instances"]}
    cards.append(
        dict(
            mm=report["datum"]["metal_mm"],
            size=report["overall_no_stand_mm"],
            profile=report["datum"]["rail_stock_length_mm"],
            stack=report["datum"]["side_stack_mm"],
            mat=report["counts"],
            sizes=sizes,
        )
    )
src = src.replace("__CARDS__", json.dumps(cards, separators=(",", ":")))
src = src.replace(
    "__THREE__",
    "/* " + (vendor / "THREE-LICENSE.txt").read_text() + " */\n" + (vendor / "three-bundle.js").read_text(),
)
(root / "out" / "zudo-case-metal-r03.html").write_text(src)
