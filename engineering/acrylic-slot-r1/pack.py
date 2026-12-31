from pathlib import Path
import csv, numpy as np, io, json, hashlib, sys, itertools, math, gzip, functools, trimesh as tr, cadquery as cq
from shapely.geometry import Polygon
import manifold3d as md
sys.path.insert(0,str(Path(__file__).parent/'cad'))
import design
from plates import layout
DIST=Path('data')
DIST.mkdir(parents=True,exist_ok=True)
TYPES={'rails':'rail','railPCB':'pcb','railPads':'pcb','railHardware':'bolt','spacers':'spacer','railSpacers':'spacer','brackets':'angle','polymer':'washer','washers':'pad','hardware':'bolt','feet':'feet'}
NAMES={'rail':'レール','pcb':'取付基板','bolt':'M5ねじ','spacer':'8 mmスペーサー','angle':'L金具','washer':'外座金','pad':'シム・内座金','nut':'六角ナット','feet':'スタンド','lipBolt':'内ヘリ用 M5ねじ','foot':'脚座'}
def triang(s):
    vertices,faces=s.tessellate(.01,.19)
    return tr.Trimesh(np.array([v.toTuple() for v in vertices]),np.array(faces),process=True)
def T(x=0,y=0,z=0):
    return tr.transformations.translation_matrix([x,y,z])
def matrix(pts):return np.vstack([pts,[0,0,0,1]])
def ring(r,inner,t):return cq.Workplane('XY').circle(r).circle(inner).extrude(t).val()
def getman(m):
    q=md.Manifold(md.Mesh64(vert_properties=np.array(m.vertices,dtype=np.float64),tri_verts=np.array(m.faces,dtype=np.uint64)))
    return q
def run(ten):
    m='tenbox-v2' if ten else 'printed-5mm'
    title='10box-v2' if ten else '7u40hp-v2'; root=Path('generated')/title
    y,seat,X=(150,80,168.7) if ten else (170.5,67.5,118.2)
    geo={}; items=[]; world={}; pmap={}
    def register(name,kind,depth,key,M,move,info={}):
        g=geo[key]
        assert name not in world
        world[name]=g.copy().apply_transform(M)
        items.append(dict(id=name,type=kind,depth=depth,ref=key,title=NAMES.get(kind,''),matrix=M[:3].round(9).ravel().tolist(),move=[float(a) for a in move],**info))
    for p in layout(ten):
        key=p['id']; pmap[key]=p
        geo[key]=triang(design.make(p))
        register(key,'lip' if 'lip' in key else 'sheet',p['depth'],key,np.eye(4),p['move'],{'profile':p})
    with open(m+'/BOM.csv') as source:
        rows=list(csv.DictReader(source))
    floor_bolts={row['part']:matrix(json.loads(row['transform_mm'])) for row in rows
                 if row['part'].startswith('floor-bolt-bracket-')}
    for row in rows:
        group=row['group']; path=Path(m)/row['step']
        if group not in TYPES:continue
        key=path.stem; n=row['part']; d=int(row['lid_mm'])
        kind=TYPES[group]
        if 'nut' in key:kind='nut'
        if key not in geo:
            stl=path.with_suffix('.stl')
            assert hashlib.sha256(stl.read_bytes()).hexdigest()==row['stl_sha256']
            if group in ['rails','railPCB','railPads','feet']:
                g=tr.load(stl)
                if not g.is_volume:g=triang(cq.importers.importStep(str(path)).val())
            else:
                assert hashlib.sha256(path.read_bytes()).hexdigest()==row['step_sha256']
                g=triang(cq.importers.importStep(str(path)).val())
            geo[key]=g
        M=matrix(json.loads(row['transform_mm']))
        g=geo[key].copy().apply_transform(M)
        x,b,z=g.bounds.mean(0)
        # Shift lid end wall and both legs of each of its angle fittings for the 0.6 mm guide clearance.
        if d and abs(x)<X-33: M=T(y=-.6*np.sign(b))@M
        if kind=='washer':
            axis=int(g.extents.argmin())
            offset=round(M[axis,3],3)
            assert abs(M[axis,3]-offset)<.00005
            M[axis,3]=offset
        # Delete the old FDM half-depth floor seat. A loose half-millimetre shim preserves the bolt axes.
        if ten and n.startswith('pad-floor-bracket'):
            # A tessellated circle's bounds can be asymmetric. Use the bolt datum
            # for X/Y and the original pad's seating plane for Z.
            bolt=floor_bolts[n.replace('pad-floor-', 'floor-bolt-')]
            key='flat-t05';geo.setdefault(key,triang(ring(7.5,2.5,.5)))
            M=T(bolt[0,3],bolt[1,3],M[2,3])
        if group=='feet':move=[np.sign(x)*16,0,-84]
        elif group in ['rails','railPCB','railPads']: move=[0,0,32]
        elif group.startswith('rail') or group=='spacers' or 'rail-' in n:move=[np.sign(x)*80,0,32]
        elif 'roof-' in n or 'floor-' in n:
            if 'inner' in n or 'underpad' in n or 'nut' in n:amt=25
            else:amt=68 if d else -62
            move=[0,0,(amt if d or amt<0 else -amt)]
        elif group=='brackets':move=[0,0,12 if d else -9]
        elif d and abs(x)<X-33:move=[0,np.sign(b)*(38 if kind=='pad' else 76),0]
        else:move=[np.sign(x)*(38 if kind=='pad' else 85),0,0]
        register(n,kind,d,key,M,move)
    if not ten:
        geo['seat']=tr.creation.box([26,26,4.5])
        for a,b in itertools.product((-1,1),repeat=2):register(f'seat-{a}-{b}','foot',0,'seat',T(a*98.2,b*150.5,-2.25),[0,0,-69],{'label':'26 mm 角 脚座'})
    geo['guideBolt']=triang(cq.Solid.makeCylinder(2.5,16,(0,0,-15)).fuse(cq.Solid.makeCylinder(4.5,1.4,(0,0,1))))
    geo['guideWasher']=triang(ring(6,2.75,1))
    geo['guideNut']=triang(cq.Workplane('XY').polygon(6,16/math.sqrt(3)).circle(2.5).extrude(4.6).val().translate((0,0,-14.6)))
    for d,a,b in itertools.product((30,50),[-1,1],[-1,1]):
        M=T(a*X*.395,b*(y-.6),seat+16)@tr.transformations.rotation_matrix(-b*math.pi/2,[1,0,0])
        for key,kind,dist in [('guideBolt','lipBolt',75),('guideWasher','washer',67),('guideNut','nut',11)]:
            register(f'{d}-{key}-{a}-{b}',kind,d,key,M,[0,b*dist,0])
    print(title,'items',len(items),'meshes',len(geo),'triangles',sum(len(g.faces) for g in geo.values()),flush=True)
    for key,g in geo.items():
        if not g.is_volume:print('mesh warning',key,g.is_watertight,g.is_winding_consistent)
    geos={k:[v.vertices.round(6).flatten().tolist(),v.faces.flatten().tolist()] for k,v in geo.items()}
    data=json.dumps(dict(geometries=geos,parts=items),separators=(',',':'),ensure_ascii=False)
    (DIST/(title+'.bin')).write_bytes(gzip.compress(data.encode(),compresslevel=7,mtime=0))
    # Separate static GLBs with reusable components, metres and Y up.
    colors={'sheet':'5bcad77a','lip':'36a8b8b8','rail':'303e50ff','pcb':'334052ff','nut':'697987ff','angle':'99a8b6ff','washer':'253346ff','feet':'344558ff','foot':'344558ff'}
    for d in (30,50):
        scene=tr.Scene(base_frame='World')
        M=tr.transformations.rotation_matrix(-math.pi/2,[1,0,0])
        for item in items:
            if item['depth'] not in [0,d]:continue
            key=item['ref']; name=item['id']; kind=item['type']
            if key not in scene.geometry:
                g=geo[key].copy()
                g.apply_scale(.001)
                g.visual=tr.visual.TextureVisuals(material=tr.visual.material.PBRMaterial(name=kind,baseColorFactor=list(bytes.fromhex(colors.get(kind,'9caab6ff'))),alphaMode='BLEND' if kind in ['sheet','lip'] else 'OPAQUE',roughnessFactor=.34,metallicFactor=.19,doubleSided=True))
                scene.geometry[key]=g
            P=M@matrix(np.array(item['matrix']).reshape(3,4));P[:3,3]*=.001
            scene.graph.update(frame_to=name,matrix=P,geometry=key)
        f=DIST/(title+'-'+str(d)+'.glb');f.write_bytes(tr.exchange.gltf.export_glb(scene,include_normals=False))
        s=tr.load(f,force='scene',process=False)
        assert len(s.graph.nodes_geometry)==sum(it['depth'] in [0,d] for it in items)
        print(f,len(s.graph.nodes_geometry),s.extents,flush=True)
    if 'fast' in sys.argv:return
    # Check the plates against all other parts. Reference to reference contacts are outside the scope.
    cache={}; issues=[];errors=[];count=0
    def man(ref):
        if ref not in cache:cache[ref]=getman(world[ref])
        return cache[ref]
    for p in pmap.values():
        name=p['id']; v=world[name]
        for i in items:
            if i['id'] in pmap or i['depth'] and p['depth'] and i['depth']!=p['depth']: continue
            w=world[i['id']]
            if (np.minimum(w.bounds[1],v.bounds[1])-np.maximum(w.bounds[0],v.bounds[0])<1e-6).any(): continue
            count+=1; s=man(name)^man(i['id'])
            if s.status()!=md.Error.NoError:errors.append((name,i['id'],str(s.status())))
            if s.volume()>1e-5:issues.append((name,i['id'],round(s.volume(),6)))
    print('panel vs fittings candidate pairs',count,'errors',len(errors),errors[:8],'overlaps',len(issues),issues[:12],flush=True)
    (root/'clearance.json').write_text(json.dumps(dict(scope='Mesh screening for acrylic vs non-acrylic parts, 0/30/50, AABB overlap > 1e-6 mm then volume > 1e-5 mm3. Excludes hardware-to-hardware checks.',pairs=count,errors=errors,overlaps=issues),indent=2))
    # Match cylindrical axes of physical fasteners to all panel holes.
    worst=0; matched=0
    for p in pmap.values():
        ax=p['axis']
        for k,u,v,sw,sh in p['holes']:
            if k not in ('slot','m5'):continue
            hits=[]
            for i in items:
                if i['depth']!=p['depth'] or i['type'] not in ('lipBolt','bolt'):continue
                w=world[i['id']]
                if w.extents.argmax()!=ax or not w.bounds[0,ax]<p['center']<w.bounds[1,ax]:continue
                dist=np.linalg.norm(np.delete(w.bounds.mean(0),ax)-[u,v])
                if dist<.05:hits.append(float(dist))
            assert len(hits)==1,(p['id'],k,u,v,hits)
            worst=max(worst,max(hits));matched+=1
    print('all holes matched',matched,'max error',worst)
    check=json.loads((root/'clearance.json').read_text())
    check.update(matched_bores=matched,max_axis_error_mm=worst)
    (root/'clearance.json').write_text(json.dumps(check,indent=2)+'\n')
for t in [True,False]:run(t)
