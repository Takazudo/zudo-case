"""Publish reusable model layers and the viewer's inline scene contract."""

import json

from floor import floor_panels


def viewer_fields(root, cases):
    floors = {}
    for case in cases:
        model = case["key"].split("/")[1]
        if model not in floors:
            floors[model] = floor_panels(root / model)
        views = case["views"]
        for version in ("before", "after"):
            case[version]["floorPanels"] = floors[model][version]
            descriptor = views[version]
            if isinstance(descriptor, dict):
                descriptor = descriptor["descriptor"]
            src = json.loads((root / descriptor).read_bytes())
            scene = []
            for block in src["sources"]:
                group = block["group"]
                role = (
                    "lid"
                    if group.startswith("lid")
                    else "body"
                    if group == "body"
                    else "guard"
                )
                scene.append(
                    {"glb": block["path"], "role": role, "sha256": block["sha256"]}
                )
            views[version] = {
                "descriptor": descriptor,
                "scene": scene,
                "upper": views["top"],
                "lower": views["bottom"],
            }
        case["before"]["changes"] = []
        candidate = case["after"]["candidates"]
        case["after"]["changes"] = (
            "左右各面の上段 ±95 と下段中央は押さえ削減の候補。下辺 190 mm の浮きは実測が必要。穴は全て維持。"
            if candidate and "7u40" in case["key"]
            else "前後の上段中央は押さえ削減の候補。上辺 212 mm の浮きは実測が必要。穴は全て維持。"
            if candidate
            else "削減候補なし。既存の穴を維持。"
        )
        case["limitations"] = case["limitations"][:3]
        pads = case["after"]["bearingCount"]
        if pads:
            case["limitations"].append(
                f"枠とは別に上段の既存ねじで固定する厚さ 1 mm の内側当て板が {pads} 枚必要。"
            )
