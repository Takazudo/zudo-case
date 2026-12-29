import assert from 'node:assert/strict';
import init from 'manifold-3d';
import {rect, delta} from '../../../public/previews/acrylic-case/solids.js';
const kernel = await init();
kernel.setup();
export const {Manifold:M,CrossSection:C,Mesh}=kernel;
export const round=n=>+n.toFixed(6);
export function bounds(points) {
  return [Math.min,Math.max].map(fn=>points[0].map((_,i)=>points.reduce((v,p)=>fn(v,p[i]),points[0][i])));
}
export const middle=([a,b])=>a.map((v,i)=>(v+b[i])/2);
export const size=([a,b])=>a.map((v,i)=>b[i]-v);
export const box=(x,X,y,Y,z,Z)=>M.cube([X-x,Y-y,Z-z]).translate(x,y,z);
export function meshPoints(geo) {
  const a=geo.attributes.position.array, ix=geo.index?.array;
  return Array.from({length:ix?.length??a.length/3},(_,i)=>{
    const j=3*(ix?ix[i]:i);
    return [a[j],a[j+1],a[j+2]];
  });
}
export function fromPoints(points) {
  const vertices=[], table=new Map();
  const triVerts=points.map(p=>{
    const k=p.join();
    if(!table.has(k)){table.set(k,vertices.length/3);vertices.push(...p)}
    return table.get(k);
  });
  return new M(new Mesh({numProp:3,vertProperties:Float32Array.from(vertices),triVerts:Uint32Array.from(triVerts)}));
}
export function triangles(m) {
  const {triVerts,vertProperties:v}=m.getMesh();
  return Array.from(triVerts,i=>[v[3*i],v[3*i+1],v[3*i+2]]);
}
export function dims(p){
  const a=p.move[0]?0:1,s=Math.sign(p.move[a]);
  return {axis:a,s,face:(a?['front','rear']:['left','right'])[+(s>0)]};
}
const points=path=>path.getPoints().map(p=>p.toArray());
export function tabInfo(k){
  return k.parts.flatMap((p,index)=>{
    if(!p.name.includes('ねじ受け'))return [];
    const shape=p.geo.parameters.shapes;
    const outer=points(shape),hole=points(shape.holes[0]);
    return [{...dims(p),index,layer:p.layer,outer,hole,center:middle(bounds(hole)),slotMm:size(bounds(hole)).map(round)}];
  });
}
// Local axes: along wall, elevation, inward from the bed. Mirror U for a right-handed print.
const D=1.44;
export function assembly(m,{axis,s,r}){
  const mat=axis?[1,0,0,0, 0,0,1,0, 0,-s,0,0, 0,s*(r+D),0,1]:
    [0,1,0,0, 0,0,1,0, -s,0,0,0, s*(r+D),0,0,1];
  return m.transform(mat);
}
export function local(m,{axis,s,r}){
  return m.transform(axis?[1,0,0,0, 0,0,-s,0, 0,1,0,0, 0,0,r+D,1]:
    [0,0,-s,0, 1,0,0,0, 0,1,0,0, 0,0,r+D,1]);
}
export const across=(m,axis)=>axis===2?m:local(m,{axis,s:1,r:0});
export function placement(m){
  // A convex hull has the same extrema as every nozzle-facing feature at every rotation.
  const hull=m.project().hull().toPolygons().flat();
  let best={clearanceMm:-Infinity};
  for(let i=0;i<1800;i++){
    const a=i*Math.PI/1800,c=Math.cos(a),s=Math.sin(a);
    const b=bounds(hull.map(([x,y])=>[c*x-s*y,s*x+c*y]));
    const [X,Y]=size(b),margin=[(300-X)/2-3,(320-Y)/2-3];
    const clearanceMm=Math.min(...margin);
    if(clearanceMm>best.clearanceMm)best={angleDeg:i/10,marginMm:margin.map(round),clearanceMm,xyMm:[X,Y].map(round)};
  }
  best.clearanceMm=round(best.clearanceMm);
  return best;
}
function whole(k,f){
  const {c,roof}=k,{axis,layer,tabs}=f,side=axis===0,lid=layer==='lid';
  const end=side?c.y:c.x;
  const stepped=side&&c.ten&&!lid;
  const base=lid?c.z: -3.5+(!side&&c.ten&&f.s<0?36:0);
  const high=lid?roof+5:c.z;
  const a=side?end-3.4:end+D;
  const skin=[],features=[];
  const spans=stepped?[[-a,0,base+36],[0,a,base]]:[[-a,a,base]];
  const caps=[];
  for(const [lo,hi,z] of spans){
    skin.push(rect(lo,z-(lid?0:1.2),hi,z+(lid?3.4:8.4)),rect(lo,high-(lid?7.4:3.4),hi,high+(lid?1.2:0)));
    for(const [b,t] of [lid?[z,z+1]:[z-1.2,z],lid?[high,high+1.2]:[high-1,high]]){
      // At the corner, front/rear own the lower rebate and the side owns the upper.
      const half=(b+t)/2;
      caps.push([b,t]);
      if(side){
        for(const [off,y,Y] of [[6.2,b,half-.02],[4,half+.02,t],[6.2,half-.02,half+.02]]){
          features.push(box(lo===-a?-end+off:lo,hi===a?end-off:hi,y,Y,D,D+5));
        }
      }else{
        features.push(box(-end+5,end-5,b,t,D,D+5));
        for(const dir of [-1,1]){
          const x=dir<0?-end:end-5;
          features.push(box(x,x+5,b,t,D,D+3.8),box(x,x+5,b,half-.02,D+3.8,D+6));
        }
      }
    }
  }
  for(const dir of [-1,1]){
    const z=base+(stepped&&dir<0?36:0);
    const width=side?2.4:7.2+D;
    const x=dir<0?-a:a-width;
    skin.push(rect(x,z,x+width,high));
    if(side){
      // Back the 0.40 mm corner seam from the side. This tongue reaches 0.8 mm
      // underneath the 3 mm return. Leave 0.24 mm between tongue and return.
      const start=dir<0?-a-1.2:a;
      features.push(box(start,start+1.2,z,high,.96,D));
    }else{
      const u=dir<0?-a:end+.3;
      const tip=dir<0?-a:end+.72;
      features.push(box(u,u+D-.3,z,high,D,D+2),
        box(tip,tip+.72,z,high,D+2,D+3));
    }
  }
  if(stepped){
    skin.push(rect(0,base,2.4,base+44.4));
    // The underside of the forward floor already has a 1.2 mm flange.
    // Meet it below, leaving 0.30 mm to the vertical 5 mm sheet edge.
    skin.push(rect(-1.5,base+5,0,base+36));
    features.push(box(-1.5,-.3,base+5,base+34.8,D,D+5));
  }
  // Use the exact source tab paths and through cuts, including the central shared axes.
  const face=new C([...skin,...tabs.map(t=>t.outer)]).subtract(C.union(tabs.map(t=>C.nonZero([t.hole]))));
  features.push(face.extrude(D));
  if(lid&&!side){
    for(const dir of [-1,1]){
      const u=dir*c.x*.52;
      features.push(box(u-23,u+23,c.z,c.z+1,D+5,D+5.65),
        box(u-23,u+23,c.z-5.5,c.z+3,D+5.65,D+8.85));
    }
  }
  f.caps=caps;
  return M.union(features).simplify(.000001);
}
export function frames(k,allTabs){
  const result=[];
  for(const p of k.sheets.filter(p=>p.tag==='sheet')){
    const {axis,s,face}=dims(p),layer=p.layer;
    const tabs=allTabs.filter(t=>t.face===face&&t.layer===layer);
    const f={axis,s,face,layer,r:axis?k.c.y:k.c.x,tabs,move:delta(axis,s*72)};
    const m=whole(k,f),full=placement(m),split=full.clearanceMm<0;
    const cut=tabs.some(t=>Math.abs(t.center[0])<16)?30:0;
    for(const dir of split?[-1,1]:[0]){
      let unit=m;
      if(split){
        // End-to-end sliding lap. Exterior butt is 0.4 mm. Inner shoulders overlap by 3.6 mm.
        const trim=(x,y,Y,d,e)=>box(dir<0?-500:x,dir<0?x:500,y,Y,d,e);
        // Keep the full depth outside the central 4.4 mm machining zone, including
        // the guides and corner returns. A second lap backs both vertical bands.
        const masks=[
          trim(cut+dir*2.2,-50,250,-1,20),
          // Fill the left root to full thickness, avoiding a blind slit.
          trim(cut+dir*.2,-50,250,-1,dir<0?D:.72),
          trim(cut+2+dir*.2,-50,250,.96,D),
        ];
        const unique=new Set();
        for(const [b,t] of f.caps){
          if(unique.has(b))continue;
          unique.add(b);
          const mid=(b+t)/2;
          masks.push(trim(cut+2+dir*.2,b,mid-.02,D,20),trim(cut-2+dir*.2,mid+.02,t,D,20),
            trim(cut+dir*2.2,mid-.02,mid+.02,D,20));
        }
        unit=m.intersect(M.union(masks)).simplify(.000001);
      }
      const own=tabs.filter(t=>!dir||dir*(t.center[0]-cut)>0);
      assert(own.length&&(!dir||own.every(t=>Math.abs(t.center[0]-cut)>12.2)));
      assert.equal(unit.decompose().length,1,layer+face);
      const id=[layer,face,dir+1].join('-');
      result.push({...f,id,tabs:own,unit,world:assembly(unit,f),full,split:split?cut:null,dir});
    }
  }
  return result;
}
export const skinMm=D;
