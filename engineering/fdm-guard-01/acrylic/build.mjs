import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
import {makeCase} from '../../../public/previews/acrylic-case/panels.js';
import {frames,tabInfo,round,skinMm} from './geometry.mjs';
import {sha,exportPart,scene} from './formats.mjs';
import {source,replace,metrics,ledger,interference,tabsAudit,coverage,paths} from './audit.mjs';
import {printed} from './reference.mjs';
import {readAssembly,measure} from './edges.mjs';
import {section,overlay} from './views.mjs';

const check=process.argv.includes('--check');
const base='a22315aea6d0c784215d12f6a866b7089770db23';
const root='public/downloads/studies/fdm-guard-01/';
const inputs=['project/acrylic-case/study-spec.json','project/exposed-rail.json','public/downloads/studies/acrylic-case/manifest.json',
  ...['data','panels','solids','section','export','rail'].map(n=>'public/previews/acrylic-case/'+n+'.js'),
  ...['three.module','three.core'].map(n=>'public/previews/viewer/shared/vendor/'+n+'.js'),
  'scripts/export-acrylic-quote.mjs','scripts/acrylic-guard-units.mjs','tests/acrylic-case.test.mjs','tests/acrylic-quote.test.mjs'];
const [spec,rail,quote]=inputs.slice(0,3).map(p=>JSON.parse(readFileSync(p)));
const flags={revision:'FDM-GUARD-01',units:'mm',production_approved:false,physical_validation:false,slicer_validation:false,price_jpy:null,
  sourceCommit:base,excluded:[{key:'two-way',href:'/docs/two-way/',reason:'独立した2トレー実験で単体蓋と比較条件が異なる。'}]};
const json=obj=>Buffer.from(JSON.stringify(obj,null,2)+'\n');
const written=new Map();
function put(file,data){
  const hash=sha(data);
  if(written.has(file))assert.equal(written.get(file),hash,file);
  else if(check)assert.equal(sha(readFileSync(file)),hash,file);
  else {
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,data);
  }
  written.set(file,hash);
}
const manifest=()=>({...flags,scene:{units:'m',up:'Y',toMm:'[1000*x,-1000*z,1000*y]',explode:'node.extras.explode (m, Y up)'},
  projection:'各板の外面に直交投影。実輪郭から穴を引き、外面より手前の同じ層の枠の投影和集合だけを差し引く。金具は除外。',
  cases:[]});
const acrylic=manifest(),reference=manifest();
acrylic.print={nozzleMm:.6,layerMm:.24,brimMm:3,bedMm:[300,320],rotationStepDeg:.1,skinMm,
  transform:'row-major 3x4 mm, assembly Z-up to print. assemblyTransform is its inverse.'};
function emitter(group){
  return (path,data)=>{put(root+group+'/'+path,data);return path};
}
function views(emit,key,k,before,after,f){
  const title=key+' / '+k.depth+' mm',path=key+'-'+k.depth;
  const original=emit(path+'-current.glb',scene(title,before));
  const out={before:original,after:f?emit(path+'-fdm.glb',scene(title,after)):original,
    top:emit(path+'-top.svg',section(title,k,after,true)),bottom:emit(path+'-bottom.svg',section(title,k,after,false))};
  if(f){
    out.tabs=emit(path+'-tabs.svg',overlay(title,f));
    out.beforeTop=emit(path+'-current-top.svg',section(title,k,before,true));
    out.beforeBottom=emit(path+'-current-bottom.svg',section(title,k,before,false));
  }
  return {
    before:{scene:out.before,upper:out.beforeTop??out.top,lower:out.beforeBottom??out.bottom},
    after:{scene:out.after,upper:out.top,lower:out.bottom,...(f?{tabs:out.tabs}:{})},
  };
}
for(const [id,record] of Object.entries(spec.models)){
  assert.equal(record.reference,rail.models[id].revision);
  if(!id.endsWith('-metal')){
    const stage='public'+rail.models[id].stage;
    inputs.push(stage,dirname(stage)+'/assembly.glb');
  }
  for(const lidMm of spec.lid_mm){
    const k=makeCase(id,lidMm),key='acrylic/'+id;
    const hash=sha(JSON.stringify(k.sheets.map(p=>[p.layer,p.tag,p.profile])));
    assert.equal(hash,record.checks[lidMm].profiles_sha256);
    const original=source(k),tabs=tabInfo(k),holes=ledger(original,tabs);
    const oldQty=quote.cases[id][lidMm].quantities;
    const n=Object.entries(oldQty).filter(([q])=>quote.parts[q].label==='外周ガード').reduce((s,[,row])=>s+row.qty,0);
    const before=metrics(original,n,holes);
    const row={key,sourceRevision:spec.revision,lidMm,before,currentHref:'/previews/acrylic-case/glass-cyan.html#'+id,
      checks:{profilesSha256:hash,roofInsideMm:round(k.roof),panelZMm:k.c.p,holes}};
    if(!k.c.frame){
      const emit=emitter('reference');
      for(const material of ['acrylic','printed']){
        const native=material==='printed',r=rail.models[id];
        const {parts,metrics:stats}=native?printed(r,lidMm):{parts:original,metrics:before};
        const key=material+'/'+id;
        const reason=native?'自宅造形の板組みと既存蓋を維持。外周の別体ガードなし。':'板のかみ合わせ・内ヘリ2枚とM5固定4組で位置決め。別体ガードなし。';
        reference.cases.push({key,lidMm,sourceRevision:native?r.revision:spec.revision,status:'reference',reason,
          currentHref:native?'/docs/'+id+'/preview/':row.currentHref,before:stats,after:stats,parts:[],
          views:views(emit,key,k,parts,parts),checks:native?{sourceGlbSha256:r.glb_sha256,placements:parts.length}:row.checks,limitations:[reason,'現物・スライス未検証。']});
      }
      console.log(key,lidMm,'reference x2');
      continue;
    }
    const buffers=new Map();
    const emit=(file,data)=>{
      buffers.set(file,data);
      return emitter('acrylic')(file,data);
    };
    const f=frames(k,tabs),next=replace(k,original,f,tabs);
    const parts=f.map(p=>exportPart(p,emit));
    const after=metrics(next,parts.length,holes);
    assert(after.bodyVisiblePct>before.bodyVisiblePct);
    after.changes='初回は全穴維持。補助穴'+after.candidates.length+'か所のみ削減候補。構造・位置決め・レール固定は維持。';
    const changes=after.panels.map((p,i)=>{
      const old=before.panels[i];
      assert.equal(p.panelAreaMm2,old.panelAreaMm2);
      const deltaPctPoint=round(p.visiblePct-old.visiblePct);
      return {id:p.id,deltaPctPoint,reason:deltaPctPoint<0?'旧分割の隙間も含めて小口全幅を覆うため。':null};
    });
    const collisions=interference(next);
    assert.deepEqual(collisions.contacts,[]);
    const existing=interference(original,true);
    const assembled=views(emit,key,k,original,next,f);
    const meshes=readAssembly(buffers.get(assembled.after.scene),parts,file=>buffers.get(file));
    const readback=Object.fromEntries(Object.entries(meshes).map(([type,items])=>[type,measure(items,k.c,k.roof)]));
    const guides=Object.values(readback).flatMap(r=>r.guides);
    const motion=paths(k,next,f);
    motion.guideClearanceMm=Math.min(...guides.map(g=>g.clearanceMm));
    motion.seatZMm=Math.min(...guides.map(g=>g.seatZMm));
    motion.engagementMm=Math.min(...guides.map(g=>g.engagementMm));
    Object.assign(row.checks,{changes,coverage:coverage(k,f),fit:tabsAudit(k,f,next),motion,readback,
      collisions,retainedGeometry:existing});
    acrylic.cases.push({...row,status:'study',after,parts,views:assembled,
      limitations:['84HP・中央レール・金具は近似。現行の脚座とスタンドは対象外。','取付軸を保ち、薄い座に合わせて外座金と外側締結端を1.56 mm内寄せ。ねじ長・締付け未確定。',
        '工具・着脱は仮寸法での離散検査。分割の段と位置決め片の裏面支持は要確認。','現物・スライス・反り・強度・価格は未検証。']});
    console.log(key,lidMm,before.bodyVisiblePct,after.bodyVisiblePct,parts.length,existing.contacts.length);
  }
}
for(const [group,doc] of Object.entries({acrylic,reference})){
  const dir=root+group+'/';
  put(dir+'manifest.json',json(doc));
  const files=Object.fromEntries([...written].filter(([name])=>name.startsWith(dir)).map(([name,h])=>[name.slice(dir.length),h]).sort());
  const inputHashes=Object.fromEntries(inputs.filter(p=>group==='reference'||!p.startsWith('public/models/')).map(p=>[p,sha(readFileSync(p))]));
  put('project/fdm-guard-01/'+group+'/evidence.json',json({...flags,inputs:inputHashes,outputs:files}));
  const actual=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>f.parentPath.replace(/\/$/,'')+'/'+f.name);
  assert.deepEqual(actual.filter(p=>!written.has(p)),[]);
  console.log(group,doc.cases.length,Object.keys(files).length,sha(json(doc)));
}
