"""Compare the shipped STEP, DXF, two scenes and preview with the new build."""
import copy
import csv
import gzip
import json
from pathlib import Path
import sys

import cadquery as cq
import manifold3d as md
import numpy as np
from shapely import Polygon, box
import trimesh as tr

from rebuild import HERE, VIEW, DIST, INDEX
sys.path.insert(0, str(HERE/'cad'))
import design
from plates import layout


def check_profiles(plates, ten):
    by_id = {p['id']: p for p in plates}
    ligaments = []
    for p in plates:
        outline = Polygon(p['outline'])
        assert outline.is_valid
        for kind, x, y, w, h in p['holes']:
            if kind != 'socket':
                continue
            rect = box(x-w/2, y-h/2, x+w/2, y+h/2)
            assert outline.contains(rect)
            ligaments.append(rect.distance(outline.boundary))
        if 'lip-' in p['key']:
            assert np.isclose(abs(p['center']), (150 if ten else 170.5)-8.1)
            assert np.allclose(outline.bounds[1::2], np.array([-5.5,22])+(80 if ten else 67.5))
            assert len(p['outline']) == (12 if ten else 4)
        for tab in p['tabs']:
            target = by_id[tab['to']]
            lo, hi = np.array(tab['box'])
            axis = target['axis']
            d = np.abs([lo[axis]-target['center'],hi[axis]-target['center']])
            assert np.allclose(sorted(d), [2.2, 2.65 if axis == 0 else 2.5])
            assert abs(hi[p['axis']]-lo[p['axis']]-5) < 1e-7
    assert min(ligaments) >= 3.29
    assert plates == layout(ten), 'outline, aperture, joint or placement diverged from R1'
    return min(ligaments)


def negatives(plates, ten):
    for name in ['missing receiver','edge cut','broken vent','wrong datum','mirror']:
        trial = copy.deepcopy(plates)
        if name in ['missing receiver','broken vent','edge cut']:
            kind = 'vent' if name=='broken vent' else 'socket'
            p,h = next((p,h) for p in trial for h in p['holes'] if h[0]==kind)
            if name=='edge cut':
                h[2] = Polygon(p['outline']).bounds[1]
            else:
                p['holes'].remove(h)
        elif name=='wrong datum':
            next(p for p in trial if p['key']=='roof')['center'] += 2
        else:
            for p in trial:
                if p['axis']==0:
                    p['center'] *= -1
                else:
                    for v in p['outline']:
                        v[0] *= -1
        try:
            check_profiles(trial,ten)
        except AssertionError:
            continue
        raise AssertionError(name)


def step(root, fresh, plates):
    solids = {}
    for depth in (0,30,50):
        name = 'body' if not depth else f'lid-{depth}'
        selected = [p for p in plates if p['depth']==depth]
        for directory in [root,fresh]:
            imported = cq.importers.importStep(str(directory/(name+'.step'))).val()
            assert imported.isValid() and len(imported.Solids())==len(selected)
            for p, s in zip(selected,imported.Solids(),strict=True):
                # Full volume and symmetric difference include all openings and reliefs.
                other = solids.get(p['id']) or design.make(p)
                assert abs(s.Volume()-other.Volume()) < 1e-5
                assert abs(s.Volume()-s.intersect(other).Volume()) < 1e-5, p['id']
                solids[p['id']] = s
    return design.verify(plates,solids)


def mesh(data):
    pos,tri = data
    return tr.Trimesh(np.array(pos).reshape(-1,3),np.array(tri).reshape(-1,3),process=False)


def check_floor_shims(model):
    """Check the nominal M5 shaft, independent of the mesh bounding box."""
    root = Path('tenbox-v2')
    with (root/'BOM.csv').open() as source:
        bom = {row['part']: row for row in csv.DictReader(source)}
    parts = {p['id']: p for p in model['parts']}
    pads = {name for name in parts if parts[name]['ref'] == 'flat-t05'}
    assert pads == {f'pad-floor-bracket-{side}-{i}' for side in ('front','back') for i in (1,2,8,9)}
    ring = cq.Workplane('XY').circle(7.5).circle(2.5).extrude(.5).val()
    ring.exportStep('flat-t05.step')
    shim = cq.importers.importStep('flat-t05.step').val()
    for pad in sorted(pads):
        bolt = pad.replace('pad-floor-', 'floor-bolt-')
        row = bom[bolt]
        mount = np.array(json.loads(row['transform_mm']))
        np.testing.assert_array_equal(mount[:,:3], np.diag([1,-1,-1]))
        np.testing.assert_array_equal(mount.ravel(), parts[bolt]['matrix'])
        pos = np.array(parts[pad]['matrix']).reshape(3,4)[:,3]
        np.testing.assert_array_equal(pos[:2], mount[:2,3])
        assert pos[2] == (41 if '-front-' in pad else 5)
        shaft = cq.importers.importStep(str(root/row['step'])).val()
        shaft = shaft.rotate((0,0,0),(1,0,0),180).translate(tuple(mount[:,3]))
        assert shaft.intersect(shim.translate(tuple(pos))).Volume() < 1e-5, pad
    print('10BOX: 8 shim axes and STEP shaft clearances verified')


def check_shim_meshes(scene, active):
    # GLB uses metres. Check the placed mesh pair in mm, including the bore.
    def solid(name):
        matrix, key = scene.graph[name]
        part = scene.geometry[key].copy().apply_transform(matrix).apply_scale(1000)
        body = md.Manifold(md.Mesh64(vert_properties=np.array(part.vertices),
                                     tri_verts=np.array(part.faces,dtype=np.uint64)))
        assert body.status() == md.Error.NoError and not body.is_empty(), name
        return body
    for p in active:
        if p['ref'] == 'flat-t05':
            pad = p['id']
            bolt = pad.replace('pad-floor-', 'floor-bolt-')
            overlap = solid(pad) ^ solid(bolt)
            assert overlap.status() == md.Error.NoError and abs(overlap.volume()) < 1e-5, pad


def compare_scene(model, case):
    if case == '10box-v2':
        check_floor_shims(model)
    fresh = json.loads(gzip.decompress(Path('data',case+'.bin').read_bytes()))
    assert model['parts']==fresh['parts']
    geo = {k:mesh(data) for k,data in model['geometries'].items()}
    for k,g in geo.items():
        new = mesh(fresh['geometries'][k])
        # OCCT may triangulate coplanar quads along different diagonals.
        np.testing.assert_array_equal(g.vertices,new.vertices)
        assert abs(g.area-new.area)<1e-5
        if g.is_volume:
            assert new.is_volume and abs(g.volume-new.volume)<1e-5
    world = {}
    for p in model['parts']:
        transform = np.vstack([np.array(p['matrix']).reshape(3,4), [0,0,0,1]])
        assert abs(np.linalg.det(transform[:3,:3])-1)<1e-6
        world[p['id']] = geo[p['ref']].copy().apply_transform(transform)
    for depth in (30,50):
        active = [p for p in model['parts'] if p['depth'] in (0,depth)]
        assert sum(p['type']=='angle' for p in active)==16
        assert sum(p['type']=='lipBolt' for p in active)==4
        assert sum(p['ref']=='flat-t05' for p in active)==(8 if case=='10box-v2' else 0)
        for directory in (DIST,Path('data')):
            scene = tr.load(directory/f'{case}-{depth}.glb',force='scene',process=False)
            if case == '10box-v2':
                check_shim_meshes(scene, active)
            assert set(scene.graph.nodes_geometry)=={p['id'] for p in active}
            for p in active:
                matrix, key = scene.graph[p['id']]
                part = scene.geometry[key].copy().apply_transform(matrix)
                expected = world[p['id']].vertices[:,[0,2,1]]*[.001,.001,-.001]
                np.testing.assert_allclose(part.vertices,expected,atol=5e-8,rtol=0)
                if directory==DIST:
                    np.testing.assert_array_equal(part.faces,world[p['id']].faces)
        screen(active,world,depth)


def screen(active,world,depth):
    solids = {}
    skipped = set()
    for p in active:
        g = world[p['id']]
        if not g.is_volume:
            assert p['type']=='pcb', p['id']
            skipped.add(p['id'])
            continue
        body = md.Manifold(md.Mesh64(vert_properties=np.array(g.vertices,dtype=float),
                                    tri_verts=np.array(g.faces,dtype=np.uint64)))
        assert body.status()==md.Error.NoError
        solids[p['id']] = body
    for lift in [0,5.5,16,80,160]:
        count = 0
        for sheet in active:
            if 'profile' not in sheet: continue
            a = sheet['id']
            for item in active:
                b = item['id']
                if 'profile' in item or b in skipped: continue
                dz = lift*(bool(item['depth'])-bool(sheet['depth']))
                lo,hi = world[a].bounds
                ll,hh = world[b].bounds+[0,0,dz]
                if (np.minimum(hi,hh)-np.maximum(lo,ll)<1e-6).any(): continue
                overlap = solids[a] ^ solids[b].translate([0,0,dz])
                assert overlap.status()==md.Error.NoError and abs(overlap.volume())<1e-5,(a,b,lift)
                count += 1
        print(depth, 'lift',lift,'solid candidates',count,'excluded open boards',len(skipped))


for rec in INDEX['models'].values():
    case = rec['case']
    root = Path('master',case)
    fresh = Path('generated',case)
    for name in ('profiles.json','sheets.csv','checks.json','clearance.json'):
        assert (root/name).read_bytes()==(fresh/name).read_bytes(),name
    plates = json.loads((root/'profiles.json').read_text())
    model = json.loads(gzip.decompress((VIEW/(case+'.bin')).read_bytes()))
    assert plates==[p['profile'] for p in model['parts'] if 'profile' in p]
    print(case, 'min outside ligament', check_profiles(plates,case=='10box-v2'),flush=True)
    negatives(plates,case=='10box-v2')
    compare_scene(model,case)
    actual = step(root,fresh,plates)
    assert actual==json.loads((root/'checks.json').read_text())['data']
    print(case,actual,flush=True)
