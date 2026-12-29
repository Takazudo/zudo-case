// Independent readback in assembly mm. No dependency on the guard construction or masks.
import assert from 'node:assert/strict';
import {C, bounds, round} from './geometry.mjs';
import {readStl, transform} from './formats.mjs';

const eps = 0.00005;
const uv = axis => [[1,2],[0,2],[0,1]][axis];

export function readAssembly(bytes, parts, read){
  const length = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20,20+length));
  const array = i => {
    const a=doc.accessors[i], b=doc.bufferViews[a.bufferView];
    assert(!b.byteStride);
    const T = {5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];
    return new T(bytes.buffer,bytes.byteOffset+28+length+b.byteOffset+(a.byteOffset||0),
      a.count*(a.type==='VEC3'?3:1));
  };
  const glb=[], stl=[];
  for(const n of doc.nodes){
    const {kind,id,layer}=n.extras;
    // This exporter bakes its transforms. Fail if a future version changes that convention.
    assert(!n.matrix&&!n.translation&&!n.rotation&&!n.scale&&!n.children);
    const points=[];
    for(const p of doc.meshes[n.mesh].primitives){
      const a=array(p.attributes.POSITION);
      for(const i of array(p.indices))points.push([a[3*i]*1000,-a[3*i+2]*1000,a[3*i+1]*1000]);
    }
    const item={id,kind,layer,points,box:bounds(points)};
    glb.push(item);
    if(kind!=='guard')stl.push(item);
  }
  for(const p of parts){
    const points=readStl(read(p.stl)).points.map(q=>transform(p.assemblyTransform,q));
    stl.push({id:p.id,layer:p.layer,kind:'guard',points,box:bounds(points)});
  }
  return {glb,stl};
}

// Intersect triangles at fixed coordinates in the two axes orthogonal to the ray.
// Positive sign means the observer starts on the positive side.
export function firstHit(items,axis,sign,u,v){
  const [i,j]=uv(axis);
  let best;
  for(const {points,box:[lo,hi],kind,id} of items){
    if(u<lo[i]||u>hi[i]||v<lo[j]||v>hi[j])continue;
    for(let k=0;k<points.length;k+=3){
      const a=points[k],b=points[k+1],c=points[k+2];
      const x=b[i]-a[i],y=b[j]-a[j],X=c[i]-a[i],Y=c[j]-a[j],det=x*Y-X*y;
      if(Math.abs(det)<1e-11)continue;
      const r=((u-a[i])*Y-(v-a[j])*X)/det,s=(x*(v-a[j])-y*(u-a[i]))/det;
      if(r< -1e-9||s< -1e-9||r+s>1+1e-9)continue;
      const w=a[axis]+r*(b[axis]-a[axis])+s*(c[axis]-a[axis]);
      if(!best||sign*(w-best.w)>0)best={w,kind,id};
    }
  }
  return best;
}

export function dimensions(items,{x,y,z},roof){
  const guides=[],returns=[];
  for(const s of [-1,1]){
    const face=s<0?'front':'rear';
    const end=items.filter(p=>p.id.startsWith('lid-'+face));
    for(const dir of [-1,1]){
      const u=dir*x*.52;
      const seat=firstHit(end,2,-1,u,s*(y-2.5)).w;
      const tip=firstHit(end,2,-1,u,s*(y-7.1))?.w;
      const outside=firstHit(end,1,s,u,z-2.7)?.w;
      guides.push({face,uMm:round(u),seatZMm:round(seat),tipZMm:tip==null?null:round(tip),
        engagementMm:tip==null?0:round(seat-tip),clearanceMm:outside==null?null:round(y-5-s*outside)});
      for(const layer of ['body','lid']){
        const parts=items.filter(p=>p.id.startsWith(layer+'-'+face));
        const mid=layer==='body'?z-13:(z+roof)/2;
        const hit=firstHit(parts,1,-s,dir*(x+1),mid);
        returns.push({face,layer,dir,depthMm:hit?round(y-s*hit.w):0});
      }
    }
  }
  return {guides,returns};
}

// Clip each triangle to the exterior half-space before projecting. This keeps a
// far-side guard from hiding a gap and avoids relying on sampled rays alone.
// Snap readback noise (float32, including the inverse print rotation) to 0.1 µm.
function mask(items,axis,sign,plane){
  const [i,j]=uv(axis), loops=[];
  const snap=v=>Math.round(v*10000)/10000;
  for(const {points,kind,box} of items){
    if(kind!=='guard'||sign*(box[+(sign>0)][axis]-plane)<.01)continue;
    for(let k=0;k<points.length;k+=3){
      const poly=[];
      for(let n=0;n<3;n++){
        const a=points[k+n],b=points[k+(n+1)%3];
        const ha=sign*(a[axis]-plane)-.01,hb=sign*(b[axis]-plane)-.01;
        if(ha>=0)poly.push([snap(a[i]),snap(a[j])]);
        if((ha>=0)!==(hb>=0)){
          const q=ha/(ha-hb);
          poly.push([snap(a[i]+q*(b[i]-a[i])),snap(a[j]+q*(b[j]-a[j]))]);
        }
      }
      if(poly.length<3)continue;
      const area=poly.reduce((s,[x,y],n)=>{
        const [u,v]=poly[(n+1)%poly.length];
        return s+x*v-y*u;
      },0);
      if(Math.abs(area)>1e-9)loops.push(area>0?poly:poly.reverse());
    }
  }
  return new C(loops);
}

export function exterior(items,c,roof){
  const {x,y,z,ten}=c;
  const samples=[],surfaces=[];
  const ray=(axis,s,u,v)=>{
    const hit=firstHit(items,axis,s,u,v);
    assert(hit?.kind==='guard',JSON.stringify({axis,s,u,v,hit}));
    samples.push([axis,s,round(u),round(v),round(hit.w),hit.id]);
  };
  const surface=(id,projection,u,U,v,V)=>{
    const face=C.square([U-u,V-v]).translate(u,v);
    const exposed=face.subtract(projection).area();
    assert(exposed<1e-6,id+' exposed '+exposed);
    surfaces.push([id,round(face.area()),round(exposed)]);
  };
  for(const s of [-1,1]){
    const across=mask(items,0,s,s*x),front=mask(items,1,s,s*y);
    const floor=ten&&s<0?32.5:-3.5;
    const side=s<0?'left':'right',end=s<0?'front':'rear';
    surface(end+'-floor',front,-x,x,floor,floor+5);
    surface(end+'-roof',front,-x,x,roof,roof+5);
    surface(side+'-roof',across,-y,y,roof,roof+5);
    for(const d of [-1,1]){
      const a=d<0?-x:x-5,base=ten&&d<0?32.5:-3.5;
      surface(end+'-wall-'+d,front,a,a+5,floor+6,z-1);
      surface(end+'-lid-'+d,front,a,a+5,z+1,roof-1);
      for(const offset of [.713,2.121,4.813]){
        ray(0,s,d*(y-3.2),base+offset);
        ray(0,s,d*(y-3.2),roof+offset);
        if(c.hp===84){
          ray(1,s,.011*d,floor+offset);
          ray(1,s,.011*d,roof+offset);
        }
      }
    }
    if(ten){
      surface(side+'-front-floor',across,-y,-.2,32.5,37.5);
      surface(side+'-rear-floor',across,.2,y,-3.5,1.5);
      const step=mask(items.filter(p=>p.id.startsWith('body-'+side)),1,-1,0);
      const a=s<0?-x:x-5;
      surface(side+'-step',step,a,a+5,2.5,32.5);
      surface(side+'-step-full',mask(items,1,-1,0),a,a+5,2.5,38.5);
      for(const v of [2.51,6.33,21.11,29.713,31.29,32.49])ray(1,-1,s*167.93,v);
    }else surface(side+'-floor',across,-y,y,-3.5,1.5);
  }
  return {samples,surfaces};
}

export function measure(items,c,roof){
  const {guides,returns}=dimensions(items,c,roof);
  for(const g of guides){
    assert(Math.abs(g.seatZMm-c.z)<eps && Math.abs(g.engagementMm-5.5)<eps &&
      Math.abs(g.clearanceMm-.65)<eps,'guide '+JSON.stringify(g));
  }
  for(const r of returns)assert(Math.abs(r.depthMm-3)<eps,'return '+JSON.stringify(r));
  return {guides,returns,...exterior(items,c,roof)};
}
