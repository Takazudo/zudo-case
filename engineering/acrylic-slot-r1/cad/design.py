"""Rebuild CAD with Python 3.12, CadQuery 2.8, Shapely 2.2, NumPy and ezdxf 1.4."""
import cadquery as cq, json, math, itertools, csv, ezdxf
import numpy as np
from pathlib import Path
from plates import layout
import sys
def wire(pts):
    return cq.Wire.makePolygon([(x,y,0) for x,y in pts],close=True)
def aperture(h):
    kind,u,v,w,t=h
    if kind=='m5':return cq.Wire.makeCircle(w/2,(u,v,0),(0,0,1))
    if kind=='slot':return cq.Workplane('XY').center(u,v).slot2D(max(w,t),min(w,t),90 if t>w else 0).val()
    return wire([(u-w/2,v-t/2),(u+w/2,v-t/2),(u+w/2,v+t/2),(u-w/2,v+t/2)])
def make(p,filename=None):
    outer=wire(p['outline'])
    holes=[aperture(h) for h in p['holes']]
    if filename:
        dx,dy=np.min(p['outline'],axis=0)
        shape=cq.Compound.makeCompound([outer]+holes).translate((-dx,-dy,0))
        cq.exporters.exportDXF(cq.Workplane(obj=shape),str(filename))
        doc=ezdxf.readfile(filename)
        assert doc.units==4 and not doc.audit().has_errors
    solid=cq.Solid.extrudeLinear(outer,holes,(0,0,5))
    a=p['axis']; c=p['center']
    if a==0: solid=solid.rotate((0,0,0),(1,1,1),120).translate((c-2.5,0,0))
    if a==1: solid=solid.rotate((0,0,0),(1,0,0),90).translate((0,c+2.5,0))
    if a==2: solid=solid.translate((0,0,c-2.5))
    assert solid.isValid() and len(solid.Solids())==1 and solid.Volume()>0,p['id']
    return solid
def verify(panels,solids):
    byid={p['id']:p for p in panels}
    mates=[]
    for p in panels:
        for tab in p['tabs']:
            ref=byid[tab['to']]
            a=ref['axis'];lo,hi=np.array(tab['box'])
            ctr=np.delete((lo+hi)*.5,a)
            size=np.delete(hi-lo,a)
            hits=[h for h in ref['holes'] if h[0]=='socket' and np.allclose(h[1:3],ctr,atol=1e-6) and np.allclose(h[3:5],size+.4,atol=1e-6)]
            assert len(hits)==1 and abs(hi[a]-lo[a]-(4.7 if a==2 else 4.85))<1e-6
            h=hits[0]
            assert (ref['id'],h) not in mates
            mates.append((ref['id'],h))
            # Occupancy of each declared tongue and its entire receiving through-hole.
            tongue=cq.Solid.makeBox(*(hi-lo),tuple(lo))
            receiverLo=lo-.2;receiverHi=hi+.2
            receiverLo[a],receiverHi[a]=ref['center']-2.5,ref['center']+2.5
            opening=cq.Solid.makeBox(*(receiverHi-receiverLo),tuple(receiverLo))
            assert abs(tongue.Volume()-tongue.intersect(solids[p['id']]).Volume())<1e-5
            assert abs(opening.intersect(solids[ref['id']]).Volume())<1e-5
    assert len(mates)==sum(h[0]=='socket' for p in panels for h in p['holes'])
    results=[]
    for d in (30,50):
        active=[p for p in panels if p['depth'] in (0,d)]
        checks=[]
        for p,q in itertools.combinations(active,2):
            f,g=solids[p['id']],solids[q['id']]
            v=f.intersect(g).Volume()
            assert abs(v)<1.e-5,(p['id'],q['id'],v)
            checks.append(abs(v))
        results.append(dict(lid_mm=d,sheets=len(active),body_joints=sum(len(p['tabs']) for p in active if not p['depth']),
                 lid_joints=sum(len(p['tabs']) for p in active if p['depth']),pairs_checked=len(checks),max_common_volume_mm3=max(checks)))
    return results
def build(ten,target):
    panels=layout(ten); data={}
    target.mkdir(exist_ok=True,parents=True)
    for d in (0,30,50):
        name=f'lid-{d}' if d else 'body'
        directory=target/'dxf'/name;directory.mkdir(exist_ok=True,parents=True)
        assembly=cq.Assembly(name=name)
        for p in panels:
            if p['depth']!=d:continue
            uid=p['id']
            s=make(p,directory/(p['key']+'.dxf'))
            data[uid]=s
            assembly.add(s,name=uid,color=cq.Color(.29,.8,.86,.47))
        step=str(target/(name+'.step'))
        assembly.export(step)
        result=cq.importers.importStep(step).val()
        assert result.isValid() and len(result.Solids())==len(assembly.children)
        print(target,name,'STEP',len(result.Solids()),'solids',flush=True)
    (target/'profiles.json').write_text(json.dumps(panels,indent=1,ensure_ascii=False)+'\n')
    with (target/'sheets.csv').open('w',encoding='utf-8-sig') as dst:
        w=csv.writer(dst);w.writerow(['panel','名称','幅 mm','高さ・奥行 mm','厚さ mm','突起','矩形受け穴','ねじ穴','通気孔'])
        for p in panels:
            h=[r[0] for r in p['holes']]
            w.writerow([p['id'],p['title'],*np.ptp(p['outline'],axis=0).round(4),5,len(p['tabs']),h.count('socket'),h.count('slot')+h.count('m5'),h.count('vent')])
    results=verify(panels,data)
    print(results,flush=True)
    (target/'checks.json').write_text(json.dumps(dict(production_approved=False,physical_validation=False,scope='acrylic sheets only',data=results),indent=2)+'\n')
if __name__=='__main__':
    root=Path(sys.argv[1] if len(sys.argv)>1 else 'rebuild')
    for ten,title in [(True,'10box-v2'),(False,'7u40hp-v2')]:
        build(ten,root/title)
