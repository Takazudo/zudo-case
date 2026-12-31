// R1 uses the same mesh instances for drawing, selection, measurements and GLB.
// The six PA12 variants and the historical comparison generators keep makeCase.
import * as T from '../viewer/shared/vendor/three.module.js';
import {makeCase} from './panels.js';
import {specs} from './data.js';

export const sources = {'tenbox-v2':'10box-v2','printed-5mm':'7u40hp-v2'};
const records = new Map();
export async function readModel(id) {
  if (!sources[id] || records.has(id)) return;
  const r = await fetch(new URL(sources[id]+'.bin',import.meta.url));
  if (!r.ok) throw Error('R1 '+r.status);
  const data = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  const sheets = data.parts.filter(p=>p.profile);
  if (sheets.length !== (specs[id].ten?20:19) || !data.parts.every(p=>data.geometries[p.ref]))
    throw Error('R1 inventory');
  records.set(id,data);
}

function geometry([vertices,faces],item) {
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.applyMatrix4(new T.Matrix4().set(...item.matrix,0,0,0,1));
  const axis = item.profile?.axis;
  if (axis!=null) {
    // Group broad faces before cut edges, as required by both renderers and export.js.
    const face=[],edge=[];
    for (let i=0;i<faces.length;i+=3) {
      const [a,b,c]=faces.slice(i,i+3);
      const z=vertices[a*3+axis];
      (z===vertices[b*3+axis] && z===vertices[c*3+axis]?face:edge).push(a,b,c);
    }
    g.setIndex(face.concat(edge));
    g.addGroup(0,face.length,0);
    g.addGroup(face.length,edge.length,1);
  } else g.setIndex(faces);
  const geo=g.toNonIndexed();
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

const materials = {rail:'rail',pcb:'pcb',angle:'alloy',bolt:'satin',lipBolt:'satin',
  nut:'alloy',pad:'strip',washer:'washer',spacer:'satin',feet:'stand',foot:'stand'};
export function currentCase(id,depth,data=records.get(id)) {
  if (!sources[id]) return makeCase(id,depth);
  const c={...specs[id],rev:'ACRYLIC-01 / through-slot R1'};
  const parts=data.parts.filter(p=>!p.depth || p.depth===depth).map(p=>{
    const {type,profile,move}=p;
    const geo=geometry(data.geometries[p.ref],p);
    const {min,max}=geo.boundingBox;
    const rail=['rail','pcb','spacer'].includes(type)||p.id.includes('rail-');
    const stand=['feet','foot'].includes(type);
    const layer=p.depth?'lid':stand?'base':rail?'rail':'body';
    const lip=type==='lip'||p.ref.startsWith('guide');
    const tag=profile?(lip?'guide':'sheet'):stand||['rail','pcb'].includes(type)?type:'hardware';
    const name=profile?.title || (type==='lipBolt'?'ヘリ固定 M5 · 軸':p.title+' · '+p.id);
    return {id:p.id,type,profile,geo,name,layer,lip,tag,move,mat:materials[type]||'glass',
      bounds:[min.toArray(),max.toArray()]};
  });
  const sheets=parts.filter(p=>p.profile);
  const railEnd=Math.max(...parts.filter(p=>['rail','pcb'].includes(p.type)).map(p=>p.bounds[1][1]));
  const extents=[0,1,2].map(i=>Math.max(...sheets.map(p=>p.bounds[1][i]))-Math.min(...sheets.map(p=>p.bounds[0][i])));
  return {parts,sheets,c,depth,roof:c.p+depth,railEnd,extents};
}

export function inspection(kit,kind) {
  const floor=kit.c.ten?'floor-front':'floor';
  const body=['foot','edge','floor'].includes(kind);
  const find=key=>kit.sheets.find(p=>p.id===(body?'body':'lid'+kit.depth)+'-'+key);
  const from=find(kind==='floor'?floor:kind==='side'?'roof':'front');
  const to=find(kind==='foot'?floor:kind==='roof'?'roof':'right');
  const tabs=from.profile.tabs.filter(t=>t.to===to.id).map(t=>new T.Box3(
    new T.Vector3(...t.box[0]),new T.Vector3(...t.box[1])));
  const points=tabs.map(t=>t.getCenter(new T.Vector3())).sort((a,b)=>b.x-a.x||a.y-b.y||b.z-a.z);
  const center=points[0].clone();
  if (kind==='corner'&&points.length===2) center.lerp(points[1],.5);
  center.setComponent(to.profile.axis,to.profile.center);
  const pull=new T.Vector3(...(kind==='foot'?[0,0,1]:kind==='roof'?[0,0,-1]:[-1,0,0]));
  const length=Math.max(...tabs[0].getSize(new T.Vector3()).toArray());
  const view={foot:[.4,-1,1.46],roof:[.39,-1,1.48],side:[1,-.64,.6],
    edge:[1,-.74,.5],corner:[1,-.74,.5],floor:[1,-.64,-.54]}[kind];
  return {from,to,tabs,center,pull,length,view};
}
