"""Export a 3U84 R04 candidate, with the same units and mesh schema as R03."""
from design import MODEL, OUT, R03, assembly
import importlib.util
import re
from verify import inspect


def stable_colors(text):
    """OCCT emits unordered style blocks. Sort them by target solid, retaining
    every geometry ID and every reference, with shared RGB entries kept once."""
    first = re.search(r"^#(\d+) = MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_", text, re.M)
    offset = int(first[1])
    head = text[:first.start()]
    tail, end = text[first.start():].split("ENDSEC;")
    records = re.findall(r"^#(\d+) = ([^;]+);\n", tail, re.M)
    assert "".join(f"#{i} = {row};\n" for i, row in records) == tail
    styles, colors = [], []
    for i, row in records:
        if row.startswith("COLOUR_RGB"):
            colors.append((int(i), row))
            continue
        if row.startswith("MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_"):
            styles.append([])
        styles[-1].append((int(i), row))
    assert len(styles) == 200 and all(len(group) == 8 for group in styles)
    def target(group):
        return int(re.search(r"STYLED_ITEM.*,#(\d+)\)$", group[1][1])[1])
    entries = [item for group in sorted(styles, key=target) for item in group]
    entries.extend(sorted(colors, key=lambda item: item[1]))
    renumber = {old: offset + n for n, (old, _) in enumerate(entries)}
    assert set(renumber) == set(range(offset, offset + len(records)))
    def ref(match):
        n = int(match[1])
        return "#" + str(renumber[n] if n >= offset else n)
    tail = "".join(f"#{renumber[i]} = " + re.sub(r"#(\d+)", ref, row) + ";\n" for i, row in entries)
    return head + tail + "ENDSEC;" + end


def run():
    spec = importlib.util.spec_from_file_location("r03_export", R03 / "build.py")
    export = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(export)
    export.OUT = OUT
    export.io.REVISION = MODEL.upper() + "-R04"
    OUT.mkdir(parents=True, exist_ok=True)
    parts, rows, joints = assembly()
    print("checking", len(parts), flush=True)
    report = inspect(parts, rows, joints)
    assert report["passed"], report["collisions"]
    export.io.write_json(OUT / "checks.json", report)
    export.table(OUT / "print-lengths.csv", [
        ["instance", "x_mm", "y_mm", "z_mm", "max_axis_mm", "bbox_diagonal_mm",
         "failed_one_piece_mm", "pass"],
        *[[r["id"], *r["extent_mm"], r["max_axis_mm"], r["diagonal_mm"], 209.6,
           r["diagonal_mm"] < 209.6] for r in report["print_instances"]],
    ])
    export.export(parts, rows, joints)
    export.assembly(parts)
    raw = OUT / (MODEL + "-R03.step")
    text = stable_colors(raw.read_text())
    assert stable_colors(text) == text
    raw.write_text(text)
    raw.replace(OUT / (MODEL + "-R04.step"))
    export.viewer_data(parts)
    print("done", flush=True)


if __name__ == "__main__":
    run()
