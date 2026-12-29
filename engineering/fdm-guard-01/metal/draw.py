"""SVG sections from actual assembly triangles (including the common lid)."""

import numpy as np
import shapely as sh

from shape import Face


def section(tri, axis, k):
    a = tri[:, :, axis] - k
    mask = (a.min(1) < 0) & (a.max(1) > 0)
    if not mask.any():
        return sh.Polygon()
    p = tri[mask]
    start = a[mask]
    end = np.roll(start, -1, axis=1)
    crosses = (start < 0) != (end < 0)
    scale = start[crosses] / (start[crosses] - end[crosses])
    lines = p[crosses] + (np.roll(p, -1, axis=1) - p)[crosses] * scale[:, None]
    segments = np.delete(lines, axis, axis=1).reshape(-1, 2, 2).round(5)
    rings = sh.get_parts(sh.line_merge(sh.multilinestrings(segments)))
    return (
        sh.symmetric_difference_all([sh.Polygon(r) for r in rings if r.is_ring])
        if len(rings)
        else sh.Polygon()
    )


def path(poly):
    def ring(r):
        return "M" + " ".join(f"{x:.4f},{y:.4f}" for x, y in r.coords) + "Z"

    return "".join(
        ring(p.exterior) + "".join(map(ring, p.interiors))
        for p in sh.get_parts(poly)
        if p.geom_type == "Polygon" and p.area > 1e-6
    )


def svg(folder, title, panes, layers):
    height = 90 + len(panes) * 256
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 {height}" width="780" height="{height}">',
        '<rect width="100%" height="100%" fill="#f5f7fa"/>',
        '<g font-family="sans-serif" fill="#17364a" font-size="16">',
        f'<text x="22" y="28" font-weight="bold">{folder.name} / {title}   ·   mm</text>',
        '<text x="22" y="57">灰＝板　青緑＝細枠　橙破線＝現行　青＝蓋　　FDM-GUARD-01</text>',
    ]
    for i, (label, bounds, cut) in enumerate(panes):
        left, low, right, high = bounds
        y = 90 + i * 256
        scale = min(720 / (right - left), 198 / (high - low))
        out.extend(
            [
                f'<text x="22" y="{y}">{label}</text>',
                f'<g transform="translate(390 {y + 116}) scale({scale} {-scale}) translate({-(left + right) / 2} {-(low + high) / 2})">',
            ]
        )
        for layer, color in zip(layers, ("#a7b6c2", "#4565aa", "#107e73", "none")):
            parts = layer[i] if cut is None else [section(t, *cut) for t in layer]
            for poly in parts:
                d = path(poly.intersection(sh.box(*bounds)))
                if d:
                    stroke = (
                        'stroke="#ef8434" stroke-width="1.6" stroke-dasharray="5 3"'
                        if color == "none"
                        else 'stroke="#193342" stroke-width=".8"'
                    )
                    out.append(
                        f'<path d="{d}" fill="{color}" fill-rule="evenodd" {stroke} vector-effect="non-scaling-stroke"/>'
                    )
        out.append("</g>")
    (folder / (title + ".svg")).write_text("\n".join(out + ["</g></svg>", ""]))


def drawings(src, folder, old, new, contours):
    f = Face(src.id, "front")
    x, y, h, z = f.t, f.wall, f.h, f.z0
    stock = [p for n, p in src.mesh.items() if n.startswith("panel-")]
    lid = [
        p
        for n, p in src.mesh.items()
        if src.depth[n] == 30 and src.rows[n]["group"] == "lidEdges"
    ]
    for key, panes in {
        "top": [
            (
                f"前  X = 18.3   /   Y = {-y}   Z = {h}",
                (-y - 6, h - 10, -y + 10, h + 4),
                (0, 18.3),
            ),
            (
                f"右  Y = 16.3   /   X = {x}   Z = {h}",
                (x - 10, h - 10, x + 6, h + 4),
                (1, 16.3),
            ),
            (
                f"前  X = 0.07   /   Z = {h}",
                (-y - 6, h - 10, -y + 10, h + 4),
                (0, 0.07),
            ),
        ],
        "bottom": [
            (
                f"前  X = 18.3   /   Y = {-y}   Z = {z}",
                (-y - 6, z - 6, -y + 11, z + 8),
                (0, 18.3),
            ),
            (f"後  X = 0.07   /   Y = {y}   Z = 0", (y - 10, -6, y + 5, 8), (0, 0.07)),
            (f"右  Y = 15.3   /   X = {x}   Z = 0", (x - 10, -6, x + 6, 8), (1, 15.3)),
        ],
        "corner": [
            (
                f"前右  Z = {z + 7.3}   /   X = {x}   Y = {-y}",
                (x - 9, -y - 5, x + 5, -y + 10),
                (2, z + 7.3),
            ),
            (
                f"前右  X = {x - 0.7}   /   Z = {h}",
                (-y - 5, h - 8, -y + 10, h + 4),
                (0, x - 0.7),
            ),
            (
                f"前右  X = {x - 0.7}   /   Z = {z}",
                (-y - 5, z - 8, -y + 19, z + 5),
                (0, x - 0.7),
            ),
        ],
    }.items():
        svg(folder, key, panes, [stock, lid, new, old])
    panes = []
    for name in contours:
        g = Face(src.id, name)
        panes.append(
            (
                name + "  /  " + ("Y" if g.side else "X") + f" ±{g.t}   Z = {g.h}",
                (-g.t - 5, -9, g.t + 5, g.h + 3),
                None,
            )
        )
    svg(
        folder,
        "overlay",
        panes,
        [
            [[a] for a, b, c in contours.values()],
            [[] for _ in panes],
            [[c] for a, b, c in contours.values()],
            [[b] for a, b, c in contours.values()],
        ],
    )
