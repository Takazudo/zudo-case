"""Match every instance against the upstream inventory in millimetres."""
from collections import Counter
import json
import math

import numpy as np
import shapely
from shapely.affinity import rotate, translate

import geometry
import project
from build import R6, require


def outline(vertices, faces, height):
    triangles = vertices[np.asarray(faces)]
    flat = triangles[np.all(np.abs(triangles[:, :, 2] - height) < 1e-5, axis=1), :, :2]
    poly = shapely.union_all(shapely.polygons(flat))
    require(poly.geom_type == 'Polygon' and poly.is_valid, 'invalid panel face')
    x, y, xx, yy = poly.bounds
    return translate(poly, -(x + xx) / 2, -(y + yy) / 2)


def direction(poly):
    a, b = list(poly.minimum_rotated_rectangle.exterior.coords)[:2]
    return math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))


def panel_error(a, faces, b, other):
    # Split surfaces can be tessellated differently. Check both complete
    # contours, including slots and holes, under the same rigid XY rotation.
    h, k = np.ptp(a[:, 2]), np.ptp(b[:, 2])
    src = [outline(a, faces, z) for z in (a[:, 2].min(), a[:, 2].max())]
    dst = [outline(b, other, z) for z in (0, k)]
    angle = direction(dst[0]) - direction(src[0])
    require(all(len(x.interiors) == len(y.interiors) for x, y in zip(src, dst)), 'hole count')
    return max(abs(h - k), min(
        max(shapely.hausdorff_distance(rotate(x, angle + i).boundary, y.boundary)
            for x, y in zip(src, dst)) for i in range(0, 360, 90)))


def mesh_error(a, faces, b, other):
    require(list(map(tuple, faces)) == other, 'changed mesh topology')
    u, v = a[:, 0] + 1j * a[:, 1], b[:, 0] + 1j * b[:, 1]
    u, v = u - u.mean(), v - v.mean()
    theta = np.angle(np.vdot(u, v))
    return max(abs(u * np.exp(1j * theta) - v).max(),
               abs(a[:, 2] - a[:, 2].min() - b[:, 2]).max())


def mapping(case, data):
    family, size = case.split('-')
    result = {}
    for p in data['parts']:
        group, mat, key = p['group'], p['material'], p['id']
        for i in range(1, p['qty'] + 1):
            if case not in R6:
                name = f'{group}-{mat}-{case}-{key}.{i}'
            elif mat == 'board':
                kind = 'Acryl' if family == 'acrylic' else 'Metal'
                name = f'{size}-{kind}-' + key.replace('-panel-', '-').replace('-rear', '-back')
            else:
                label = key.removeprefix(group + '-').replace('rear', 'back')
                if family == 'acrylic':
                    label = label.removesuffix('-1')
                if 'pad' in label:
                    label = label.removesuffix('1') + str(i)
                name = f'{group.capitalize()} Guards {label}'
            require(name not in result, name)
            result[name] = p
    return result


def compare(case, path, folder, plates):
    data = json.loads((folder / 'parts.json').read_bytes())
    expected = mapping(case, data)
    root, config = project.read(path)
    assigned = {x['name']: x for p in plates for x in p['objects']}
    require(assigned.keys() == expected.keys(), case + ' inventory mismatch')
    offsets = {node.get('objectid'): project.transform(node) for node in root.find('build')}
    meshes = {}
    for obj in config.findall('object'):
        name = project.metadata(obj)['name']
        part = expected[name]
        mid = obj.find('part').get('id')
        v, t = project.geometry(root.find(f"resources/object[@id='{mid}']"))
        a, f = geometry.mesh(folder / part['stl'])
        test = panel_error if case in R6 and part['material'] == 'board' else mesh_error
        delta = test(np.asarray(a), f, np.asarray(v), t)
        require(delta < 0.0001, f'{name} geometry mismatch {delta}')
        assigned[name].update(source=part['id'], errorMm=round(float(delta), 9))
        meshes[name] = geometry.Part(name, assigned[name]['support'], v, t, None,
                                     xy=offsets[obj.get('id')])
    counts = Counter()
    for i, plate in enumerate(plates):
        group, material = plate['label'].lower().split()[:2]
        material = material.removesuffix('s')
        plate.update(group=group, material=material)
        dx, dy = project.grid(i, len(plates))
        for obj in plate['objects']:
            name = obj['name']
            p = expected[name]
            require((group, material) == (p['group'], p['material']), name)
            counts[p['id']] += 1
            mesh = meshes[name]
            mesh.xy = mesh.xy[0] - dx, mesh.xy[1] - dy
            obj['bbox'] = [round(x, 6) for x in obj['bbox']]
    require(counts == {p['id']: p['qty'] for p in data['parts']}, case + ' quantity mismatch')
    return meshes
