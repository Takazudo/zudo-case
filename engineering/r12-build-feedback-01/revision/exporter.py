"""Export the R12 part models without changing assembled geometry.

PA12 parts keep their assembly orientation and are translated to XYZ minima 0.
The five body sheets use the inverse core.FACES rigid transform, then minima 0;
the lid sheet is already in XY.  Every manifest entry records the inverse rigid
transform back into the assembly.  Local export placement is not a print pose.

Dependencies: CadQuery 2.7 (including OCP), NumPy and ezdxf.  STEP, STL and DXF
writers/readback are the repository's preserved R9 helper in export_io.py.
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path
import math

import cadquery as cq
import ezdxf
import numpy as np

from .core import P, T, FACES, roundwasher
from . import export_io as io


def _matrix(location):
    tr = location.wrapped.Transformation()
    return [[float(tr.Value(i, j)) for j in range(1, 5)] for i in range(1, 4)] + [[0.0, 0.0, 0.0, 1.0]]


def _normalized(shape, face=None):
    face_to_world = (cq.Plane(origin=FACES[face][0], xDir=FACES[face][1], normal=FACES[face][3]).location
                     if face else cq.Location())
    local = shape.moved(face_to_world.inverse)
    local_bounds = io.bounds(local)
    minimum = local_bounds['min']
    result = local.translate(tuple(-v for v in minimum)).clean()
    export_to_world = face_to_world * cq.Location(cq.Vector(*minimum))
    moved_back = result.moved(export_to_world)
    volume_difference = shape.cut(moved_back).Volume() + moved_back.cut(shape).Volume()
    if volume_difference > max(1e-5, shape.Volume() * 1e-9):
        raise AssertionError('Rigid export transform changed physical geometry')
    return result, minimum, dict(
        face=face, placement='local_min_XYZ_zero',
        oriented_local_minimum_before_translation_mm=minimum,
        source_to_oriented_local_4x4=_matrix(face_to_world.inverse),
        export_to_assembly_4x4=_matrix(export_to_world),
        assembly_to_export_4x4=_matrix(export_to_world.inverse),
        roundtrip_symmetric_difference_mm3=volume_difference,
        orientation_note='Sheet flattened into XY; Z is thickness.' if face else 'Assembly orientation preserved; not a validated print orientation.',
    )


def _step_readback(path, expected):
    actual = cq.importers.importStep(str(path)).val()
    eb, ab = io.bounds(expected), io.bounds(actual)
    error = float(np.abs(np.asarray([eb['min'], eb['max']]) - np.asarray([ab['min'], ab['max']])).max())
    volume_error = abs(actual.Volume() - expected.Volume())
    limit = max(1e-5, expected.Volume() * 1e-8)
    checks = dict(valid=actual.isValid(), one_solid=len(actual.Solids()) == 1,
                  dimensions_match=error < 1e-5, volume_match=volume_error < limit)
    if not all(checks.values()):
        raise AssertionError(f'STEP readback mismatch {path}: {checks}, bbox={error}, volume={volume_error}')
    return dict(passed=True, checks=checks, bbox_error_mm=error, volume_error_mm3=volume_error,
                dimensions_mm=ab['size'], local_min_mm=ab['min'])


def _dxf_readback(path, expected, thickness, holes, slots, radius):
    doc = ezdxf.readfile(path)
    if doc.audit().has_errors or doc.units != ezdxf.units.MM:
        raise AssertionError(f'Invalid or non-mm DXF: {path}')
    model = doc.modelspace()
    if len(model.query('CIRCLE')) != len(holes) or len(model.query('ARC')) != 2 * len(slots):
        raise AssertionError(f'DXF hole/slot count mismatch: {path}')
    # This deliberately consumes the SAVED DXF, not the input hole table.  Its
    # true circular/arc wires are extruded and compared to the flattened STEP.
    # CadQuery imports each DXF layer as independent faces.  Extruding all
    # layers at once would union the holes back into the outline.  Respect the
    # saved OUTLINE / HOLES / SLOTS manufacturing-layer semantics explicitly.
    outline = cq.importers.importDXF(str(path), tol=1e-6, include=['OUTLINE'])
    actual = outline.extrude(thickness).val()
    cut_faces = cq.importers.importDXF(str(path), tol=1e-6, include=['HOLES', 'SLOTS'])
    cut_shapes = cut_faces.extrude(thickness + 2).val().translate((0, 0, -1))
    if len(cut_shapes.Solids()) != len(holes) + len(slots):
        raise AssertionError(f'DXF profile count mismatch: {path}')
    actual = actual.cut(cut_shapes).clean()
    eb, ab = io.bounds(expected), io.bounds(actual)
    bounds_error = float(np.abs(np.asarray([eb['min'], eb['max']]) - np.asarray([ab['min'], ab['max']])).max())
    volume_error = abs(actual.Volume() - expected.Volume())
    difference = expected.cut(actual).Volume() + actual.cut(expected).Volume()
    tolerance = max(1e-4, expected.Volume() * 1e-8)
    checks = dict(valid=actual.isValid(), one_solid=len(actual.Solids()) == 1,
                  bounds_match=bounds_error < 1e-5, volume_match=volume_error < tolerance,
                  exact_profile_matches=difference < tolerance)
    if not all(checks.values()):
        raise AssertionError(f'DXF/STEP mismatch {path}: {checks}, volume={volume_error}, difference={difference}')
    return dict(passed=True, checks=checks, circle_count=len(holes), slot_count=len(slots),
                outline_corner_radius_mm=radius, bbox_error_mm=bounds_error,
                volume_error_mm3=volume_error, symmetric_difference_mm3=difference,
                reconstructed_volume_mm3=actual.Volume(),
                source='DXF read back through CadQuery importDXF and extruded by sheet thickness')


def _file(path, root):
    return dict(path=path.relative_to(root).as_posix(), sha256=io.digest(path), bytes=path.stat().st_size)


def export_parts(parts, body_meta, lid_meta, out_path):
    """Write the 20 PA12 models, six sheets, two liner models and the washer.

    The floor and lid sheets are geometrically identical to R11-04 (see
    validation.json); the four wall sheets carry the round upper holes.
    Returns the manifest also saved as parts-manifest.json.
    """
    out = Path(out_path)
    out.mkdir(parents=True, exist_ok=True)
    nylon = [p for p in parts if p.get('role') == 'nylon' and p.get('cat') in ('corner', 'span', 'lidFrame')]
    liners = [p for p in parts if p.get('cat') == 'liner']
    metal = [p for p in parts if p.get('role') == 'metal' and p.get('cat') in ('panels', 'lidMetal')]
    if len(nylon) != 20 or len(liners) != 16 or len(metal) != 6:
        raise ValueError(f'Expected 20 PA12 + 16 liners + 6 sheets, received {len(nylon)} + {len(liners)} + {len(metal)}')
    models = []
    for kind, id, name in (('station', 'liner-station', 'L字ライナー（壁＋底）t1'), ('corner', 'liner-corner', 'L字ライナー（縦角）t1')):
        same = [p for p in liners if p['liner_kind'] == kind]
        volumes = [p['shape'].Volume() for p in same]
        sizes = [sorted(io.bounds(p['shape'])['size']) for p in same]
        if max(volumes) - min(volumes) > 1e-6 or any(max(abs(a - b) for a, b in zip(s, sizes[0])) > 1e-6 for s in sizes):
            raise AssertionError(f'{kind} liners are not one repeated model')
        models.append(dict(same[0], id=id, name=name, quantity=len(same),
                           note=same[0]['note'] + ' 8個とも同一形状（縦角用は上下反転で左右兼用）。'))
    washer_quantity = sum(p.get('role') == 'washer' for p in parts)
    washer = dict(id='round-washer', name='丸ワッシャー Ø15 / Ø5 / t1',
                  shape=roundwasher(0, 0, 0, 1), role='washer', cat='washer',
                  material='black ASA from user geometry reference', quantity=washer_quantity,
                  note='R11-04と同じ形状・同じ枚数。')
    selected = ([(p, 'pa12') for p in nylon] + [(p, 'aluminum') for p in metal]
                + [(p, 'home-print') for p in models] + [(washer, 'home-print')])
    records = []
    for source, directory in selected:
        id = source['id']
        face = source.get('face') if directory == 'aluminum' and id != 'lid-plate' else None
        if directory == 'aluminum' and id != 'lid-plate' and face not in FACES:
            raise ValueError(f'Missing body sheet face transform: {id}')
        shape, local_min, transform = _normalized(source['shape'], face)
        bb = io.bounds(shape)
        step_path = out / directory / (id + '.step')
        stl_path = out / directory / (id + '.stl')
        io.step(shape, step_path)
        step_check = _step_readback(step_path, shape)
        io.stl(shape, stl_path)
        stl_check = io.inspect_stl(stl_path, shape)
        files = dict(step=_file(step_path, out), stl=_file(stl_path, out))
        checks = dict(step=step_check, stl=stl_check)
        holes, slots, radius = [], [], 0.0
        if directory == 'aluminum':
            if id == 'lid-plate':
                holes = [(x - local_min[0], y - local_min[1], lid_meta['plate_hole_diameter_mm'])
                         for x, y in lid_meta['plate_holes_xy']]
                radius = lid_meta['plate_corner_radius_mm']
            else:
                for r in body_meta['hole_table']:
                    if r['face'] != face:
                        continue
                    x, y = r['uc'] - local_min[0], r['vc'] - local_min[1]
                    if r['angle'] is None:
                        holes.append((x, y, r['width']))
                    else:
                        slots.append((x, y, r['length'], r['width'], r['angle']))
            dxf_path = out / directory / (id + '.dxf')
            io.dxf(dxf_path, bb['size'][0], bb['size'][1], holes=holes, slots=slots, radius=radius)
            checks['dxf'] = _dxf_readback(dxf_path, shape, bb['size'][2], holes, slots, radius)
            files['dxf'] = _file(dxf_path, out)
        record = dict(id=id, name=source.get('name', id), category=directory,
                      quantity=source.get('quantity', 1),
                      material=source.get('material', 'PA12-HP black candidate' if directory == 'pa12'
                                          else 'A5052 black anodized candidate'),
                      dimensions_mm=bb['size'], volume_mm3=shape.Volume(), transform=transform,
                      files=files, checks=checks, note=source.get('note', ''), production_approved=False)
        if directory == 'aluminum':
            record['flat_pattern'] = dict(thickness_mm=bb['size'][2], corner_radius_mm=radius,
                                          round_holes_xy_d_mm=holes, slots_xy_length_width_angle_mm=slots)
            record['changed_from_r11_04'] = id not in ('panel-floor', 'lid-plate')
        records.append(record)
    wid = [p['id'] for p in parts if p.get('role') == 'washer']
    washers = dict(body_outside=sum(i.startswith('washer-out-') for i in wid),
                   body_upper_inside=sum(i.startswith('washer-in-') for i in wid))
    washers['lid_wall'] = len(wid) - sum(washers.values())
    rows = ['panel_id,shape,x_mm,y_mm,total_length_mm,width_or_diameter_mm,angle_deg']
    per_sheet = {}
    for r in records:
        if r['category'] != 'aluminum':
            continue
        fp = r['flat_pattern']
        per_sheet[r['id']] = dict(slot=len(fp['slots_xy_length_width_angle_mm']), round=len(fp['round_holes_xy_d_mm']))
        rows += [f"{r['id']},slot,{x:.3f},{y:.3f},{l:g},{w:g},{a:g}" for x, y, l, w, a in fp['slots_xy_length_width_angle_mm']]
        rows += [f"{r['id']},round,{x:.3f},{y:.3f},{d:g},{d:g}," for x, y, d in fp['round_holes_xy_d_mm']]
    hole_map = out / 'panel-hole-map.csv'
    hole_map.write_text('\n'.join(rows) + '\n', encoding='utf-8')
    body_round = sum(v['round'] for k, v in per_sheet.items() if k != 'lid-plate')
    upper = P['expected_counts']['body_round_upper_holes']
    cutouts = dict(body_slots=sum(v['slot'] for v in per_sheet.values()), body_upper_round_holes=upper,
                   rail_round_holes=body_round - upper, lid_round_holes=per_sheet['lid-plate']['round'],
                   total=sum(v['slot'] + v['round'] for v in per_sheet.values()), per_sheet=per_sheet)
    pa12 = [r for r in records if r['category'] == 'pa12']
    body = sum(r['volume_mm3'] for r in pa12 if r['id'].startswith('body-'))
    lid = sum(r['volume_mm3'] for r in pa12 if r['id'].startswith('lid-'))
    manifest = dict(
        revision=P['revision'], model=P['model'], units='mm', production_approved=False,
        status='CAD_REVIEW_CANDIDATE_NOT_PHYSICALLY_VERIFIED',
        counts=dict(nylon_parts=len(nylon), sheetmetal_parts=len(metal), liner_models=len(models), liner_instances=len(liners),
                    washer_models=1, washer_instances=washer_quantity, part_models=len(records),
                    files=dict(Counter(k for r in records for k in r['files']))),
        pa12_volume_cm3=dict(body=body / 1000, lid=lid / 1000, total=(body + lid) / 1000),
        longest_pa12_dimension_mm=max(max(r['dimensions_mm']) for r in pa12),
        aluminum='Floor and lid sheets are geometrically identical to R11-04; the four wall sheets change only at the eight upper holes (slot -> round 5.5 mm). See validation.json.',
        body_screws=dict(positions=len(body_meta['hardware_stacks']), by_length_mm=body_meta['screw_lengths_mm'],
                         nuts_by_height_mm=dict(Counter(f"{s['nut_height_mm']:g}" for s in body_meta['hardware_stacks'])),
                         rule=P['hardware']['thin_nut_locations'], limit=P['hardware']['longer_screw_limit']),
        home_print='Liners and washers are home-printed black ASA (user decision 2026-12-06); they are not part of a supplier order.',
        washers=washers, lid_fasteners=lid_meta['counts'], sheet_cutouts=cutouts, hole_map=_file(hole_map, out),
        parts=records,
        validation=dict(passed=True, description='Every exported STEP read back; every STL is closed, positively oriented and CAD-consistent; every saved DXF extruded and compared with the sheet CAD.'),
        notes=[
            'Each recorded rigid transform restores the exact assembly placement.',
            'Local placement is a file datum, not a printer setup or validated print orientation.',
            'These checks do not establish physical fit, fastening strength, print straightness or manufacturing approval.',
        ],
    )
    io.write_json(out / 'parts-manifest.json', manifest)
    return manifest
