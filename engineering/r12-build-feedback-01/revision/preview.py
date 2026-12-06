"""Mesh the exact CAD for a self-contained, dependency-free review viewer.

Close-up meshes are actual BRep sections, not illustrative proxy geometry.
The original rail-frame meshes are preserved verbatim in the assembled scene.
Only their close-up copies are clipped against the indicated view box.
"""
from __future__ import annotations
import hashlib, json, math
from pathlib import Path
import cadquery as cq
from .core import ROOT, REF, P, box, bounds


def intersects(a, b):
    return all(min(a[k + 3], b[k + 3]) > max(a[k], b[k]) + 1e-7 for k in range(3))


def clip_mesh(mesh, bb):
    """Sutherland-Hodgman clipping of source triangles to six section planes."""
    points, faces = [], []
    raw, indices = mesh['p'], mesh['i']
    lookup = {}
    def vertex(p):
        p = tuple(round(float(c), 5) for c in p)
        if p not in lookup:
            lookup[p] = len(points) // 3
            points.extend(p)
        return lookup[p]
    for i in range(0, len(indices), 3):
        poly = [raw[3*j:3*j+3] for j in indices[i:i+3]]
        for axis in range(3):
            for is_min in (True, False):
                if not poly: break
                value = bb[axis if is_min else axis + 3]
                def inside(p): return p[axis] >= value - 1e-9 if is_min else p[axis] <= value + 1e-9
                result = []
                a = poly[-1]
                for b in poly:
                    ai, bi = inside(a), inside(b)
                    if ai != bi:
                        t = (value - a[axis]) / (b[axis] - a[axis])
                        result.append([a[k] + t * (b[k] - a[k]) for k in range(3)])
                    if bi: result.append(b)
                    a = b
                poly = result
        if len(poly) < 3: continue
        for j in range(1, len(poly) - 1):
            tri = [vertex(v) for v in (poly[0], poly[j], poly[j+1])]
            if len(set(tri)) == 3: faces.extend(tri)
    return dict(p=points, i=faces)


def mesh_bounds(mesh):
    p=mesh['p']
    return [min(p[k::3]) for k in range(3)] + [max(p[k::3]) for k in range(3)]


def make_preview(parts, body_meta, lid_meta, out):
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    reference = json.loads((REF / 'source-frame.json').read_text())
    meshes = dict(reference['meshes'])
    full, solids = [], {}
    def add_mesh(mesh):
        key = hashlib.sha256(json.dumps(mesh, separators=(',', ':')).encode()).hexdigest()[:16]
        meshes.setdefault(key, mesh)
        return key
    def cad_item(p, shape=None, suffix=''):
        shape = p['shape'] if shape is None else shape
        # Keep display meshing independent of finer STL-export triangulations.
        display_shape=shape.copy(mesh=False)
        vs, ts = display_shape.tessellate(.09, .26)
        mesh = dict(p=[round(float(v), 5) for pt in vs for v in pt.toTuple()], i=[i for t in ts for i in t])
        q = {k: v for k, v in p.items() if k != 'shape'}
        q.update(id=p['id']+suffix, mesh=add_mesh(mesh), box=[round(v, 5) for v in bounds(shape)],
                 volume_mm3=round(shape.Volume(), 5), solids=len(shape.Solids()))
        if suffix:
            q['source_part_id'] = p['id']
            q['note'] = '切り出し表示（端面は表示用）。' + q.get('note', '')
        return q
    for p in parts:
        q=cad_item(p);full.append(q);solids[p['id']]=p
    source = reference['items']
    assembly = full + source
    def crop(key, bb, include=None, sources=False):
        cutter = box(bb[0], bb[3], bb[1], bb[4], bb[2], bb[5])
        items=[]
        for q in full:
            if include and not include(q): continue
            if not intersects(q['box'], bb): continue
            p=solids[q['id']]
            cut=p['shape'].intersect(cutter)
            if cut.Volume()>1e-6:items.append(cad_item(p,cut,'@'+key))
        if sources:
            for q in source:
                if not intersects(q['box'],bb):continue
                m=clip_mesh(meshes[q['mesh']],bb)
                if not m['i']:continue
                items.append(dict(q,id=q['id']+'@'+key,source_part_id=q['id'],mesh=add_mesh(m),box=mesh_bounds(m),
                                  note=q.get('note','')+' / clipped source mesh for this view'))
        return items
    no_lid = lambda q: not q['cat'].startswith('lid')
    from .core import FACES
    def normal(q): return list(FACES[q['face']][3]) if q.get('face') in FACES else [0, 0, 0]
    def moved(q, vector): return dict(q, explode=[round(v, 4) for v in vector])
    def still(q): return moved(q, [0, 0, 0])
    def corner_sign(q):
        c = [(q['box'][k] + q['box'][k + 3]) / 2 for k in range(2)]
        return [1 if c[0] > 0 else -1, 1 if c[1] > 0 else -1]
    def is_fastener(q, kinds): return q.get('fastener_site') and q.get('kind') in kinds
    def outside(q): return q['id'].split('-')[0] in ('head', 'shaft') or q['id'].startswith('washer-out')
    # The build views move only the parts added in that step, each along its
    # real straight installation direction.  Distances are illustrative.
    def step1(q):
        if q['cat'] == 'panels': return still(q)
        if q['cat'] == 'corner': return moved(q, [0, 1.4 * q['sy'], 0])
        if q['cat'] == 'liner' and q.get('liner_kind') == 'corner': return moved(q, [-.45 * q['sx'], -.45 * q['sy'], 0])
        if q['id'].startswith('bracket-corner-'):
            sx, sy = corner_sign(q); return moved(q, [-.9 * sx, -.9 * sy, 0])
        if is_fastener(q, ('corner',)):
            sx, sy = corner_sign(q); n = normal(q)
            if outside(q): return moved(q, [sx + 1.1 * n[0], sy + 1.1 * n[1], 0])
            return moved(q, [-.9 * sx - .9 * n[0], -.9 * sy - .9 * n[1], 0])
        return None
    def step2(q):
        done = step1(q)
        if done: return still(done)
        if q['cat'] == 'span' and q.get('kind') == 'bottom': return moved(q, normal(q))
        if q['cat'] == 'liner': n = normal(q); return moved(q, [-.5 * n[0], -.5 * n[1], .5])
        if q['cat'] == 'brackets': n = normal(q); return moved(q, [-1.0 * n[0], -1.0 * n[1], 1.0])
        if is_fastener(q, ('lower',)):
            n = normal(q)
            return moved(q, [2.1 * v for v in n] if outside(q) else [-1.0 * n[0], -1.0 * n[1], 1.0])
        if is_fastener(q, ('floor-front', 'floor-side')):
            return moved(q, [0, 0, -2.1] if outside(q) else [0, 0, 1.6])
        return None
    def step3(q):
        done = step2(q)
        if done: return still(done)
        if q['cat'] == 'span' and q.get('kind') == 'top': return moved(q, [0, 0, 1.2])
        if is_fastener(q, ('upper',)):
            n = normal(q)
            return moved(q, [1.6 * v for v in n] if outside(q) else [-1.2 * v for v in n])
        if q.get('role') == 'foot': return moved(q, [0, 0, -1])
        return None
    def staged(step): return [r for r in (step(q) for q in full) if r]
    printed = [q for q in full if q['cat'] in ('corner', 'span')]
    scenes={
        'assembly':assembly,
        'build1':staged(step1),
        'build2':staged(step2),
        'build3':staged(step3),
        'groove':crop('groove',[78,-172,-4,119,-100,36],lambda q:q['cat'] in ('panels','corner','span')),
        'groovesection':crop('groovesection',[92,-136,-6,120,-126,97],None,True),
        'nylon':printed,
        'longspan':[q for q in printed if q['cat']=='span' and q.get('face') in ('left','right')]+[still(q) for q in full if q['id'] in ('panel-left','panel-right')],
        'section':crop('section',[92,-12,-6,120,0,97],None,True),
        'top':crop('top',[39,-172,60,80,-143,96],no_lid,True),
        'lap':crop('lap',[39,-174,-4,80,-130,35],no_lid),
        'corner':crop('corner',[75,-171,-4,119,-125,94],lambda q:no_lid(q) and q['role']!='foot'),
        'liners':[q for q in full if q['cat'] in ('liner','brackets','panels')],
        'lidguides':[q for q in full if q['cat']=='lidFrame'],
        'lidfit':crop('lidfit',[104,70,74,117,115,97],sources=True),
        'lid':[q for q in full if q['cat'].startswith('lid')],
        'panels':[q for q in full if q['cat']=='panels'],
        'rail':crop('rail',[91,-82,57,123,-52,91],no_lid,True),
    }
    for view in ('top','lap','corner'):
        for q in scenes[view]:
            n = normal(q)
            if q['cat']=='panels':q['explode']=[0,0,0]
            elif q['cat']=='span':q['explode']=[0,0,3] if q.get('kind')=='top' else [2.2*v for v in n]
            elif q['cat']=='corner':q['explode']=[0,-1.6,0]
            elif q['cat']=='brackets':q['explode']=[0,1.2,1.2] if view!='corner' else [-1.2,1.2,0]
            elif q['cat']=='liner':q['explode']=[0,.6,.6] if view!='corner' else [-.6,.6,0]
            elif q['cat']=='sourceFrame':q['explode']=[0,0,0]
    for q in scenes['section']:
        if q['cat'].startswith('lid'):q['explode']=[0,0,2]
        elif q['cat']=='span':q['explode']=[0,0,1] if q.get('kind')=='top' else [1,0,0]
        else:q['explode']=[0,0,0]
    for q in scenes['groove']:
        n = normal(q)
        q['explode']=[0,-2.2,0] if q['cat']=='corner' else [2.2*v for v in n] if q['cat']=='span' else [0,0,0]
    for q in scenes['groovesection']:
        q['explode']=[0,0,2] if q['cat'].startswith('lid') else [0,0,0]
    for q in scenes['lidfit']:
        q['explode']=[0,0,2] if q['cat'].startswith('lid') else [0,0,0]
    for i,q in enumerate(scenes['liners']):
        if q['cat']!='liner':scenes['liners'][i]=still(q)
    parameters=dict(P)
    parameters['viewer_rows']=[
        ['本体外形','229.4 × 334 × 91 mm'],['板厚','1.5 mm'],
        ['本体 / 蓋の3DP部品','12 / 8'],['外皮の厚さ',f"{P['guard']['skin']:g} mm（R11-04は1.0 mm）"],
        ['継ぎ目の重ね',f"{P['guard']['lap_leaf']:g} + {P['guard']['lap_leaf']:g} mm（外面と面一）"],
        ['上端の穴','板も樹脂も丸穴 Ø5.5 × 8箇所'],
        ['本体のネジ','M5×12 × 40（金具の32箇所は薄ナット）'],
        ['板の隙間1 mm','樹脂のリブ・突条 0.8 mm で決める'],['角の溝','側板の端を内側の壁 0.8 mm で挟む'],
        ['L字ライナー','t1 × 16個（自宅印刷・敷くだけ）'],['丸ワッシャー','Ø15 / Ø5 / t1 mm × 64（自宅印刷）'],
        ['アルミ板','壁4枚の上端だけ変更 / 底板・蓋板は同一'],
    ]
    data=dict(revision=P['revision'],parameters=parameters,meshes=meshes,scenes=scenes,
              body_metadata=body_meta,lid_metadata=lid_meta,
              coordinates='millimetres; X width, Y depth, Z up; floor underside Z=0',
              source=reference['provenance'])
    raw=json.dumps(data,ensure_ascii=False,separators=(',',':'))
    html=(ROOT/'revision/viewer.html').read_text()
    assert html.count('__MODEL__')==1
    page=html.replace('__MODEL__',raw.replace('</','<\\/')).encode('utf-8')
    (out/'preview.html').write_bytes(page)
    report=dict(scene_parts={k:len(v) for k,v in scenes.items()},mesh_count=len(meshes),
                triangles=sum(len(m['i'])//3 for m in meshes.values()),scene_json_bytes=len(raw.encode()),
                source_frame_meshes_unchanged=all(meshes[k]==m for k,m in reference['meshes'].items()),
                preview_html=dict(bytes=len(page),sha256=hashlib.sha256(page).hexdigest()),
                prototype='CAD-derived mesh viewer; cropped scenes are inspection sections, not additional physical parts')
    (out/'preview-manifest.json').write_text(json.dumps(report,indent=2)+'\n')
    return report
