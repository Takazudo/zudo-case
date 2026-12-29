import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {sha} from './formats.mjs';
import {panel,summary} from './audit.mjs';
import {across,fromPoints,bounds} from './geometry.mjs';

// Native ModelStage meshes are placed, Z up and mm. Do not reuse the acrylic approximation.
export function printed(record,lidMm){
  const stage=JSON.parse(readFileSync('public'+record.stage));
  const b=readFileSync('public'+dirname(record.stage)+'/assembly.glb');
  assert.equal(sha(b),record.glb_sha256);
  assert.equal(record.revision,'EXPOSED-RAIL-01');
  const n=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+n));
  const load=i=>{
    const a=g.accessors[i],v=g.bufferViews[a.bufferView];
    assert(!v.byteStride);
    const Type={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];
    return new Type(b.buffer,b.byteOffset+28+n+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1));
  };
  const parts=[],panels=[];
  for(const node of g.nodes){
    const id=node.name;
    if(id.startsWith((80-lidMm)+'-'))continue;
    assert(!node.matrix&&!node.translation&&!node.rotation&&!node.scale);
    const group=stage.layers.find(l=>l.match.includes(id));
    const layer=id.startsWith(lidMm+'-')?'lid':'body',sheet=/^(body|edge|roof)/.test(group.id);
    const role=sheet?'sheet':group.id==='base'?'base':/rail|pcb/.test(group.id)?'rail':'hardware';
    const points=[];
    for(const prim of g.meshes[node.mesh].primitives){
      const v=load(prim.attributes.POSITION),ix=load(prim.indices);
      for(const i of ix)points.push([v[3*i],v[3*i+1],v[3*i+2]]);
    }
    const p={id,layer,role,move:group.explode,mat:sheet?'printed':role==='rail'?'rail':role==='base'?'stand':'satin',
      name:stage.parts[id].label,points};
    if(sheet){
      const face=id.match(/left|right|front|back/)?.[0]?.replace('back','rear');
      const label=/floor|bottom/.test(id)?'floor':/top/.test(id)?'roof':face;
      const axis=['floor','roof'].includes(label)?2:['left','right'].includes(face)?0:1;
      p.m=fromPoints(points);
      const projection=across(p.m,axis).project();
      assert(projection.area()>0,id);
      panels.push(panel(id,layer,label,projection.area(),0));
      p.bounds=bounds(points);
    }
    parts.push(p);
  }
  assert.equal(parts.length,record.placements[0]+record.placements[lidMm]);
  const metrics=summary(panels,0,null,parts.filter(p=>p.id.includes('bolt')).length);
  metrics.holeCountReason='現行ModelStageに板穴の用途別台帳がなく、通風口・座ぐり・継手と区別できないため。';
  return {parts,metrics};
}
