"""Outside orthographic projections from the exported assembly mesh, without lid."""
import numpy as np
from shapely import get_parts, polygons, union_all


def silhouette(row, sign, surface=False):
    xyz = np.array(row[5]).reshape(-1, 3)
    triangles = xyz[np.array(row[6]).reshape(-1, 3)]
    if row[2] in ("corner", "span"):
        # Omit fins behind the opaque side sheet. The outer wall and the
        # cover faces alone project the whole visible guard silhouette.
        triangles = triangles[(triangles[:, :, 0] * sign >= 228700).all(axis=1)]
    if surface:
        depth = triangles[:, :, 0] * sign
        triangles = triangles[(depth == depth.max()).all(axis=1)]
    yz = triangles[:, :, 1:] * [sign, -1]
    a, b, c = yz.transpose(1, 0, 2)
    keep = ((b-a)[:, 0]*(c-a)[:, 1] - (b-a)[:, 1]*(c-a)[:, 0]) != 0
    outline = union_all(polygons(yz[keep]))
    assert outline.is_valid and outline.area > 0
    return outline


def draw(mesh, path):
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="610" viewBox="0 0 360 152.5">',
           '<rect width="360" height="152.5" fill="#f7f9fc"/>',
           '<g font-family="DejaVu Sans,sans-serif" fill="#182638" font-size="3.6">',
           '<text x="9" y="10" font-size="5" font-weight="bold">3U84  /  METAL R04</text>',
           '<text x="351" y="10" text-anchor="end">BODY   ·   ORTHOGRAPHIC   /   mm   ·   DESIGN REVIEW ONLY</text>']
    for sign, f, x in [(-1, "left", 91), (1, "right", 269)]:
        svg.append(f'<g transform="translate({x} 124)" text-anchor="middle">')
        def paint(key, color, surface=False):
            paths = []
            for shape in get_parts(silhouette(mesh[key], sign, surface)):
                for ring in [shape.exterior, *shape.interiors]:
                    paths.append("M" + " ".join(f"{u/1000:g},{v/1000:g}" for u,v in ring.coords) + "Z")
            svg.append(f'<path fill="{color}" fill-rule="evenodd" d="{" ".join(paths)}"><title>{key}</title></path>')

        svg.append(f'<text y="-103" font-weight="bold">{f.upper()}   /   {"−Y →" if sign < 0 else "+Y →"}</text>')
        svg.append('<path d="M-77,-92 V-98 M0,-92 V-98 M77,-92 V-98 M-77,-96 H77" stroke="#53677e" stroke-width=".25"/>')
        for u in (-38.5, 38.5):
            svg.append(f'<rect x="{u-6}" y="-99" width="12" height="6" fill="#f7f9fc"/><text x="{u}" y="-94.8">77</text>')
        paint("panel-" + f, "#8795a7")
        for sy in (-1, 1):
            paint(f"foot-{sign}-{sy}", "#344053")
            paint(f"body-corner-{sign}-{sy}", "#212833")
        for level in ("top", "bottom"):
            paint(f"body-{level}-{f}", "#161e29")
        for site in (f+"-upper", f+"-lower"):
            paint("washer-out-"+site, "#4a5665")
            paint("head-"+site, "#27394b")
            paint("head-"+site, "#faad57", True)
        for i in (1, 2):
            for tag, color in [("mount-washer", "#333f51"), ("mount-nut", "#a4d8ef"), ("mount-bolt", "#5a7b92")]:
                paint(f"{tag}-{sign}-{i}", color, tag == "mount-bolt")
        svg.append('<path d="M0,-65 V-24" stroke="#e8eff8" stroke-width=".35" stroke-dasharray="2 1"/>')
        svg.append('<text y="-43" x="3" text-anchor="start" fill="white">Y = 0</text>')
        svg.append('</g>')
    svg.extend(['<circle cx="12" cy="144" r="2" fill="#faad57"/>',
                '<text x="17" y="145.2">Guard M5   /   Z 74.5  +  14.7</text>',
                '<circle cx="123" cy="144" r="2" fill="#5a7b92"/>',
                '<text x="128" y="145.2">Independent rail mounts   /   Y ±45</text>',
                '<text x="351" y="145.2" text-anchor="end">Metal  457.4 × 154 × 91</text>',
                '</g></svg>'])
    path.write_text("\n".join(svg)+"\n")
