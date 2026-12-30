import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {makeCase} from '../../../public/previews/acrylic-case/panels.js';
import {bounds,size,round} from '../../fdm-guard-01/acrylic/geometry.mjs';
import {readStl,sha} from '../../fdm-guard-01/acrylic/formats.mjs';
import {metalBoard,acrylicBoard,holeMap,plan,fit} from './boards.mjs';

const read = path=>JSON.parse(readFileSync(path));
const stock = read(0);
const out = process.argv[2];
const lock = read('project/h2d-right-01/inputs.json');
const study = read('project/fdm-guard-01/study-spec.json');
const acrylic = read('project/acrylic-case/study-spec.json');
const metal = read('project/exposed-rail.json');
const selected = read('project/current-selection.json').selections;
const flags = {production_approved:false,physical_validation:false,slicer_validation:false};
for (const [project,record] of [['acrylic-case',acrylic],['fdm-guard',study]]) {
  assert(selected.some(s=>s.project===project && s.revision===record.revision && !s.production_approved));
}

function acrylicSheets(model,row) {
  const k = makeCase(model,row.lidMm);
  assert(k.c.frame && k.c.rev===metal.models[model].revision);
  const hash = sha(JSON.stringify(k.sheets.map(p=>[p.layer,p.tag,p.profile])));
  assert.equal(hash,acrylic.models[model].checks[row.lidMm].profiles_sha256);
  assert.equal(hash,row.checks.profilesSha256);
  assert.equal(k.sheets.length,row.after.panels.length);
  return k.sheets.map(p=>{
    const node='source-'+k.parts.indexOf(p);
    const panel=row.after.panels.find(x=>x.node===node);
    assert(panel && panel.id===p.name && panel.layer===p.layer);
    const face=panel.face==='floor' && k.c.ten
      ? (p.profile.mid>0 ? 'floor-front' : 'floor-back') : panel.face;
    const group=p.layer==='body' ? 'body' : 'lid'+row.lidMm;
    return {group,board:acrylicBoard(p,row,node,'panel-'+face)};
  });
}

function emitCase(kind,model,shallow,deep,folder) {
  const isMetal=kind==='metal';
  const key=kind+'-'+model.replace('-metal','');
  const dir=join(out,key);
  const revision=isMetal ? metal.models[model].revision : acrylic.revision;
  const parts=[],boards=[],groups=isMetal ? ['body'] : ['body','lid30','lid50'];
  const stockSheets=isMetal ? stock[model].map(p=>({group:'body',board:metalBoard(p)})) : [];
  const body = row=>row.parts.filter(p=>!p.layer || p.layer==='body');
  assert.deepEqual(body(shallow),body(deep),'body changed with lid');
  let firstBody;
  for (const row of [shallow,deep]) {
    assert.equal(row.status,'study');
    assert.equal(row.sourceRevision,revision);
    if (isMetal) assert.equal(row.sourceSha256,metal.models[model].download.sha256);
    assert.equal(row.parts.filter(p=>p.role==='guard').length,row.after.guardCount);
    assert.equal(row.parts.filter(p=>p.role==='bearing').length,row.after.bearingCount??0);
    const sheets=isMetal ? stockSheets : acrylicSheets(model,row);
    assert.equal(sheets.reduce((n,p)=>n+p.board.holes.length,0),row.after.holeCount);
    const common=sheets.filter(p=>p.group==='body');
    if (row===shallow) firstBody=common;
    else assert.deepEqual(common,firstBody,'board changed with lid');
    for (const {group,board} of sheets) {
      if (group==='body' && row===deep) continue;
      const id=group+'-'+board.id;
      const {pieces,seams}=plan(board);
      const full=save('full/'+id+'.stl',board);
      const memberIds=[];
      for (const piece of pieces) {
        const name=piece.label ? id+'-'+piece.label : id;
        const file=piece.label ? save('pieces/'+name+'.stl',piece) : full;
        memberIds.push(name);
        parts.push({case:key,id:name,qty:1,group,material:'board',...file,
          orientation:{bed:'flat',rotateZDeg:piece.angleDeg},support:'none',
          split:piece.label ? {parent:id,label:piece.label} : null,
          holes:holeMap(piece),assemblyTransform:board.assemblyTransform});
      }
      boards.push({id,group,source:board.source,sourceSha256:board.sourceSha256,
        ...full,assemblyTransform:board.assemblyTransform,holes:holeMap(board),seams,memberIds});
    }
    for (const p of row.parts) {
      assert.equal(p.qty,1);
      assert(['guard','bearing'].includes(p.role));
      const group=p.layer==='lid' ? 'lid'+row.lidMm : 'body';
      if (group==='body' && row===deep) continue;
      const raw=readFileSync(join(folder,p.stl));
      assert.equal(sha(raw),p.sha256);
      const id=group+'-'+p.id.replace(/^(body|lid)-/,'');
      const placement={id,source:p.stl,assemblyTransform:p.assemblyTransform.slice(0,3)};
      // Identical pad files may be placed multiple times on one wall.
      const same=parts.find(q=>q.group===group && q.role==='bearing' && q.sha256===p.sha256);
      if (same) {
        same.qty++;
        same.placements.push(placement);
        continue;
      }
      const {m,points}=readStl(raw);
      const bboxMm=size(bounds(points)).map(round),volumeMm3=round(m.volume());
      m.delete();
      assert(bboxMm.every((v,i)=>Math.abs(v-p.bboxMm[i])<0.001));
      assert(Math.abs(volumeMm3-(p.volumeMm3??p.mesh.volumeMm3))<0.1);
      const file=save('guards/'+id+'.stl',{bytes:raw,bboxMm,volumeMm3});
      const label=p.splitReason ? (isMetal ? p.id.at(-1) : p.id.endsWith('-0') ? 'A' : 'B') : null;
      parts.push({case:key,id,qty:1,group,material:'guard',role:p.role,...file,
        orientation:{bed:'as-exported',rotateZDeg:0},support:p.role==='bearing'?'none':'review',
        split:label ? {source:'FDM-GUARD-01',label} : null,placements:[placement]});
    }
  }
  function save(stl,{bytes,volumeMm3,bboxMm}) {
    const path=join(dir,stl);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,bytes,{flag:'wx'});
    return {stl,sha256:sha(bytes),volumeMm3,bboxMm};
  }
  const result={revision:lock.revision,case:key,units:'mm',...flags,model,
    sourceRevision:revision,guardRevision:study.revision,groups,lidAlternatives:groups.slice(1),
    constraints:{fit,scale:1,allowFlip:false,allowFurtherSplit:false,seam:'butt',joins:[]},
    boards,parts};
  assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
  writeFileSync(join(dir,'parts.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(key,parts.reduce((n,p)=>n+p.qty,0),'pieces');
}

for (const kind of ['metal','acrylic']) {
  const group=study.groups[kind], manifest=read(group.manifest);
  assert.equal(group.sha256,lock.sources[group.manifest]);
  assert.equal(manifest.revision,'FDM-GUARD-01');
  assert.equal(manifest.units,'mm');
  assert.equal(manifest.cases.length,12);
  for (const model of Object.keys(stock)) {
    const rows=manifest.cases.filter(c=>c.key===kind+'/'+model);
    assert.deepEqual(rows.map(c=>c.lidMm),[30,50]);
    emitCase(kind,model,...rows,dirname(group.manifest));
  }
}
