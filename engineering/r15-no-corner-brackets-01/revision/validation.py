"""Nominal-CAD checks for the R15 proposal: solids, overlaps, counts, the
screw stacks, the groove and gap rules and the exact difference from R14.

Everything here is exact BRep geometry on nominal dimensions.  It is not a
physical fit, print-quality, strength or tightening test.
"""
from __future__ import annotations

import hashlib
import math
from pathlib import Path

import cadquery as cq

from .core import ROOT, P, W, D, H, T, XM, YM, SKIN, FACES, box, bounds, disk, world
from .lid import validate_lid

BASE = ROOT.parent / 'r14-bracket-01' / 'out'
EPS = 1e-6
VOL = 1e-5


def _digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _flat(shape, face=None):
    """Same local placement as the R14 exporter: face frame, minima at zero."""
    if face:
        frame = cq.Plane(origin=FACES[face][0], xDir=FACES[face][1], normal=FACES[face][3]).location
        shape = shape.moved(frame.inverse)
    b = bounds(shape)
    return shape.translate((-b[0], -b[1], -b[2]))


def _compare_with_r14(part, directory, face=None):
    path = BASE / directory / (part['id'] + '.step')
    old = cq.importers.importStep(str(path)).val()
    new = _flat(part['shape'], face)
    added, removed = new.cut(old).Volume(), old.cut(new).Volume()
    return dict(id=part['id'], r14_file=str(path.relative_to(ROOT.parent)), r14_sha256=_digest(path),
                added_volume_mm3=added, removed_volume_mm3=removed,
                identical=added < 1e-4 and removed < 1e-4)


def _stack(site, parts, boxes):
    """Layer sequence under the washer at one screw, beside the hole or slot.

    Two Ø2 probe rods run parallel to the screw, 4.5 mm off its axis across the
    slot direction, from the nut seat to the screw head.  Every layer must fill
    both rods completely and the layers must meet without gap or overlap.
    """
    f = site['face']
    u, v = site['bolt_axis_uv']
    n0, n1 = site['inner_seat'], site['bearing_n']
    across_u = site['slot_angle'] == 90
    rods = []
    for s in (-1, 1):
        du, dv = (4.5 * s, 0) if across_u else (0, 4.5 * s)
        rods.append(world(disk(u + du, v + dv, n0, n1, 1.0), f))
    normal = FACES[f][3]
    axis = next(k for k in range(3) if normal[k])
    offset = sum(FACES[f][0][k] * normal[k] for k in range(3))
    found = {}
    for p in parts:
        pb = boxes[p['id']]
        for rod in rods:
            rb = bounds(rod)
            if any(min(pb[k + 3], rb[k + 3]) - max(pb[k], rb[k]) <= EPS for k in range(3)):
                continue
            # One part can contribute two layers (a top span's outer and inner ear).
            for piece in p['shape'].intersect(rod).Solids():
                if piece.Volume() <= VOL:
                    continue
                cb = bounds(piece)
                lo, hi = sorted((cb[axis] * normal[axis] - offset, cb[axis + 3] * normal[axis] - offset))
                key = (p['id'], round(lo, 6) + 0.0, round(hi, 6) + 0.0)
                found[key] = found.get(key, 0.0) + piece.Volume()
    layers = [dict(part=id, n_mm=[lo, hi], fills_both_rods=abs(volume - 2 * math.pi * (hi - lo)) < 1e-3)
              for (id, lo, hi), volume in found.items()]
    layers.sort(key=lambda r: -r['n_mm'][1])
    contiguous = (bool(layers) and abs(layers[0]['n_mm'][1] - n1) < EPS and abs(layers[-1]['n_mm'][0] - n0) < EPS
                  and all(abs(a['n_mm'][0] - b['n_mm'][1]) < EPS for a, b in zip(layers, layers[1:])))
    return dict(site=site['id'], face=f, kind=site['kind'], layers=layers,
                passed=contiguous and all(r['fills_both_rods'] for r in layers))


def _slot_checks(parts, boxes, sites):
    """Check both ends in the assembled sheet and printed layers.

    Probe the whole slot through the sheet and guards. Separately recover
    each circular leg bore from the bracket solid and project its axis onto
    the slot face. Every bore must match exactly one of the 16 centers.
    """
    from .core import slot, worldpoint
    bores = []
    for p in parts:
        if p['cat'] != 'brackets':
            continue
        for side in p['shape'].Faces():
            if side.geomType() != 'CYLINDER':
                continue
            bb = bounds(side)
            axis = min(range(3), key=lambda k: bb[k+3]-bb[k])
            center = [(bb[k]+bb[k+3])/2 for k in range(3)]
            bores.append((p['id'],axis,center))
    assert len(bores) == 16
    records = []
    for site in sites:
        angle = site['slot_angle']
        if angle is None:
            continue
        f = site['face']
        u,v = site['bolt_axis_uv']
        length,width = P['slots']['new_length'],P['slots']['width']
        normal = FACES[f][3]
        axis = next(i for i,d in enumerate(normal) if d)
        pt = worldpoint(f,u,v,-T-P['washers']['thickness']-1)
        match = min((b for b in bores if b[1]==axis),key=lambda b: math.dist(pt,b[2]))
        bores.remove(match)
        error = math.dist(pt,match[2])
        core = world(slot(u,v,length,width,-T,SKIN,angle),f)
        bb = bounds(core)
        blocked = 0.0
        for p in parts:
            if p['cat'] not in ('panels','corner','span'):
                continue
            other=boxes[p['id']]
            if all(min(bb[k+3],other[k+3])-max(bb[k],other[k])>EPS for k in range(3)):
                blocked += core.intersect(p['shape']).Volume()
        records.append(dict(site=site['id'],bracket=match[0],axis_xyz=site['axis_xyz'],
                            bore_center_error_mm=round(error,8),blocked_mm3=blocked,
                            passed=error<EPS and blocked<VOL))
    return records


def _round_hole_checks(body_meta, ids):
    """Upper stations: sheet and printed layers have a Ø5.5 hole, solid beside it."""
    rows = []
    for site in body_meta['hardware_stacks']:
        if site['kind'] != 'upper':
            continue
        f = site['face']
        u, v = site['bolt_axis_uv']
        bore = world(disk(u, v, -2.5, SKIN, P['slots']['upper_round_hole_diameter'] / 2 - .01), f)
        beyond = [world(disk(u, v + s * 5.5, -2.5, SKIN, 1.0), f) for s in (-1, 1)]
        layers = [p for p in ids.values() if p['cat'] in ('corner', 'span')] + [ids['panel-' + f]]
        in_bore = sum(p['shape'].intersect(bore).Volume() for p in layers)
        solid = sum(p['shape'].intersect(b).Volume() for p in layers for b in beyond)
        # Two Ø2 rods through the inside ear (1), the sheet (T) and the skin; where the slot ends used to be.
        expected = 2 * math.pi * (1.0 + T + SKIN)
        rows.append(dict(site=site['id'], sheet_and_printed_volume_in_bore_mm3=in_bore,
                         volume_beside_bore_mm3=solid, expected_beside_bore_mm3=expected,
                         passed=in_bore < VOL and abs(solid - expected) < 1e-3))
    return rows


def _inside_features(parts):
    """What the printed guards put inside the cavity: only the declared groove walls."""
    cavity = box(-XM, XM, -YM, YM, T, H)
    cover = P['guard']['cover']
    gap = P['locators']['panel_edge_gap']
    # Corner guards: a wall within 1 mm of a side sheet, at the bottom or the top edge only.
    layer = box(-XM, XM, -YM, YM, T, H).cut(box(-XM + gap, XM - gap, -YM - 1, YM + 1, T - 1, H + 1))
    middle = box(-XM, XM, -YM, YM, T + gap + cover + EPS, H - cover - EPS)
    rows = []
    for p in parts:
        if p['cat'] not in ('corner', 'span'):
            continue
        inside = p['shape'].intersect(cavity)
        volume = inside.Volume()
        lowest = bounds(inside)[2] if volume > VOL else None
        if p['cat'] == 'corner':
            stray = inside.cut(layer).Volume() + inside.intersect(middle).Volume() if volume > VOL else 0.0
            passed, rule = volume > VOL and stray < VOL, 'side-sheet groove walls only'
        elif p.get('kind') == 'top':
            stray = 0.0
            passed, rule = lowest is not None and lowest >= 64 - EPS, 'upper fence and ears only'
        else:
            stray = volume
            passed, rule = volume < VOL, 'nothing inside'
        rows.append(dict(id=p['id'], rule=rule, volume_inside_cavity_mm3=volume, lowest_inside_z_mm=lowest,
                         volume_outside_the_rule_mm3=stray, passed=passed))
    return rows


def _gap_setters(parts):
    """The sheet gaps are set by printed ribs and ridges, never by a bracket_washer."""
    gap = P['locators']['panel_edge_gap']
    printed = [p for p in parts if p['cat'] in ('corner', 'span')]
    bracket_washers = [p for p in parts if p['id'].startswith('washer-bracket-')]
    rows = []
    def row(id, region, length):
        inside = [(p['id'], p['shape'].intersect(region).Volume()) for p in printed]
        owners = sorted(i for i, v in inside if v > VOL)
        bracket_washer = sum(p['shape'].intersect(region).Volume() for p in bracket_washers)
        rows.append(dict(gap=id, set_by=owners, printed_volume_in_gap_mm3=sum(v for _, v in inside), gap_length_mm=length,
                         bracket_washer_volume_mm3=bracket_washer, passed=bool(owners) and bracket_washer < VOL))
    for f in ('front', 'back', 'right', 'left'):
        half = (XM - gap) if f in ('front', 'back') else D / 2
        row('floor-to-' + f, world(box(-half, half, T, T + gap, -T, 0), f), 2 * half)
    for sx in (-1, 1):
        for sy in (-1, 1):
            xs, ys = sorted((sx * (XM - gap), sx * XM)), sorted((sy * YM, sy * D / 2))
            row(f'side-to-end-{sx}-{sy}', box(*xs, *ys, T + gap, H), H - T - gap)
    return rows


def _removed_slots(face):
    """The four R14 corner slots of one wall sheet, in face coordinates."""
    from .body import SLOT_INSET
    from .core import slot
    half = (W if face in ('front', 'back') else D) / 2 - SLOT_INSET
    return [slot(s * half, z, P['slots']['new_length'], P['slots']['width'], -T, 0)
            for z in P['removed_corner_joints']['r14_slot_centers_z'] for s in (-1, 1)]


def _wall_fill(part, face):
    """R15 wall minus R14 wall must be exactly the four former corner slots."""
    row = _compare_with_r14(part, 'aluminum', face)
    slots = [world(s, face) for s in _removed_slots(face)]
    unfilled = sum(s.cut(part['shape']).Volume() for s in slots)
    expected = sum(s.Volume() for s in slots)
    row.update(expected_fill_mm3=expected, unfilled_slot_volume_mm3=unfilled,
               passed=unfilled < VOL and row['removed_volume_mm3'] < 1e-4 and abs(row['added_volume_mm3'] - expected) < 1e-3)
    return row


def _guard_delta(part):
    """A corner guard may only lose material, and only inside the four R14 plaques."""
    row = _compare_with_r14(part, 'pa12')
    old = cq.importers.importStep(str(BASE / 'pa12' / (part['id'] + '.step'))).val()
    b = bounds(part['shape'])
    old = old.translate((b[0], b[1], b[2]))
    sx, sy = part['sx'], part['sy']
    joints = P['removed_corner_joints']
    half_w, half_h = joints['r14_guard_plaque_width'] / 2, joints['r14_guard_plaque_height'] / 2
    zones, leftovers = [], 0.0
    for face, sign in (('right' if sx > 0 else 'left', sy if sx > 0 else -sy), ('back' if sy > 0 else 'front', -sx if sy > 0 else sx)):
        # Plaques were centered 12.5 mm inside the inner sheet plane, over the skin only.
        center = sign * ((XM if face in ('front', 'back') else YM) - 12.5)
        cover_edge = sign * ((W if face in ('front', 'back') else D) / 2 - P['guard']['cover'])
        inner = center - sign * half_w
        for z in joints['r14_slot_centers_z']:
            zones.append(world(box(*sorted((center - half_w, center + half_w)), z - half_h, z + half_h, 0, SKIN), face))
            open_area = world(box(*sorted((inner, cover_edge - sign * EPS)), z - half_h, z + half_h, 0, SKIN), face)
            leftovers += part['shape'].intersect(open_area).Volume()
    removed = old.cut(part['shape'])
    outside = removed.cut(*zones).Volume()
    row.update(removed_outside_plaques_mm3=outside, plaque_material_left_mm3=leftovers,
               passed=row['added_volume_mm3'] < 1e-4 and row['removed_volume_mm3'] > 1 and outside < 1e-4 and leftovers < VOL)
    return row


def validate_all(parts, body_meta, lid_meta):
    ids = {p['id']: p for p in parts}
    boxes = {p['id']: bounds(p['shape']) for p in parts}
    collisions, tested = [], 0
    for i, a in enumerate(parts):
        for b in parts[i + 1:]:
            ba, bc = boxes[a['id']], boxes[b['id']]
            if any(min(ba[k + 3], bc[k + 3]) - max(ba[k], bc[k]) <= 1e-5 for k in range(3)):
                continue
            tested += 1
            v = a['shape'].intersect(b['shape']).Volume()
            if v > VOL:
                collisions.append(dict(a=a['id'], b=b['id'], volume_mm3=v))
    table = {r['id']: r for r in body_meta['hole_table']}
    sites = [dict(s, slot_angle=table[s['id']]['angle']) for s in body_meta['hardware_stacks']]
    stacks = [_stack(s, parts, boxes) for s in sites]
    nuts = []
    for s in sites:
        nut = ids['nut-' + s['id']]['shape']
        if s['inside_washer']:seat=ids['washer-in-'+s['id']]
        elif s['kind'] in ('upper','center'):seat=ids[s['inner_layer_owner']]
        else:seat=None
        if seat is None:
            seat = min((p for p in parts if p['cat'] == 'brackets'), key=lambda p: nut.distance(p['shape']))
        nuts.append(dict(site=s['id'], seat=seat['id'], gap_mm=nut.distance(seat['shape'])))
    rounds = _round_hole_checks(body_meta, ids)
    inside = _inside_features(parts)
    gaps = _gap_setters(parts)
    panels = [_wall_fill(ids['panel-' + f], f) for f in ('front', 'back', 'right', 'left')]
    for row in (_compare_with_r14(ids['panel-floor'], 'aluminum', 'floor'), _compare_with_r14(ids['lid-plate'], 'aluminum')):
        panels.append(dict(row, passed=row['identical']))
    corner_guards = [_guard_delta(p) for p in parts if p['cat'] == 'corner']
    spans = [_compare_with_r14(p, 'pa12') for p in parts if p['cat'] == 'span']
    alignments = _slot_checks(parts, boxes, sites)
    pads=[]
    lowest_head=min(boxes['head-'+s['id']][2] for s in sites if s['face']=='floor')
    for p in parts:
        if p['cat']!='corner': continue
        foot=ids[f"foot-{p['sx']}-{p['sy']}"]
        bottom=boxes[p['id']][2]
        # The complete rubber footprint must bear on the flat, integral land.
        plug=foot['shape'].translate((0,0,P['feet']['height']))
        missing=plug.cut(p['shape']).Volume()
        pads.append(dict(id=p['id'],z_mm=bottom,head_clearance_mm=round(lowest_head-bottom,5),
            foot_clearance_mm=round(lowest_head-boxes[foot['id']][2],5),unsupported_mm3=missing,
            passed=missing<VOL and abs(boxes[foot['id']][5]-bottom)<EPS and lowest_head-bottom>=.6-EPS))
    seam_checks=[]
    for face in ('left','right'):
        for kind in ('center','rail'):
            row=next(r for r in table.values() if r['face']==face and r['kind']==kind and abs(r['uc'])<.01)
            edge='top' if kind=='rail' else 'bottom'
            u,v=row['uc'],row['vc']
            bore=world(disk(u,v,-T,SKIN,2.74),face)
            for name,lo,hi in [('under',0,1.5),('over',1.5,3)]:
                key=f'body-{edge}-{face}-{name}'
                shape=ids[key]['shape']
                ring=world(disk(u,v,lo,hi,7.49,2.76),face)
                missing=ring.cut(shape).Volume()
                blocked=shape.intersect(bore).Volume()
                back=world(disk(u,v,-T-8,-T,5),face)
                inner=shape.intersect(back).Volume()
                seam_checks.append(dict(id=key,site=row['id'],bore_blocked_mm3=blocked,missing_seat_mm3=missing,
                    inside_mm3=inner,passed=max(missing,blocked,inner)<VOL))
    lid_frames = [_compare_with_r14(p, 'pa12') for p in parts if p['cat'] == 'lidFrame']
    lid = validate_lid([p for p in parts if p['cat'].startswith('lid')], lid_meta)
    expected = P['expected_counts']
    counts = dict(
        new_components=len(parts), body_screw_sites=len(sites),
        body_slots=sum(r['angle'] is not None for r in body_meta['hole_table']),
        body_round_rail_holes=sum(r['kind'] == 'rail' for r in body_meta['hole_table']),
        body_round_upper_holes=sum(r['kind'] == 'upper' and r['angle'] is None for r in body_meta['hole_table']),
        body_round_lower_centers=sum(r['kind']=='center' and r['angle'] is None for r in table.values()),
        body_lock_nuts=sum(s['nut_type']=='nylon-lock' for s in sites),
        body_normal_nuts=sum(s['nut_type']=='normal' for s in sites),
        body_brackets=sum(p['cat'] == 'brackets' for p in parts),
        body_nylon_parts=sum(p['cat'] in ('corner', 'span') for p in parts),
        body_liners=sum(p['cat'] == 'liner' for p in parts),
        body_bracket_washers=sum(p['id'].startswith('washer-bracket-') for p in parts),
        lid_nylon_parts=sum(p['cat'] == 'lidFrame' for p in parts),
        loose_washers=sum(p.get('role') == 'washer' for p in parts),
        lid_plate_bolt_holes=len(lid_meta['plate_holes_xy']),
        upper_printed_round_holes=body_meta['upper_printed_round_holes'])
    checks = dict(
        every_component_valid_single_solid=all(p['shape'].isValid() and len(p['shape'].Solids()) == 1 for p in parts),
        no_component_positive_overlap=not collisions,
        all_expected_counts_match=all(counts[k] == expected[k] for k in counts),
        all_26_screw_stacks_solid_and_contiguous=len(stacks) == 26 and all(r['passed'] for r in stacks),
        all_26_nuts_seated=len(nuts) == 26 and all(r['gap_mm'] < EPS for r in nuts),
        eight_upper_holes_are_round_in_sheet_and_print=len(rounds) == 8 and all(r['passed'] for r in rounds),
        all_nylon_lock_screws_reach_nut_end_in_nominal_model=all(s['projection_mm']>=-EPS for s in sites if s['nut_type']=='nylon-lock'),
        normal_nut_contact_only=all(s['nominal_overlap_mm']>0 and s['length_mm']==8 for s in sites if s['nut_type']=='normal'),
        four_flat_lands_clear_all_floor_heads=len(pads)==4 and all(r['passed'] for r in pads),
        both_leaves_at_all_four_centers=len(seam_checks)==8 and all(r['passed'] for r in seam_checks),
        inside_printed_features_are_only_the_declared_groove_walls=all(r['passed'] for r in inside),
        all_eight_sheet_gaps_are_set_by_printed_ribs_not_washers=len(gaps) == 8 and all(r['passed'] for r in gaps),
        bracket_slots_aligned=len(alignments)==16 and all(r['passed'] for r in alignments),
        walls_only_lose_the_corner_slots=len(panels)==6 and all(r['passed'] for r in panels),
        corner_guards_only_lose_the_screw_plaques=len(corner_guards)==4 and all(r['passed'] for r in corner_guards),
        twelve_span_guards_unchanged=len(spans)==12 and all(r['identical'] for r in spans),
        no_vertical_corner_joint_left=not any('corner' in str(p.get('kind')) or p['id'].startswith('bracket-corner') for p in parts),
        lid_frames_unchanged=len(lid_frames)==8 and all(r['identical'] for r in lid_frames),
        lid_checks_pass=lid['passed'])
    return dict(passed=all(checks.values()), checks=checks, component_count=len(parts), counts=counts,
                expected_counts={k: expected[k] for k in counts}, pairwise_intersection_tests=tested,
                collisions=collisions, screw_stacks=stacks, bracket_slots=alignments, corner_lands=pads, center_laps=seam_checks,
                hardware_review=dict(physical_fit_verified=False,
                    full_nut_coverage=all(s['projection_mm']>=-EPS for s in sites),
                    partial_thread_sites=[dict(site=s['id'],overlap_mm=s['nominal_overlap_mm'],nut_mm=s['nut_height_mm'])
                                          for s in sites if s['projection_mm'] < -EPS],
                    bracket_bore_photo_mm=P['joint_stations']['bracket_bore_from_bend'],
                    note='Check stock bracket hole offsets, M5x8 engagement and nylon locking on actual parts before ordering.'),
                screw_projection_beyond_nut_mm={s['id']: round(s['projection_mm'], 4) for s in sites}, nut_seats=nuts, upper_round_holes=rounds,
                inside_features=inside, sheet_gap_setters=gaps, aluminum_vs_r14=panels, corner_guards_vs_r14=corner_guards, spans_vs_r14=spans, lid_frames_vs_r14=lid_frames, lid=lid,
                scope='Nominal CAD geometry only. Assembly motions and original-frame clearance are separate reports; no physical, load, fatigue or print-process test.')
