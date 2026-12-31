import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Matrix4,Vector3} from '../public/previews/viewer/shared/vendor/three.module.js';
import {currentCase,inspection,sources} from '../public/previews/acrylic-case/current.js';
import {glb} from '../public/previews/acrylic-case/export.js';
import {makeCase} from '../public/previews/acrylic-case/panels.js';
import {specs} from '../public/previews/acrylic-case/data.js';

const index=JSON.parse(readFileSync('project/acrylic-case/through-slot-r1.json'));
function json(bytes){
 const b=Buffer.from(bytes);
 assert.equal(b.readUInt32LE(8),b.length);
 return JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
}
test('only two derivatives override the retained generator',()=>{
 assert.deepEqual(Object.keys(sources),Object.keys(index.models));
 for(const id in specs) if(!sources[id]) for(const d of [30,50]){
  const digest=k=>createHash('sha256').update(glb(k)).digest('hex');
  assert.equal(digest(currentCase(id,d)),digest(makeCase(id,d)));
 }
});
for(const [id,record] of Object.entries(index.models)){
 const base='public/downloads/studies/acrylic-slot-r1/';
 const ten=id==='tenbox-v2';
 const name=sources[id];
 const bin=readFileSync('public/previews/acrylic-case/'+name+'.bin');
 const data=JSON.parse(gunzipSync(bin));
 test(id+' pinned assets',()=>{
  assert.equal(index.production_approved,false);
  assert.equal(index.physical_validation,false);
  assert.equal(index.price_jpy,null);
  for(const [file,hash] of Object.entries(record.files)){
   const bytes=file.endsWith('.bin')?bin:readFileSync(base+file);
   assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
  }
 });
 for(const d of [30,50])test(id+' / '+d+' mm assembly, apertures and current view',()=>{
  const kit=currentCase(id,d,data);
  const {parts,sheets,c}=kit;
  assert.equal(sheets.length,ten?13:12);
  assert.equal(parts.filter(p=>p.type==='angle').length,16);
  assert.equal(parts.filter(p=>p.type==='lipBolt').length,4);
  assert.equal(kit.roof,c.p+d);
  assert.equal(sheets.find(p=>p.profile.key==='roof').profile.center,kit.roof+2.5);
  assert.deepEqual(kit.extents.map(n=>+n.toFixed(3)),[2*c.x,2*c.y+8,+(kit.roof+12).toFixed(3)]);
  assert.deepEqual(sheets.filter(p=>p.id.includes('floor')).map(p=>p.bounds[0][2]),ten?[36,0]:[0]);
  assert.equal(sheets.flatMap(p=>p.profile.holes).filter(h=>h[0]==='vent').length,ten?57:86);
  const sockets=new Set(sheets.flatMap(p=>p.profile.holes).filter(h=>h[0]==='socket'));
  assert.equal(sockets.size,(ten?38:32)+(d===50?4:0));
  for(const p of sheets){
   for(const {to,box:[lo,hi]} of p.profile.tabs){
    const receiver=sheets.find(q=>q.id===to).profile;
    const axes=[0,1,2].filter(i=>i!==receiver.axis);
    const hits=receiver.holes.filter(h=>sockets.has(h)&&axes.every((a,i)=>
      Math.abs(h[i+1]-(lo[a]+hi[a])/2)<1e-6&&Math.abs(h[i+3]-hi[a]+lo[a]-.4)<1e-6));
    assert.equal(hits.length,1);
    sockets.delete(hits[0]);
   }
  }
  assert.equal(sockets.size,0);
  const full=json(readFileSync(base+name+'-'+d+'.glb'));
  if(ten){
   const mounts=data.parts.filter(p=>p.ref==='flat-t05');
   assert.equal(mounts.length,8);
   for(const pad of mounts){
    const bolt=pad.id.replace('pad-floor-','floor-bolt-');
    const shaft=data.parts.find(p=>p.id===bolt);
    assert.deepEqual([pad.matrix[3],pad.matrix[7]],[shaft.matrix[3],shaft.matrix[7]],pad.id);
    assert.equal(pad.matrix[11],pad.id.includes('-front-')?41:5);
    const node=id=>full.nodes.find(n=>n.name===id).matrix;
    for(const axis of [12,14])assert.ok(Math.abs(node(pad.id)[axis]-node(bolt)[axis])<1e-12,pad.id);
   }
  }
  const scene=json(glb(kit));
  assert.equal(scene.extras.reference,index.revision);
  assert.equal(scene.meshes.length,parts.length);
  for(const [i,p] of parts.entries()){
   const node=full.nodes.find(n=>n.name===p.id);
   assert.ok(node,p.id);
   const m=new Matrix4().fromArray(node.matrix||new Matrix4().elements);
   const a=full.accessors[full.meshes[node.mesh].primitives[0].attributes.POSITION];
   const b=scene.accessors[scene.meshes[i].primitives[0].attributes.POSITION];
   const pts=Array.from({length:8},(_,i)=>new Vector3(...[0,1,2].map(j=>i&(1<<j)?a.max[j]:a.min[j])).applyMatrix4(m));
   for(const [j,axis] of ['x','y','z'].entries()){
    for(const k of ['min','max'])assert.ok(Math.abs(b[k][j]-Math[k](...pts.map(v=>v[axis])))<1e-6,p.id);
   }
  }
  for(const kind of ['foot','edge','floor','roof','side','corner']){
   const pair=inspection(kit,kind);
   for(const withdrawal of [0,16,32]){
    for(const p of parts)p.mesh={visible:[pair.from,pair.to].includes(p),
      position:pair.pull.clone().multiplyScalar(p===pair.from?withdrawal:0)};
    const detail=json(glb(kit));
    assert.equal(detail.meshes.length,2);
    const part=detail.meshes.find(m=>m.name===pair.from.name);
    const {min}=detail.accessors[part.primitives[0].attributes.POSITION];
    const [x,y,z]=pair.from.mesh.position.toArray(),[lo,hi]=pair.from.bounds;
    for(const [j,n] of [lo[0]+x,lo[2]+z,-hi[1]-y].entries())assert.ok(Math.abs(min[j]*1000-n)<.0001);
   }
  }
 });
}

test('R1 preview and H2D copies share the 39 assembly profiles and all 401 apertures',()=>{
 const read=path=>JSON.parse(readFileSync(path));
 const printed=read('project/acrylic-slot-h2d-r1/geometry.json');
 const copies=new Map(printed.sheets.map(s=>[s.parent,s]));
 let openings=0,pieces=0;
 for(const [id,{files}] of Object.entries(index.models)){
  const name=sources[id], prefix=id==='tenbox-v2'?'10BOX-':'7U40HP-';
  assert.equal(printed.cad_sha256[name],files[name+'-cad.zip']);
  const data=JSON.parse(gunzipSync(readFileSync('public/previews/acrylic-case/'+name+'.bin')));
  const masters=new Map([30,50].flatMap(d=>currentCase(id,d,data).sheets.map(p=>[p.id,p])));
  for(const part of masters.values()){
   const copy=copies.get(prefix+part.id);
   assert.ok(copy,part.id);
   assert.deepEqual(copy.holes,part.profile.holes);
   assert.deepEqual(copy.tabs,part.profile.tabs);
   assert.deepEqual(copy.pieces.flatMap(p=>p.hole_indices).sort((a,b)=>a-b),copy.holes.map((_,i)=>i));
   openings+=copy.holes.length;
   const bounds=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];
   for(const piece of copy.pieces){
    pieces++;
    const mesh=read('public/downloads/studies/acrylic-slot-h2d-r1/source/'+piece.id+'.json');
    const transform=new Matrix4().set(...piece.to_assembly.flat(),0,0,0,1);
    assert.equal(transform.determinant(),1);
    for(const v of mesh.vertices){
     new Vector3(...v).applyMatrix4(transform).toArray().forEach((value,i)=>{
      bounds[0][i]=Math.min(bounds[0][i],value);
      bounds[1][i]=Math.max(bounds[1][i],value);
     });
    }
   }
   bounds.flat().forEach((n,i)=>assert.ok(Math.abs(n-part.bounds.flat()[i])<.001,part.id));
   copies.delete(copy.parent);
  }
 }
 assert.deepEqual([copies.size,openings,pieces],[0,401,46]);
});
