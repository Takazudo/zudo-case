"""Replace only reviewed plates of the four pinned intermediate projects."""
from collections import defaultdict

import geometry
import project
from build import require, sha


def repack(initial, spec, dest):
    require(sha(initial) == spec['beforeSha256'], 'changed layout before repacking')
    original = project.verify(initial)
    root, config = project.read(initial)
    transforms = {x.get('objectid'): project.transform(x) for x in root.find('build')}
    objects = {project.metadata(x)['name']: x for x in config.findall('object')}
    old, selected = [], {}
    ids = spec['replace']
    require(sorted(set(ids)) == ids and 1 <= min(ids) <= max(ids) <= len(original), 'plate IDs')
    for i, plate in enumerate(original):
        group, mat, _ = plate['label'].split()
        dx, dy = project.grid(i, len(original))
        parts = []
        for obj in plate['objects']:
            name = obj['name']
            node = objects.pop(name)
            mid = node.find('part').get('id')
            vertices, triangles = project.geometry(root.find(f"resources/object[@id='{mid}']"))
            x, y = transforms[node.get('id')]
            part = geometry.Part(name, obj['support'], vertices, triangles, None, xy=(x-dx, y-dy))
            parts.append(part)
            if i + 1 in ids:
                selected[name] = (group, mat), part
        old.append((group, mat, parts))
    require(not objects, 'unassigned objects')

    replacements = defaultdict(list)
    for placement in spec['plates']:
        parts = []
        for name, degrees, x, y in placement:
            bucket, part = selected.pop(name)
            if not parts:
                key = bucket
            require(key == bucket, 'mixed material or lid depths')
            vertices = geometry.rotate(part.vertices, degrees)
            (x0, _), (y0, _), (z0, _) = geometry.bounds(vertices)
            part.vertices = [(u-x0, v-y0, w-z0) for u, v, w in vertices]
            part.xy = x, y
            parts.append(part)
        require(parts, 'empty replacement plate')
        replacements[key].append(parts)
    require(not selected, 'missing replacement parts')

    plates = []
    for i, (group, mat, parts) in enumerate(old, 1):
        if i in ids:
            for replacement in replacements.pop((group, mat), []):
                plates.append((group, mat, replacement))
        else:
            plates.append((group, mat, parts))
    require(not replacements, 'unplaced replacements')
    project.write_project(dest, plates)
    project.verify(dest)
