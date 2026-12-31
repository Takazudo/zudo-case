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
