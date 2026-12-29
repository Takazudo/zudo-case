import assert from 'node:assert/strict';
import {C,M,across,assembly,local,box,round,bounds,middle,size,meshPoints,fromPoints,triangles,dims,skinMm} from './geometry.mjs';
import {rect} from '../../../public/previews/acrylic-case/solids.js';

const sum=(a,k)=>a.reduce((s,p)=>s+p[k],0);
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const tol=.00005;
const overlap=(a,b)=>a[0].every((x,i)=>Math.min(a[1][i],b[1][i])-Math.max(x,b[0][i])>tol);
const center2=(p,a)=>middle(p.bounds).filter((_,i)=>i!==a);
const area=path=>C.nonZero([path]);
const region=({outer,holes})=>C.evenOdd([outer,...holes]);
const volume=(a,b)=>{
  const common=a.intersect(b);
  const v=common.volume();
  assert.equal(common.status(),'NoError');
  common.delete();
  return v;
};
export function source(k){
  return k.parts.map((p,i)=>({...p,id:'source-'+i,role:p.profile?'sheet':p.tag==='pa'?'guard':p.tag==='rails'?'rail':p.tag==='stand'?'base':'hardware',
    points:meshPoints(p.geo),sourceIndex:i}));
}
function asSolid(p){
  if(!p.m)p.m=fromPoints(p.points);
  return p.m;
}
export function replace(k,original,frames,tabs){
  const moved=new Set();
  const next=original.filter(p=>p.role!=='guard').map(p=>{
    if(p.role!=='hardware')return p;
    const t=tabs.find(({axis,s,center,layer})=>layer===p.layer&&dist(center,center2(p,axis))<tol&&
      p.bounds.some(b=>s*b[axis]>(axis?k.c.y:k.c.x)+2.99));
    if(!t)return p;
    const {axis,s}=t,r=axis?k.c.y:k.c.x;
    const points=p.points.map(pt=>pt.map((q,i)=>i===axis&&s*q>r+2.99?q-s*(3-skinMm):q));
    if(p.name.endsWith('外座金'))moved.add(t.index);
    return {...p,points,bounds:bounds(points),m:null,changed:true};
  });
  assert.equal(moved.size,tabs.length);
  for(const f of frames){
    const {world:m,id,layer,move}=f;
    const {min,max}=m.boundingBox();
    next.push({id,layer,role:'guard',mat:'fdm',name:id,move,points:triangles(m),m,bounds:[min,max],changed:true});
  }
  return next;
}
export function panel(id,layer,face,panelAreaMm2,coveredMm2){
  return {id,layer,face,panelAreaMm2:round(panelAreaMm2),coveredMm2:round(coveredMm2),
    visiblePct:round(100*(1-coveredMm2/panelAreaMm2))};
}
export function summary(panels,guardCount,holeCount,screwCount,candidates=[]){
  const walls=panels.filter(p=>p.layer==='body'&&['left','right','front','rear'].includes(p.face));
  assert.equal(walls.length,4);
  const visible=ps=>round((1-sum(ps,'coveredMm2')/sum(ps,'panelAreaMm2'))*100);
  return {panels,bodyVisiblePct:visible(walls),visiblePct:visible(panels),guardCount,holeCount,screwCount,candidates};
}
export function metrics(parts,count,holes){
  const panels=parts.filter(p=>p.profile).map(p=>{
    const {axis,mid}=p.profile,sign=Math.sign(mid),face=p.tag==='sheet'?dims(p).face:p.tag;
    // Only geometry in front of the panel counts. Project the outward clipped solids as a union.
    const outward=axis===2?(p.tag==='floor'?-1:1):sign,w=mid*outward+2.5;
    const lo=[-500,-500,-500],hi=[500,500,500];
    if(outward>0)lo[axis]=w;else hi[axis]=-w;
    const clip=box(lo[0],hi[0],lo[1],hi[1],lo[2],hi[2]);
    const covers=parts.filter(q=>q.role==='guard'&&q.layer===p.layer&&overlap([lo,hi],q.bounds))
      .map(q=>across(asSolid(q).intersect(clip),axis).project());
    const plate=region(p.profile);
    const covered=covers.length?plate.intersect(C.union(covers)).area():0;
    return {...panel(p.name,p.layer,face,plate.area(),covered),node:p.id};
  });
  const result=summary(panels,count,holes.filter(h=>h.purpose!=='vent').length,
    parts.filter(p=>p.name.endsWith(' · 軸')||p.name==='レール端軸').length,
    holes.filter(h=>h.purpose==='guard-only').map(h=>h.id));
  result.guardHoleCount=holes.filter(h=>h.tab!==null).length;
  result.guardBoundsMm=count?bounds(parts.filter(p=>p.role==='guard').flatMap(p=>p.bounds)).map(r=>r.map(round)):null;
  return result;
}
export function ledger(parts,tabs){
  return parts.filter(p=>p.profile).flatMap(p=>p.profile.holes.map((loop,i)=>{
    const {axis,mid}=p.profile,center=middle(bounds(loop)),wh=size(bounds(loop));
    const match=q=>q.layer===p.layer&&q.bounds[0][axis]<mid&&mid<q.bounds[1][axis]&&dist(center,center2(q,axis))<tol;
    const shaft=parts.find(q=>q.name.endsWith(' · 軸')&&match(q));
    const t=tabs.find(t=>t.axis===axis&&t.layer===p.layer&&t.s*mid>0&&dist(center,t.center)<tol);
    const rail=p.layer==='body'&&axis===0&&parts.some(q=>q.name.startsWith('レールスペーサー')&&
      middle(q.bounds)[0]*mid>0&&dist(center,center2(q,axis))<tol);
    const purpose=wh[0]<4?'vent':p.lip||shaft?.lip?'locator':rail?(t?'shared-rail':'rail'):!t||wh[1]>6?'structural':'guard-only';
    if(purpose!=='vent')assert(shaft,JSON.stringify([p.name,center]));
    return {id:p.id+'-'+i,purpose,centerMm:center.map(round),sizeMm:wh.map(round),axis,shaft:shaft?.id??null,
      tab:t?.index??null,tabOpeningMm:t?.slotMm??null,adjustmentMm:wh[1]>6&&t?round((t.slotMm[1]-t.slotMm[0])/2):0};
  }));
}
// Every new pair, including moved bearing surfaces. Retained approximations are tracked separately.
export function interference(parts,baseline=false){
  let pairs=0,booleans=0;
  const contacts=[];
  for(const [i,p] of parts.entries())for(const q of parts.slice(i+1)){
    if(baseline?(p.role==='guard'||q.role==='guard'):(!p.changed&&!q.changed))continue;
    pairs++;
    if(!overlap(p.bounds,q.bounds))continue;
    booleans++;
    const v=volume(asSolid(p),asSolid(q));
    if(v>.0001)contacts.push([p.id,q.id,p.name,q.name,round(v)]);
  }
  return {pairs,booleans,contacts};
}
export function tabsAudit(k,frames,after){
  let maxDelta=0,maxAxis=0,minBearing=Infinity,tools=0;
  for(const f of frames){
    const cut=f.unit.slice(.72);
    for(const t of f.tabs){
      const exact=area(t.outer).subtract(area(t.hole));
      const delta=exact.subtract(cut).area()+area(t.hole).intersect(cut).area();
      maxDelta=Math.max(delta,maxDelta);
      const [u,z]=t.center;
      const washer=after.find(p=>p.name?.endsWith('外座金')&&p.layer===f.layer&&
        f.s*middle(p.bounds)[f.axis]>f.r&&dist(center2(p,f.axis),t.center)<tol);
      assert(washer);
      maxAxis=Math.max(maxAxis,dist(center2(washer,f.axis),t.center));
      const seat=local(asSolid(washer),f);
      const bearing=seat.project();
      const land=bearing.subtract(area(t.hole));
      assert(land.subtract(cut).area()<.0001);
      minBearing=Math.min(minBearing,cut.intersect(bearing).area()/bearing.area());
      // Socket OD 12, 35 mm approach from outside up to the washer face.
      const tool=assembly(M.cylinder(35,6,6,48).translate(u,z,-36),f);
      const {min,max}=tool.boundingBox();
      for(const q of after){
        if(!overlap([min,max],q.bounds)||q.layer===f.layer&&q.role==='hardware'&&dist(center2(q,f.axis),t.center)<tol)continue;
        assert(volume(tool,asSolid(q))<.0001,'tool '+q.id);
      }
      tools++;
    }
  }
  assert(maxDelta<.0001&&minBearing>0,JSON.stringify({maxDelta,minBearing}));
  return {tools,toolDiameterMm:12,approachMm:35,maxTabLossOrFillMm2:round(maxDelta),maxWasherOffsetMm:round(maxAxis),minBearingFraction:round(minBearing)};
}
export function coverage(k,frames){
  const {x,y,z,ten}=k.c;
  const edge=area(rect(-x,-y,x,y)).subtract(area(rect(5-x,5-y,x-5,y-5)));
  const ranges=[['body',z-1,z,-y,y],['lid',z,z+1,-y,y],['lid',k.roof+5,k.roof+6.2,-y,y],
    ...(ten?[['body',31.3,32.5,-y,-.2],['body',-4.7,-3.5,.2,y]]:[['body',-4.7,-3.5,-y,y]])];
  return ranges.map(([layer,b,t,lo,hi])=>{
    const target=edge.intersect(area(rect(-x,lo,x,hi)));
    const window=box(-x,x,lo,hi,b,t);
    const projection=C.union(frames.filter(f=>f.layer===layer).map(f=>f.world.intersect(window).project()));
    const loss=target.subtract(projection).area();
    assert(loss<.00001,'uncovered '+[layer,b,t,loss]);
    // Sample both rebate levels and the corner/centre lines across all four walls.
    const cuts=[];
    for(const axis of [0,1]){
      const positions=axis?[lo+2.5,(lo+hi)/2,hi-2.5]:[-x+2.5,0,x-2.5];
      for(const u of positions){
        const strip=area(axis?rect(-x,u-.01,x,u+.01):rect(u-.01,lo,u+.01,hi));
        const band=target.intersect(strip);
        const loss=band.subtract(projection).area();
        assert(band.area()>0&&loss<.000001);
        cuts.push({axis,positionMm:round(u),targetMm2:round(band.area()),uncoveredMm2:round(loss)});
      }
    }
    return {layer,zMm:[b,t].map(round),yMm:[lo,hi],targetMm2:round(target.area()),uncoveredMm2:round(loss),sections:cuts};
  });
}

// Remove the peripheral fasteners first. End walls of the lid and their guides travel together.
// At the bench the wall can lift 3 mm under the 5 mm roof recess, then pass the guide.
export function paths(k,after,frames){
  let checks=0;
  const sample=(solid,vector,others)=>{
    const m=solid.translate(vector);
    const {min,max}=m.boundingBox();
    for(const q of others){
      if(!overlap([min,max],q.bounds))continue;
      const v=volume(m,asSolid(q));
      assert(v<.0001,JSON.stringify(['motion',vector,q.id,v]));
      checks++;
    }
  };
  const body=after.filter(p=>p.layer!=='lid');
  const lift=[.2,1,3,5.5,8,20,60];
  for(const p of after.filter(p=>p.layer==='lid')){
    if(p.bounds[0][2]>=k.c.p+4)continue;
    for(const dz of lift)sample(asSolid(p),[0,0,dz],body);
  }
  for(const f of frames){
    const end=f.layer==='lid'&&f.axis===1;
    const wall=after.find(p=>p.layer===f.layer&&p.tag==='sheet'&&dims(p).face===f.face);
    const others=after.filter(q=>q.layer===f.layer&&(
      q.role==='sheet'&&(!end||q!==wall)||q.role==='guard'&&q.id!==f.id&&f.axis===1&&!q.move[1]));
    const out=[.3,2,4,6,12];
    for(const d of out){
      const v=f.move.map(x=>Math.sign(x)*d);
      sample(f.world,v,others);
      if(end)sample(asSolid(wall),v,others);
    }
    if(end)for(const d of [0,1,3,6,12]){
      const offset=f.move.map(x=>-Math.sign(x)*d);offset[2]=3;
      sample(asSolid(wall),offset,[after.find(p=>p.id===f.id)]);
    }
  }
  return {checks,liftMm:lift,outwardMm:[.3,2,4,6,12],benchLiftMm:3,guideClearanceMm:.65,seatZMm:k.c.z,engagementMm:5.5};
}
