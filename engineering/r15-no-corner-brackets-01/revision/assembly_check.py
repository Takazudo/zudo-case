"""Straight-push assembly check for the R15 proposal.

Each printed guard, washer and bracket is withdrawn from its final position
along one fixed direction.  The check is a continuous swept envelope, not
sampled poses: the solid plus the prism of every one of its faces along the
travel vector is intersected with everything already installed at that step.
Faces touching nominally (zero clearance) slide without positive volume.

Scope: nominal CAD, rigid parts, pure translation.  Screws, nuts and loose
washers are not swept; tolerances, flexing, tool access and a physical build
are outside this check.
"""
from __future__ import annotations

import math

import cadquery as cq
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.gp import gp_Vec

from .core import FACES, bounds, box
from .reference_check import _load_reference

VOL = 1e-5
EPS = 1e-6


def _hit(a, b):
    return all(min(a[k + 3], b[k + 3]) - max(a[k], b[k]) > EPS for k in range(3))


def _sweep_bounds(b, v):
    return [min(b[k], b[k] + v[k]) for k in range(3)] + [max(b[k + 3], b[k + 3] + v[k]) for k in range(3)]


def _prisms(shape, vector):
    """Prism of every face that is not parallel to the travel direction."""
    direction = cq.Vector(*vector).normalized()
    out = []
    for face in shape.Faces():
        if face.geomType() == 'PLANE' and abs(face.normalAt().dot(direction)) < 1e-9:
            continue
        solid = cq.Shape.cast(BRepPrimAPI_MakePrism(face.wrapped, gp_Vec(*vector)).Shape())
        if solid.Volume() > VOL:
            out.append(solid)
    return out


def sweep_clear(moving, vector, fixed, boxes):
    """Return positive-volume hits of the continuous sweep against fixed parts."""
    hits, prisms, tests = [], [], 0
    for p in moving:
        for prism in _prisms(p['shape'], vector):
            prisms.append((p['id'], prism, bounds(prism)))
    for q in fixed:
        qb = boxes[q['id']]
        worst = 0.0
        for _, prism, pb in prisms:
            if not _hit(pb, qb):
                continue
            tests += 1
            worst = max(worst, prism.intersect(q['shape']).Volume())
        if worst > VOL:
            hits.append(dict(obstacle=q['id'], largest_prism_overlap_mm3=worst))
    return hits, len(prisms), tests


def _unit(v, travel):
    n = math.sqrt(sum(c * c for c in v))
    return [c / n * travel for c in v]


def check_assembly(parts, travel=40.0, lid_travel=40.0):
    ids = {p['id']: p for p in parts}
    refs, _ = _load_reference()
    reference = [dict(id=r['id'], shape=r['shape']) for r in refs]
    boxes = {p['id']: bounds(p['shape']) for p in parts}
    boxes.update({r['id']: list(r['box']) for r in refs})
    def group(test): return [p for p in parts if test(p)]
    def fasteners(kinds): return group(lambda p: p.get('fastener_site') and not p['id'].startswith('washer-bracket-') and p.get('kind') in kinds)
    def normal(p): return list(FACES[p['face']][3])
    installed = group(lambda p: p['cat'] == 'panels')
    steps = []

    def run(step, label, movers, vector_of, note):
        rows = []
        for p in movers:
            vector = _unit(vector_of(p), travel)
            fixed = [q for q in installed if q['id'] != p['id']]
            hits, prisms, tests = sweep_clear([p], vector, fixed, boxes)
            rows.append(dict(part=p['id'], withdraw_vector_mm=[round(v, 4) for v in vector],
                             install_direction=[round(-v / travel, 4) for v in vector],
                             face_prisms=prisms, boolean_tests=tests, obstacles=hits, clear=not hits))
            installed.append(p)
        steps.append(dict(step=step, label=label, note=note, already_installed=len(installed) - len(movers),
                          moves=rows, passed=all(r['clear'] for r in rows)))

    run(1, 'corner guards', group(lambda p: p['cat'] == 'corner'), lambda p: [0, p['sy'], 0],
        'Each corner guard slides along the side sheet onto its end. Checked against all five sheets standing, which also covers the guard-first order.')
    run(2, 'bottom spans', group(lambda p: p['cat'] == 'span' and p.get('kind') == 'bottom'), normal,
        'Each bottom span is pushed horizontally against its wall; its leaves cover the corner leaves.')
    run(2, 'station washers', group(lambda p: p['id'].startswith('washer-bracket-')),
        lambda p: [-c for c in normal(p)], 'One washer per bracket leg against the sheet.')
    run(2, 'station brackets', group(lambda p: p['cat'] == 'brackets'),
        lambda p: [-c for c in FACES[p['id'].split('-')[1]][3]], 'Brackets are set on the washers from inside.')
    installed += fasteners(('lower', 'center', 'floor-front', 'floor-side'))
    run(3, 'top spans', group(lambda p: p['cat'] == 'span' and p.get('kind') == 'top'), lambda p: [0, 0, 1],
        'Each top span is pushed straight down over the wall edge and the corner leaves.')
    installed += fasteners(('upper',))
    installed += group(lambda p: p.get('role') == 'foot')
    # Negative controls: directions that must be blocked, to show the sweep sees obstacles.
    controls = []
    for id, vector, why in (
            ('body-top-right-under', [1, 0, 0], 'the inside fence is behind the wall'),
            ('body-corner-1-1', [1, 0, 0], 'the groove wall is behind the side sheet'),
            ('body-corner-1-1', [1, 1, 0], 'the old diagonal direction no longer works with the groove'),
            ('body-bottom-right-under', [0, 0, 1], 'the lip is under the floor'),
            ('body-corner-1-1', [0, 0, 1], 'the lip is under the floor'),
            ('body-corner-1-1', [0, 0, -1], 'the cap is over the walls')):
        fixed = [q for q in installed if q['id'] != id]
        hits, prisms, tests = sweep_clear([ids[id]], _unit(vector, travel), fixed, boxes)
        controls.append(dict(part=id, withdraw_direction=vector, expected='blocked', reason=why,
                             obstacles=[h['obstacle'] for h in hits], blocked=bool(hits)))
    # A corner guard has no screw of its own; the laps under the span leaves must hold it.
    retention = []
    for p in group(lambda p: p['cat'] == 'corner'):
        for label, vector in (('outward along the side sheet', [0, p['sy'], 0]), ('outward along the front/back sheet', [p['sx'], 0, 0]),
                              ('outward diagonal', [p['sx'], p['sy'], 0]), ('up', [0, 0, 1]), ('down', [0, 0, -1])):
            fixed = [q for q in installed if q['id'] != p['id']]
            hits, prisms, tests = sweep_clear([p], _unit(vector, 5.0), fixed, boxes)
            blocked_by = [h['obstacle'] for h in hits]
            retention.append(dict(part=p['id'], direction=label, blocked=bool(hits), obstacles=blocked_by,
                                  station_screws=[b for b in blocked_by if b.startswith('shaft-')]))
    # Disclosure, not a pass criterion: what stands behind the front/back sheet ends.
    end_support = []
    for face, sy in (('front', -1), ('back', 1)):
        for sx in (-1, 1):
            b = boxes['panel-' + face]
            lo, hi = sorted((sx * 80.0, sx * max(abs(b[0]), abs(b[3]))))
            end = dict(id='panel-' + face, shape=ids['panel-' + face]['shape'].intersect(box(lo, hi, b[1] - 1, b[4] + 1, b[2] - 1, b[5] + 1)))
            fixed = [q for q in installed if q['id'] != end['id']]
            inward, _, _ = sweep_clear([end], [0, -sy * 3.0, 0], fixed, boxes)
            outward, _, _ = sweep_clear([end], [0, sy * 3.0, 0], fixed, boxes)
            end_support.append(dict(sheet=end['id'], end=sx, slice_from_x_mm=80.0, travel_mm=3.0,
                                    inward_obstacles=[h['obstacle'] for h in inward], outward_obstacles=[h['obstacle'] for h in outward]))
    # Guard-first order: the sheets go into the grooves of guards that are already in place.
    corners = group(lambda p: p['cat'] == 'corner')
    insertions = []
    for sx in (-1, 1):
        side = 'panel-right' if sx > 0 else 'panel-left'
        movers = [ids[side]] + [p for p in corners if p['sx'] == sx]
        hits, prisms, tests = sweep_clear(movers, [sx * travel, 0, 0], [ids['panel-floor']], boxes)
        insertions.append(dict(step='floor into the side grooves', moving=[p['id'] for p in movers], fixed=['panel-floor'],
                               withdraw_vector_mm=[sx * travel, 0, 0], obstacles=hits, clear=not hits,
                               note='A side sheet with its two corner guards meets the floor edge sideways; the floor enters between lip and rib.'))
    for face, sy in (('front', -1), ('back', 1)):
        fixed = [ids['panel-floor'], ids['panel-left'], ids['panel-right']] + corners
        hits, prisms, tests = sweep_clear([ids['panel-' + face]], [0, -sy * travel, 0], fixed, boxes)
        insertions.append(dict(step=face + ' sheet from inside', moving=['panel-' + face], fixed=[p['id'] for p in fixed],
                               withdraw_vector_mm=[0, -sy * travel, 0], obstacles=hits, clear=not hits,
                               note='The sheet is moved outward onto the rib, under the caps and between the two ridges.'))
    # Lid: the whole lid lifts straight up past the finished body and the rail frame.
    lid = group(lambda p: p['cat'].startswith('lid'))
    body = [p for p in parts if not p['cat'].startswith('lid')] + reference
    hits, prisms, tests = sweep_clear(lid, [0, 0, lid_travel], body, boxes)
    lid_report = dict(moving_components=len(lid), withdraw_vector_mm=[0, 0, lid_travel], face_prisms=prisms,
                      boolean_tests=tests, fixed_components=len(body), obstacles=hits, clear=not hits,
                      note='All 57 lid components lift together. The six rail meshes are represented by their enclosing boxes.')
    return dict(passed=all(s['passed'] for s in steps) and all(r['clear'] for r in insertions) and lid_report['clear'] and all(c['blocked'] for c in controls) and all(r['blocked'] for r in retention), travel_mm=travel,
                method='Continuous swept envelope: solid plus the prism of every non-parallel face along the travel vector; positive-volume intersection above 1e-5 mm3 counts as a hit.',
                steps=steps, sheet_insertions=insertions, lid_lift=lid_report, negative_controls=controls,
                corner_guard_retention=retention,
                front_back_end_support=dict(ends=end_support, held_at='bottom brackets and upper guard screws at X = +/-59.5',
                    physical_check='Inward movement of the front/back sheet ends and overall squareness. R14 had corner brackets behind these ends.'),
                scope='Nominal rigid CAD and pure translation in the stated order. Not a tolerance study, tool-access check or physical assembly trial.')
