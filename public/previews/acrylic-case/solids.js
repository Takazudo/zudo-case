// Planar profiles and auxiliary hardware. All dimensions are in millimetres.
import * as T from '../viewer/shared/vendor/three.module.js';
export const signs=[-1,1], zero=[0,0,0], sum=(a,b)=>a.map((v,i)=>v+b[i]), mul=(a,k)=>a.map(v=>v*k);
export const face=(axis,w,u,v)=>axis===0?[w,u,v]:axis===1?[u,w,v]:[u,v,w];
export const delta=(ax,q)=>face(ax,q,0,0);
export const rect=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
export function disc(x,y,r,n=32,a=0){
 return Array.from({length:n},(_,i)=>[x+r*Math.cos(a+2*Math.PI*i/n),y+r*Math.sin(a+2*Math.PI*i/n)]);
}
export function slot(u,v,d=5.5,l=10.5,vert=false){
 const r=d/2, b=(l-d)/2,vs=[];
 for(let s of [1,-1]) for(let i=0;i<=12;i++){
    const a=(i/12-.5)*Math.PI,p=s*(b+r*Math.cos(a)),q=s*r*Math.sin(a);
    vs.push([u+(vert?q:p),v+(vert?p:q)]);
 }
 return vs;
}
export function roundRect(x0,y0,x1,y1,r=1.3){
 const pts=[];
 for(let [i,[u,v]] of [[x1-r,y0+r],[x1-r,y1-r],[x0+r,y1-r],[x0+r,y0+r]].entries()){
   for(let j=0;j<=4;j++){const a=(i-1+j/4)*Math.PI/2; pts.push([u+Math.cos(a)*r,v+Math.sin(a)*r]);}
 }
 return pts;
}
export function clean(loop){
 const eq=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<1e-5;
 return loop.filter((p,i)=>!eq(p,loop[(i+1)%loop.length]));
}
export function prism(ax,mid,t,loop,holes=[],bevel=0){
 const vs=line=>clean(line).map(([x,y])=>new T.Vector2(x,y));
 const shape=new T.Shape(vs(loop));
 for(let h of holes) shape.holes.push(new T.Path(vs(h)));
 const g=new T.ExtrudeGeometry(shape,{depth:t-2*bevel,steps:1,bevelEnabled:!!bevel,bevelSegments:2,bevelThickness:bevel,bevelSize:bevel,curveSegments:12});
 g.translate(0,0,-t/2+bevel);
 if(ax===1) g.rotateX(Math.PI/2);
 if(ax===0) g.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(0,1,0),new T.Vector3(0,0,1),new T.Vector3(1,0,0)));
 g.translate(...delta(ax,mid));
 return g;
}
export function block(x0,x1,y0,y1,z0,z1,b=0){
 const a=[x0,y0,z0],d=[x1,y1,z1];
 const [x,y,z]=a.map((p,i)=>Math.abs(p-d[i]));
 if(!b) return new T.BoxGeometry(x,y,z).translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2);
 const u=Math.min(x0,x1),v=Math.min(y0,y1);
 return prism(2,(z0+z1)/2,z,roundRect(u+b,v+b,u+x-b,v+y-b,Math.min(b*2,x/2-b-.01,y/2-b-.01)),[],b);
}
// Profiles are generated in the cutting plane. Each interval substitutes one edge segment.
export function line(a,b,v,cuts=[],inv=false){
 const points=[[a,v]];
 for(const [l,r,q] of cuts.slice().sort((p,q)=>p[0]-q[0])){
   if(l<a-.001||r>b+.001||l>=r||l<points.at(-1)[0]-.0001) throw Error('Outside planar edge '+JSON.stringify({a,b,v,l,r,q}));
   points.push([l,v],[l,q],[r,q],[r,v]);
 }
 points.push([b,v]);return inv?points.map(([u,z])=>[z,u]):points;
}
export function frame(x0,y0,x1,y1,b=[],r=[],t=[],l=[]){
 return clean([...line(x0,x1,y0,b),...line(y0,y1,x1,r,true),...line(x0,x1,y1,t).reverse(),...line(y0,y1,x0,l,true).reverse()]);
}
export const tabs=(centers,width,level,extra=0)=>centers.map(u=>[u-width/2-extra,u+width/2+extra,level]);
export const both=a=>[-a,a];
export function buildKit(c,depth){
 const kit={c,depth,roof:c.p+depth,parts:[],sheets:[]};
 function put(geo,mat,action){
   geo.computeBoundingBox();
   const box=geo.boundingBox, bounds=[box.min.toArray(),box.max.toArray()];
   if(!bounds.flat().every(Number.isFinite)) throw Error('Bad solid '+action.name);
   const o={mat,geo,bounds,move:zero,layer:'body',tag:'hardware',...action};
   kit.parts.push(o);return o;
 }
 function board(ax,mid,outer,holes,action){
   const p=put(prism(ax,mid,5,outer,holes),'glass',action);
   p.profile={axis:ax,mid,t:5,outer:clean(outer),holes};
   kit.sheets.push(p); return p;
 }
 function hardware(geo,mat,zone,move,name){return put(geo,mat,{layer:zone,move,name});}
 function fixing(ax,s,u,v,at,inset,zone,move,opt={}){
   // 'at' is the unsigned outside surface along the outward normal, 'inset' the unsigned inside bearing plane.
   const {m=5,od=15,reverse=false,nut=true,extra=0,lip=false}=opt;
   const D=m/5,nutH=4.6*D,washer=1,head=2.45*D;
   const detail=lip?'ヘリ固定 M5':'締結 M5';
   const off=delta(ax,s),outerMove=sum(move,mul(off,13+extra)),innerMove=lip?sum(move,mul(off,-29)):move;
   function make(a,b,outline,voids,mat,mm,label){
     const g=prism(ax,s*(a+b)/2,Math.abs(b-a),outline,voids);
     return put(g,mat,{name:detail+' · '+label,tag:'hardware',layer:zone,move:mm,lip});
   }
   const ring=(r,n=28)=>disc(u,v,r,n);
   function bolt(w,d,mm){
     const hex=disc(u,v,1.82*D,6,Math.PI/6);
     make(w,w+d*head,ring(4.65*D),[hex],'alloy',mm,'六角穴付き頭');
     make(w+d*.08,w+d*.32,hex,[],'recess',mm,'六角穴');
     make(w+d*head,w+d*(head+.24),ring(3.98*D),[hex],'satin',mm,'座面');
   }
   function hexnut(w,d,mm){
     make(w,w+d*nutH,disc(u,v,4.62*D,6,Math.PI/6),[ring(m/2+.04)],'alloy',mm,'六角ナット');
     if(!lip) make(w+d*nutH,w+d*(nutH+.68),ring(3.75),[ring(2.55)],'satin',mm,'ロックリング');
   }
   make(at,at+washer,ring(od/2),[ring(m/2+.18)],'washer',outerMove,'外座金');
   const hi=at+washer, lo=inset;
   make(reverse?lo:lo-(nut?nutH+.86:0),reverse?hi+nutH+.86:hi,ring(m/2),[],'satin',reverse?innerMove:outerMove,'軸');
   if(reverse){hexnut(hi,1,outerMove);bolt(lo,-1,innerMove);}
   else {bolt(hi,1,outerMove);if(nut) hexnut(lo,-1,innerMove);}
 }
 function angle(ax,s,u,w,h,signZ,station,spacing,zone,move){
   // Origin at the outer bend. Spacers keep the original clamp axes independent of panel thickness.
   const wall=w-spacing, z=h+spacing*signZ, zc=z+station*signZ, fc=(wall-station)*s;
   const [l,r]=[z,z+signZ*20].sort((a,b)=>a-b);
   const wallG=prism(ax,s*(wall-1),2,rect(u-8,l,u+8,r),[disc(u,zc,2.75)]);
   const x0=ax===0?s*(wall-20):u-8,y0=ax===0?u-8:s*(wall-20);
   const x1=ax===0?s*(wall-2):u+8,y1=ax===0?u+8:s*(wall-2);
   const bx=ax===0?fc:u,by=ax===0?u:fc;
   const baseG=prism(2,z+signZ,2,rect(x0,y0,x1,y1),[disc(bx,by,2.75)]);
   for(let g of [wallG,baseG])hardware(g,'satin',zone,move,'L金具 20 × 20 × 16');
   if(spacing){
     hardware(prism(ax,s*(w-spacing/2),spacing,disc(u,zc,6.7),[disc(u,zc,2.8)]),'washer',zone,move,'内座金');
     hardware(prism(2,h+signZ*spacing/2,spacing,disc(bx,by,6.7),[disc(bx,by,2.8)]),'washer',zone,move,'内座金');
   }
   return {zc,fc,bx,by,wall,z};
 }
 return Object.assign(kit,{put,board,hardware,angle,fixing});
}
