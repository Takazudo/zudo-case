import * as T from '../viewer/shared/vendor/three.module.js';
import {stock} from './data.js';
import {signs,zero,rect,roundRect,disc,frame,tabs,both,prism,block} from './solids.js';
// Retain the furniture independently of wall thickness.
// 40 and 60 use the original two meshes at native scale.
const profile84=[[-5,10.5],[-1.8,10.5],[-1.8,8.95],[-2.7,8.95],[-2.7,6.65],[-1.8,6.65],[-1.8,5.35],[1.8,5.35],[1.8,6.65],[2.7,6.65],[2.7,8.95],[1.8,8.95],[1.8,10.5],[3.3,10.5],[3.3,13.8],[4.55,13.8],[5,13.35],[5,3.75],[4.5,3.3],[2.5,3.3],[2.5,-5.4],[.8,-5.4],[.8,-15],[2.5,-15],[2.5,-16.8],[-5,-16.8],[-5,-13.5],[-3.25,-13.5],[-3.25,-15],[-1.5,-15],[-1.5,-5.4],[-3.25,-5.4],[-3.25,-7],[-5,-7]];
function sourceRail(hp,y,z,s){
 const src=stock[hp],p=src.v,vs=new Float32Array(src.i.length*3);
 src.i.forEach((i,j)=>{
   vs[3*j]=s*(p[3*i+2]-(hp===40?102:152.5));
   vs[3*j+1]=y+s*(p[3*i+1]-6.75358581543);
   vs[3*j+2]=z+14.93056488037-p[3*i];
 });
 const g=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(vs,3));g.computeVertexNormals();return g;
}
export function fitRails(k){
 const c=k.c,L={40:204,60:305,84:432}[c.hp],gie=c.hp===84;
 const zz=c.ten?c.p-2-12.93:c.short?74.46968:59.50498+(c.frame?(gie?15:0):3.5);
 const stations=c.ten?[-130.834,-8.2982,8.2982,130.834]:c.short?[-61.267932,61.267906]:[-151.34393,-28.84339,-16.84737,105.65320,117.68448,151.34393];
 const working=(geo,mat,name,move=[0,0,22])=>k.put(geo,mat,{name,move,layer:'rail',tag:'rails'});
 for(let i=0;i<stations.length;i++){
   const y=stations[i],s=i%2?1:-1;
   if(gie){
     const prof=prism(0,0,L,profile84.map(([v,h])=>[y+s*v,zz+h]),[disc(y,zz,2.25)]);
     working(prof,'rail','Gie-Tec 84HP · 432 mm');
     const holes=Array.from({length:84},(_,i)=>disc((i-41.5)*5.08,y,1.5,12));
     working(prism(2,zz+7.9,2,rect(-213.35,y-2.5,213.35,y+2.5),holes),'strip','M3 ストリップ · 84穴');
   }else{
     working(sourceRail(c.hp,y,zz,s),'rail',c.ten&&Math.abs(y)<20?'60HP · 中央ダブル（近似）':'nuts-v2 · '+L+' mm');
   }
   for(const dir of signs){
     const move=[dir*11,0,22];
     working(prism(0,dir*(L/2+3.9),1.4,disc(y,zz,4.5),[disc(y,zz,1.65,6)]),'satin','レール端ねじ',move);
     working(prism(0,dir*(L/2+1.65),3.3,disc(y,zz,2.5)),'recess','レール端軸',move);
   }
 }
 if(c.ten)working(block(-L/2,L/2,-2.465,2.465,zz+5,zz+13,.12),'rail','中央連結（近似）');
 const hh=c.ten?136.667:c.short?67.26593:157.3;
 for(let s of signs){
   let move=[s*11,0,22];
   for(let [lo,hi] of (c.ten?[[-hh,-1.25],[1.25,hh]]:[[-hh,hh]])){
     const pos=stations.filter(y=>y>lo&&y<hi);
     const boardZ=gie?zz+10.55:zz+15.03;
     const pins=c.axes.filter(([u])=>u>lo&&u<hi);
     const pcb=roundRect(lo,boardZ-30,hi,boardZ,1.45);
     working(prism(0,s*(L/2+2.4),1.6,pcb,[...pins.map(([u,v])=>disc(u,v,2.75)),...pos.map(y=>disc(y,zz,2.75))]),'pcb','Fixer · 1.6 mm',move);
     // Relieve the padder around the head of each case screw.
     const gaps=pins.map(([u])=>[u-5.05,u+5.05,Math.min(boardZ-3,c.axes[0][1]+5.15)]);
     const pad=frame(lo,boardZ-30,hi,boardZ,gaps);
     working(prism(0,s*(L/2+.8),1.6,pad,pos.map(y=>disc(y,zz,2.75))),'pcb','Padder · 1.6 mm',move);
   }
 }
 k.railEnd=hh;
}
export function baseParts(k){
 const {c}=k;
 if(!c.ten){
   for(let a of signs)for(let b of signs){
     const x=a*(c.x-20),y=b*(c.y-20);
     const low=c.frame?-9.5:-4.5;
     if(!c.frame) k.put(block(x-13,x+13,y-13,y+13,-4.5,0,.32),'pa',{layer:'base',tag:'stand',move:[0,0,-50],name:'別体脚座 26 mm角'});
     else k.put(block(x-10,x+10,y-10,y+10,low,-3.5,.32),'pa',{layer:'base',tag:'stand',move:[0,0,-50],name:'PA12 脚座'});
     k.put(prism(2,low-1.5,3,disc(x,y,6)),'washer',{layer:'base',tag:'stand',move:[0,0,-55],name:'ゴム脚（仮）'});
   }
   return;
 }
 const h=c.frame?-3.5:0;
 const leg=[[-132,23.436369],[-132,36],[-.15,36],[-.15,0],[132,0],[132,-39.914474]].map(([a,b])=>[a,b+h]);
 const points=[-88.25418,88.25418];
 for(let u of points){
   const shape=[...leg.slice(0,5),[132,h-9.906],[100.213,h-9.906],[100.213,h-15.106],[132,h-15.106],leg[5]];
   // The front slot spans the step edge. Keep it open towards the rear.
   shape.splice(3,0,[-.15,h+26.112],[-30.132,h+26.112],[-30.132,h+20.912],[-.15,h+20.912]);
   k.put(prism(0,u,30,shape),'stand',{layer:'base',tag:'stand',move:[Math.sign(u)*14,0,-76],name:'10BOX · 着脱スタンド'});
 }
 for(let [a,q] of [[-60,21.012],[70.345,-15.006]]){
   const profile=frame(-133.24518,a,133.24518,a+60,tabs(points,30.3,a+30.01764));
   k.put(prism(2,h+q+2.5,5,profile),'stand',{layer:'base',tag:'stand',move:[0,-17,-76],name:'スタンド連結板'});
 }
}
