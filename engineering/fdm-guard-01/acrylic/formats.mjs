import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bounds,middle,size,round,placement,fromPoints,triangles,skinMm} from './geometry.mjs';
export const sha=data=>createHash('sha256').update(data).digest('hex');
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-b[(i+1)%3]*a[(i+2)%3]);
function binary(points){
  const data=Buffer.alloc(84+points.length/3*50);
  data.write('FDM-GUARD-01 / mm / prototype / not production approved');
  data.writeUInt32LE(points.length/3,80);
  for(let i=0;i<points.length;i+=3){
    const [a,b,c]=points.slice(i,i+3);
    const n=cross(sub(b,a),sub(c,a)),len=Math.hypot(...n);
    assert(len>1e-9,'degenerate '+JSON.stringify([a,b,c]));
    [...n.map(v=>v/len),...a,...b,...c].forEach((v,j)=>data.writeFloatLE(v,84+i/3*50+j*4));
  }
  return data;
}
export function transform(rows,p){
  return rows.map(([x,y,z,t])=>x*p[0]+y*p[1]+z*p[2]+t);
}
export function readStl(b){
  const points=[],count=b.readUInt32LE(80);
  assert.equal(b.length,84+50*count);
  let bed=0;
  for(let i=0;i<count;i++){
    const vec=j=>[0,4,8].map(k=>b.readFloatLE(84+50*i+12*j+k));
    const [n,a,c,d]=[0,1,2,3].map(vec);
    const normal=cross(sub(c,a),sub(d,a));
    assert(normal.every((x,j)=>Math.abs(x/Math.hypot(...normal)-n[j])<1e-6));
    if(a[2]===0&&c[2]===0&&d[2]===0)bed-=normal[2]/2;
    points.push(a,c,d);
  }
  assert(bed>0&&bounds(points)[0][2]===0);
  const m=fromPoints(points);
  assert.equal(m.status(),'NoError');
  assert(m.volume()>0);
  assert.equal(m.decompose().length,1);
  return {m,bed,points};
}
export function exportPart(f,emit){
  const sign=f.axis?f.s:-f.s;
  const flat=sign===1?f.unit:f.unit.mirror([1,0,0]);
  const plan=placement(flat);
  assert(plan.clearanceMm>=0);
  const a=plan.angleDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const rotated=flat.rotate(0,0,plan.angleDeg);
  const [x,y,z]=rotated.boundingBox().min;
  assert(Math.abs(z)<1e-6);
  const print=rotated.translate(-x,-y,-z);
  const data=binary(triangles(print)),hash=sha(data);
  const {m,points,bed}=readStl(data),bboxMm=size(bounds(points)).map(round);
  const margins=bboxMm.slice(0,2).map((v,i)=>round(([300,320][i]-v)/2-3));
  assert(Math.min(...margins)>=0);
  const U=[sign*c,sign*s,0,sign*(x*c+y*s)],Z=[-s,c,0,-s*x+c*y],W=[0,0,-f.s,f.s*(f.r+skinMm-z)];
  const inverse=f.axis?[U,W,Z]:[W,U,Z];
  const matrix=inverse.map(row=>row.slice(0,3)).map((_,i)=>inverse.map(r=>r[i]));
  const direct=matrix.map(row=>[...row,-row.reduce((sum,q,i)=>sum+q*inverse[i][3],0)]);
  const restored=points.map(p=>transform(inverse,p));
  const error=Math.max(...restored.map((p,i)=>Math.hypot(...sub(transform(direct,p),points[i]))));
  const shell=fromPoints(restored);
  const delta=m.volume()+f.world.volume()-2*shell.intersect(f.world).volume();
  assert(error<1e-7&&Math.abs(delta)<1,JSON.stringify({error,delta}));
  const stl=emit('parts/'+hash.slice(0,20)+'.stl',data);
  return {id:f.id,role:'guard',layer:f.layer,face:f.face,qty:1,stl,sha256:hash,printTransform:direct,
    assemblyTransform:inverse,bboxMm,volumeMm3:round(m.volume()),bedAreaMm2:round(bed),marginMm:margins,
    angleDeg:plan.angleDeg,wholePlacement:f.full,splitReason:f.split===null?null:'一体ではブリム込み300 × 320 mmを超過',
    splitMm:f.split,tabIndices:f.tabs.map(t=>t.index),roundTripMm:error,symmetricDifferenceMm3:round(Math.abs(delta))};
}
const palette={glass:[.468,.855,.799,.21],pa:[.019,.024,.030,1],fdm:[.024,.037,.045,1],washer:[.016,.018,.022,1],
  rail:[.019,.024,.031,1],pcb:[.021,.045,.052,1],stand:[.026,.033,.038,1],recess:[.007,.008,.01,1],
  satin:[.4,.45,.51,1],alloy:[.72,.75,.79,1],strip:[.41,.5,.56,1],printed:[.16,.23,.25,1]};
const metres=([x,y,z])=>[x/1000,z/1000,-y/1000].map(Math.fround);
export function scene(key,parts){
  const doc={asset:{version:'2.0',generator:'FDM-GUARD-01'},scene:0,scenes:[{name:key,nodes:[]}],nodes:[],meshes:[],
    buffers:[{byteLength:0}],bufferViews:[],accessors:[],materials:[],extras:{units:'m',up:'Y',production_approved:false,physical_validation:false,slicer_validation:false}};
  const chunks=[],geometries=new Map(),materials=new Map();
  function accessor(a,type,extra={}){
    const bytes=doc.buffers[0],bufferView=doc.bufferViews.push({buffer:0,byteOffset:bytes.byteLength,byteLength:a.byteLength})-1;
    const b=Buffer.alloc((a.byteLength+3)&~3);Buffer.from(a.buffer).copy(b);
    chunks.push(b);bytes.byteLength+=b.length;
    return doc.accessors.push({bufferView,componentType:a instanceof Float32Array?5126:a instanceof Uint16Array?5123:5125,
      type,count:type==='SCALAR'?a.length:a.length/3,...extra})-1;
  }
  for(const {id,layer,role,move,mat,points,name} of parts){
    const node={name:id,extras:{id,layer,role:layer==='lid'?'lid-'+role:role,kind:role,explode:metres(move),label:name}};
    const pos=[],ix=[],local=new Map();
    for(const p of points){
      const key=p.join();
      if(!local.has(key)){local.set(key,pos.length);pos.push(metres(p))}
      ix.push(local.get(key));
    }
    const color=palette[mat];
    assert(color,mat);
    if(!materials.has(mat))materials.set(mat,doc.materials.push({name:mat,pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:mat==='alloy'?.7:0,roughnessFactor:.58},
      alphaMode:color[3]<1?'BLEND':'OPAQUE',doubleSided:true})-1);
    const v=Float32Array.from(pos.flat()),indices=pos.length<65536?Uint16Array.from(ix):Uint32Array.from(ix);
    const hash=sha(new Uint8Array(v.buffer))+sha(new Uint8Array(indices.buffer))+mat;
    if(!geometries.has(hash)){
      const [min,max]=bounds(pos);
      const primitive={attributes:{POSITION:accessor(v,'VEC3',{min,max})},indices:accessor(indices,'SCALAR'),material:materials.get(mat)};
      geometries.set(hash,doc.meshes.push({name:id,primitives:[primitive]})-1);
    }
    node.mesh=geometries.get(hash);
    doc.scenes[0].nodes.push(doc.nodes.push(node)-1);
  }
  const json=Buffer.from(JSON.stringify(doc)),n=(json.length+3)&~3;
  const header=Buffer.alloc(28+n,32),len=doc.buffers[0].byteLength;
  [0x46546c67,2,28+n+len,n,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,i*4));
  json.copy(header,20);header.writeUInt32LE(len,20+n);header.writeUInt32LE(0x004e4942,24+n);
  return Buffer.concat([header,...chunks]);
}
