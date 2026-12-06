"""Straight-push assembly check for the R12 proposal.

Each printed guard, liner and bracket is withdrawn from its final position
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
import time

import cadquery as cq
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.gp import gp_Vec

from .core import FACES, bounds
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
    start = time.time()
    ids = {p['id']: p for p in parts}
    refs, _ = _load_reference()
    reference = [dict(id=r['id'], shape=r['shape']) for r in refs]
    boxes = {p['id']: bounds(p['shape']) for p in parts}
    boxes.update({r['id']: list(r['box']) for r in refs})
    def group(test): return [p for p in parts if test(p)]
    def fasteners(kinds): return group(lambda p: p.get('fastener_site') and p.get('kind') in kinds)
    def normal(p): return list(FACES[p['face']][3])
    def corner_of(p):
        b = boxes[p['id']]
        return [1 if b[0] + b[3] > 0 else -1, 1 if b[1] + b[4] > 0 else -1]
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

    run(1, 'corner guards', group(lambda p: p['cat'] == 'corner'), lambda p: [p['sx'], p['sy'], 0],
        'Each corner shell is pushed horizontally onto the standing walls and the floor corner.')
    run(1, 'corner liners', group(lambda p: p['cat'] == 'liner' and p.get('liner_kind') == 'corner'),
        lambda p: [0, -p['sy'], 0], 'Each liner slides along the side wall into the corner; its tongue enters the sheet gap.')
    run(1, 'corner brackets', group(lambda p: p['id'].startswith('bracket-corner-')),
        lambda p: [-c for c in corner_of(p)] + [0], 'Brackets are set against the liners from inside.')
    installed += fasteners(('corner',))
    run(2, 'bottom spans', group(lambda p: p['cat'] == 'span' and p.get('kind') == 'bottom'), normal,
        'Each bottom span is pushed horizontally against its wall; its leaves cover the corner leaves.')
    run(2, 'station liners', group(lambda p: p['cat'] == 'liner' and p.get('liner_kind') == 'station'),
        lambda p: [-c for c in normal(p)], 'Each liner slides outward on the floor until its toe is under the wall.')
    run(2, 'station brackets', group(lambda p: p['cat'] == 'brackets' and not p['id'].startswith('bracket-corner-')),
        lambda p: [-c for c in FACES[p['id'].split('-')[1]][3]], 'Brackets are set on the liners from inside.')
    installed += fasteners(('lower', 'floor-front', 'floor-side'))
    run(3, 'top spans', group(lambda p: p['cat'] == 'span' and p.get('kind') == 'top'), lambda p: [0, 0, 1],
        'Each top span is pushed straight down over the wall edge and the corner leaves.')
    installed += fasteners(('upper',))
    installed += group(lambda p: p.get('role') == 'foot')
    # Negative controls: directions that must be blocked, to show the sweep sees obstacles.
    controls = []
    for id, vector, why in (
            ('body-top-right', [1, 0, 0], 'the inside fence is behind the wall'),
            ('body-bottom-right', [0, 0, 1], 'the lip is under the floor'),
            ('body-corner-1-1', [0, 0, 1], 'the lip is under the floor'),
            ('body-corner-1-1', [0, 0, -1], 'the cap is over the walls')):
        fixed = [q for q in installed if q['id'] != id]
        hits, prisms, tests = sweep_clear([ids[id]], _unit(vector, travel), fixed, boxes)
        controls.append(dict(part=id, withdraw_direction=vector, expected='blocked', reason=why,
                             obstacles=[h['obstacle'] for h in hits], blocked=bool(hits)))
    # Lid: the whole lid lifts straight up past the finished body and the rail frame.
    lid = group(lambda p: p['cat'].startswith('lid'))
    body = [p for p in parts if not p['cat'].startswith('lid')] + reference
    hits, prisms, tests = sweep_clear(lid, [0, 0, lid_travel], body, boxes)
    lid_report = dict(moving_components=len(lid), withdraw_vector_mm=[0, 0, lid_travel], face_prisms=prisms,
                      boolean_tests=tests, fixed_components=len(body), obstacles=hits, clear=not hits,
                      note='All 57 lid components lift together. The six rail meshes are represented by their enclosing boxes.')
    return dict(passed=all(s['passed'] for s in steps) and lid_report['clear'] and all(c['blocked'] for c in controls), travel_mm=travel,
                method='Continuous swept envelope: solid plus the prism of every non-parallel face along the travel vector; positive-volume intersection above 1e-5 mm3 counts as a hit.',
                steps=steps, lid_lift=lid_report, negative_controls=controls, seconds=round(time.time() - start, 1),
                scope='Nominal rigid CAD and pure translation in the stated order. Not a tolerance study, tool-access check or physical assembly trial.')
