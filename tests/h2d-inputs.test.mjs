import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after,before,test} from 'node:test';

const load = path => JSON.parse(readFileSync(path));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lock = load('project/h2d-right-01/inputs.json');
const expected = {
  // Board pieces in body and each lid, metal pads, metal and acrylic holes (one lid).
  '7u40':[6,6,4,36,52], '10box':[8,6,6,38,54], '3u60':[6,6,4,22,38],
  '3u84':[8,8,0,22,38], '7u60':[7,7,4,36,52], '7u84':[10,10,0,36,52],
};
const cases = ['metal','acrylic'].flatMap(k=>Object.keys(expected).map(s=>k+'-'+s));
const scratch = mkdtempSync(join(tmpdir(),'h2d-inputs-'));
const out = join(scratch,'out');
const readCase = id=>load(join(out,id,'parts.json'));
const count = rows=>rows.reduce((n,p)=>n+p.qty,0);
before(()=>{
  execFileSync('python3',['engineering/h2d-right-01/inputs/export.py','--out',out]);
});
after(()=>rmSync(scratch,{recursive:true,force:true}));

function inventory(data) {
  const [kind,model]=data.case.split('-');
  const metal=kind==='metal', wide=model.endsWith('84');
  const [body,lid,pads,metalHoles,acrylicHoles]=expected[model];
  assert.equal(data.units,'mm','units');
  assert.equal(data.constraints.scale,1);
  assert.equal(data.production_approved,false);
  assert.equal(data.physical_validation,false);
  assert.equal(data.slicer_validation,false);
  assert.equal(data.guardRevision,'FDM-GUARD-01');
  assert.equal(data.sourceRevision,metal
    ? (model==='10box' ? 'EXPOSED-RAIL-01' : 'EXPOSED-RAIL-02') : 'ACRYLIC-01','source');
  assert.deepEqual(data.groups,metal ? ['body'] : ['body','lid30','lid50']);
  assert.deepEqual(data.lidAlternatives,data.groups.slice(1));
  assert.equal(new Set(data.parts.map(p=>p.id)).size,data.parts.length);
  for (const p of data.parts) {
    assert.equal(p.case,data.case);
    assert(data.groups.includes(p.group));
    assert(['guard','board'].includes(p.material));
    assert.equal(p.qty,p.material==='board'?1:p.placements.length,'quantity');
    assert(p.orientation && p.support && 'split' in p);
  }
  for (const group of data.groups) {
    const sheets=data.boards.filter(p=>p.group===group);
    for (const [side,sign] of [['left',-1],['right',1]]) {
      const s=sheets.find(p=>p.id===group+'-panel-'+side);
      assert(s && sign*s.assemblyTransform[0][3]>0,'mirrored side');
      assert.equal(s.seams.length,0,'side must remain whole');
    }
    assert.equal(sheets.length,group==='body' && model==='10box' ? 6 : 5);
    const parts=data.parts.filter(p=>p.group===group);
    const pieces=parts.filter(p=>p.material==='board');
    assert.deepEqual(pieces.map(p=>p.id).sort(),sheets.flatMap(s=>s.memberIds).sort());
    assert.equal(count(pieces),group==='body'?body:lid);
    assert.equal(count(parts.filter(p=>p.role==='bearing')),metal?pads:0);
    const guards=parts.filter(p=>p.role==='guard');
    assert.equal(count(guards),wide?6:4);
    assert.deepEqual(guards.flatMap(p=>p.split?[p.split.label]:[]).sort(),wide?['A','A','B','B']:[]);
    for (const [side,sign] of [['left',-1],['right',1]]) {
      const guard=guards.find(p=>p.id.includes(side));
      assert(guard && sign*guard.placements[0].assemblyTransform[0][3]>0,'mirrored guard');
    }
    if (group==='body' && model==='10box') {
      const z=face=>sheets.find(s=>s.id==='body-panel-floor-'+face).assemblyTransform[2][3];
      assert.equal(z('front')-z('back'),36);
    }
    if (metal || group!=='body') {
      const holes=data.boards.filter(s=>s.group==='body' || s.group===group).flatMap(s=>s.holes);
      assert.equal(holes.length,metal?metalHoles:acrylicHoles);
    }
  }
}

// Independent binary STL audit. Pair directed edges exactly and integrate signed
// tetrahedra without using the exporter's geometry library.
function measure(bytes) {
  const n=bytes.readUInt32LE(80);
  assert.equal(bytes.length,84+n*50);
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  const edges=new Map();
  let v6=0;
  for (let i=0; i<n; i++) {
    const points=[0,1,2].map(j=>[0,1,2].map(k=>{
      const v=bytes.readFloatLE(96+i*50+j*12+k*4);
      lo[k]=Math.min(lo[k],v);
      hi[k]=Math.max(hi[k],v);
      return v;
    }));
    const [a,b,c]=points;
    for (let j=0;j<3;j++) {
      const k=(j+1)%3,l=(j+2)%3;
      v6+=a[j]*(b[k]*c[l]-b[l]*c[k]);
      const p=points[j].join(),q=points[k].join();
      assert.notEqual(p,q);
      const edge=p<q?p+'|'+q:q+'|'+p;
      const sign=p<q?1:-1;
      if (edges.has(edge)) {
        assert.equal(edges.get(edge),-sign,'edge multiplicity/winding');
        edges.set(edge,0);
      } else edges.set(edge,sign);
    }
  }
  assert([...edges.values()].every(x=>x===0),'open mesh');
  assert.equal(lo[2],0);
  assert(v6>0);
  return {size:hi.map((x,i)=>x-lo[i]),volume:v6/6};
}

test('12 locked cases and reference totals',()=>{
  assert.deepEqual(readdirSync(out).sort(),cases.toSorted());
  assert.deepEqual(Object.keys(lock.outputs).sort(),cases.toSorted());
  const refs=cases.filter(k=>/7u40|10box/.test(k));
  assert.equal(refs.reduce((n,id)=>n+count(readCase(id).parts),0),94);
});

for (const id of cases) test(id+' assembly, fit, volumes and seams',()=>{
  const d=readCase(id);
  inventory(d);
  const dir=join(out,id);
  assert.equal(sha(readFileSync(join(dir,'parts.json'))),lock.outputs[id]);
  const seen=new Map();
  for (const p of [...d.boards,...d.parts]) {
    assert.match(p.stl,/^(full|pieces|guards)\/[a-zA-Z0-9-]+\.stl$/);
    const bytes=readFileSync(join(dir,p.stl));
    assert.equal(sha(bytes),p.sha256);
    if (!seen.has(p.stl)) seen.set(p.stl,measure(bytes));
    const mesh=seen.get(p.stl);
    assert(mesh.size.every((x,i)=>Math.abs(x-p.bboxMm[i])<0.00001));
    assert(Math.abs(mesh.volume-p.volumeMm3)<0.01,p.id);
    if (!p.orientation) continue;
    const a=p.orientation.rotateZDeg*Math.PI/180;
    const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
    const [w,h,t]=mesh.size;
    assert(w*c+h*s<=294.001 && h*c+w*s<=314.001,'brim fit '+p.id);
    if (p.material==='board') assert.equal(t,id.startsWith('metal')?1.5:5);
  }
  for (const b of d.boards) {
    const pieces=b.memberIds.map(name=>d.parts.find(p=>p.id===name));
    assert.equal(pieces.length,b.seams.length+1);
    assert(Math.abs(pieces.reduce((v,p)=>v+seen.get(p.stl).volume,0)-seen.get(b.stl).volume)<0.01);
    const signature=h=>JSON.stringify(h);
    assert.deepEqual(pieces.flatMap(p=>p.holes).map(signature).sort(),b.holes.map(signature).sort());
    for (const seam of b.seams) {
      const axis=seam.axis==='U'?0:1;
      for (const h of b.holes) {
        if (h.centerMm[1-axis]<seam.spanMm[0] || h.centerMm[1-axis]>seam.spanMm[1]) continue;
        assert(Math.abs(h.centerMm[axis]-seam.atMm)>h.sizeMm[axis]/2+15);
      }
    }
  }
});

for (const [label,mutate] of [
  ['units',d=>{d.units='m'}],
  ['quantity',d=>{d.parts.find(p=>p.role==='bearing').qty++}],
  ['source',d=>{d.sourceRevision='EXPOSED-RAIL-01'}],
  ['mirrored side',d=>{d.boards=d.boards.filter(b=>b.id!=='body-panel-right')}],
]) test('reject wrong '+label,()=>{
  const d=readCase('metal-7u40');
  mutate(d);
  assert.throws(()=>inventory(d),new RegExp(label));
});
