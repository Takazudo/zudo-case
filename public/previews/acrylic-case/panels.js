import {signs,zero,delta,face,sum,mul,rect,roundRect,disc,slot,line,frame,tabs,both,prism,block,buildKit} from './solids.js';
import {fitRails,baseParts} from './rail.js';
import {specs} from './data.js';
const e=.15;
const faceName=(a,s)=>a===0?(s<0?'左板':'右板'):(s<0?'前板':'後板');
const roofSlots=(r)=>r>210?[-.73*r,-.37*r,0,.37*r,.73*r]:r>140?[-.66*r,-.21*r,.21*r,.66*r]:r>95?[-.60*r,0,.60*r]:[-.46*r,.46*r];
const floorX=(c)=>c.ten?[-106,0,106]:[-73,0,73];
const floorY=(c)=>c.ten?[-116,-47,47,116]:[-133,-67,0,67,133];
const hand=(c)=>c.ten?64:43;
const yhand=c=>c.ten?38:34;
function cornerTabs(c,s,cap,Z){
 let lo=cap?c.z:(c.ten&&s<0?36:0)+5,hi=cap?Z:c.z;
 const n=hi-lo>49?2:1;
 const w=n===1?14:12;
 return [n===1?[(lo+hi)/2]:[lo+(hi-lo)*.29,hi-(hi-lo)*.29],w];
}
function skins(c,cap,ax,s,x,y,roof){
 const bottom=c.ten&&s<0?36:0, top=cap?roof-e:c.z;
 if(ax===1){
   const [cc,b]=cornerTabs(c,s,cap,roof);
   const lower=cap?c.z:bottom+5+e;
   return frame(-x+5+e,lower,x-5-e,top,
     cap?[]:tabs(floorX(c),hand(c),bottom+e),tabs(cc,b,x-e),
     cap?tabs(roofSlots(x),26,roof+5-e):[],tabs(cc,b,-x+e));
 }
 const [a,ha]=cornerTabs(c,-1,cap,roof), [b,hb]=cornerTabs(c,1,cap,roof);
 const v0=cap?c.z:(c.ten?36:0)+5+e,v1=cap?c.z:5+e;
 const endA=line(v0,top,-y,tabs(a,ha,-y+5+e,e),true).reverse();
 const endB=line(v1,top, y,tabs(b,hb, y-5-e,e),true);
 const topSide=line(-y,y,top,cap?tabs(roofSlots(y),26,roof+5-e):[]).reverse();
 let lower;
 if(cap) lower=line(-y,y,v0);
 else if(c.ten){
   lower=[...line(-y,0,v0,tabs(floorY(c).filter(q=>q<0),yhand(c),36+e)),
          ...line(0,y,v1,tabs(floorY(c).filter(q=>q>0),yhand(c),e))];
 }else lower=line(-y,y,v0,tabs(floorY(c),yhand(c),e));
 return [...lower,...endB,...topSide,...endA];
}
function rim(k,cap,ax,s,lo,hi,z0,z1,r,offset){
 const zone=cap?'lid':'body', prefix=cap?'蓋':'本体';
 const drift=delta(ax,s*(cap?72:78)),name=prefix+' · PA12 '+faceName(ax,s)+'ガード';
 const cover=(geo,m=drift)=>k.put(geo,'pa',{name,tag:'pa',move:m,layer:zone});
 const c=k.c,N=hi-lo;
 function slab(u0,u1,w0,w1,h0,h1,m=drift,bev=.18){
   const [a,b]=[s*w0,s*w1].sort((a,b)=>a-b);
   cover(ax===0?block(a,b,u0,u1,h0,h1,bev):block(u0,u1,a,b,h0,h1,bev),m);
 }
 // 3 mm exterior lips, 1 mm seating surfaces, split spans on long sides.
 const split=N>390?3:N>210?2:1;
 for(let i=0;i<split;i++){
   const a=lo+N*i/split+.12,b=lo+N*(i+1)/split-.12;
   const low=cap?z0:z0-3,high=cap?z1+2.4:z1;
   const md=sum(drift,[0,0,cap?3:0]);
   slab(a,b,r,r+3,low,cap?low+6:low+14,md);
   slab(a,b,r-5,r,low,cap?low+1:z0,md,.08);
   slab(a,b,r,r+3,cap?high-7.4:high-6,high,md);
   slab(a,b,r-5,r,cap?z1:high-1,high,md,.09);
 }
 // Full-height corner guards. Step returns cover both lower edge heights.
 if(lo+offset<.01)slab(lo,lo+8,r,r+3,cap?z0+6:z0+11,cap?z1-5:z1-6);
 if(hi-offset>-.01)slab(hi-8,hi,r,r+3,cap?z0+6:z0+11,cap?z1-5:z1-6);
}
function guardTab(k,ax,s,u,z,r,lower,edge,cap,slotted=true){
 const w=lower?10:9.7;
 const z0=lower?edge:z-9.1,z1=lower?z+8.65:edge;
 const loop=roundRect(u-w,z0,u+w,z1,2);
 const hole=slotted?slot(u,z,5.55,8.5,true):disc(u,z,2.8);
 k.put(prism(ax,s*(r+1.5),3,loop,[hole]),'pa',{name:'PA12 · ねじ受け',tag:'pa',layer:cap?'lid':'body',move:delta(ax,s*(cap?72:78))});
}
function lip(k,s,Y,joint){
 const {x,z}=k.c, ex=x-5-.6,u=x*.395,v=z+16;
 const holes=both(u).map(t=>disc(t,v,2.75));
 const notches=tabs(both(joint),24,z+16.2);
 // A separate 5 mm plate. There is no boss on either side of a wall.
 const outline=frame(-ex,z-5.5,ex,z+22,[],[],notches);
 k.board(1,s*(Y-7.5),outline,holes,{name:(s<0?'前':'後')+' · 内ヘリ',layer:'lid',tag:'guide',move:[0,s*18,-13],lip:true});
 for(let t of both(u))k.fixing(1,s,t,v,Y,Y-10,'lid',[0,s*54,0],{m:5,od:12,lip:true,extra:14});
 k.lipAxis=u;
 return holes;
}
function guardLip(k,s,Y){
 const {x,z}=k.c;
 for(let u of both(x*.52)){
   k.put(block(u-23,u+23,s*(Y-5.65),s*(Y-8.85),z-5.5,z+3,.25),'pa',
    {name:'蓋 · PA12位置決め片',layer:'lid',tag:'pa',move:[0,s*72,3],lip:true});
   k.put(block(u-23,u+23,s*(Y-5.65),s*(Y-4),z,z+1,.09),'pa',
    {name:'蓋 · PA12位置決め片の根元',layer:'lid',tag:'pa',move:[0,s*72,3],lip:true});
 }
 k.lipAxis=x*.52;
}
function walls(k,cap){
 const c=k.c,{ten,frame:pa,z}=c,roof=k.roof,X=c.x,Y=c.y-(!pa&&cap?.6:0),zone=cap?'lid':'body';
 const flatHoles=[],seat=pa?-3.5:0,ht=pa?1.5:5;
 for(let ax of [0,1])for(let s of signs){
   const side=ax===0,span=side?Y:X,W=side?X:Y;
   const wallMove=delta(ax,s*(cap?48:55));
   const holes=[],btm=ten&&!side&&s<0?36:0,lo=cap?z+(pa?1:0):ht+btm+(pa?1:e);
   const hi=cap?roof-(pa?1:e):z-(pa?1:0);
   let path;
   if(pa){
     const a=side?0:6;
     path=(!cap&&ten&&side)?[[-span,lo+36],[0,lo+36],[0,lo],[span,lo],[span,hi],[-span,hi]]:rect(-span+a,lo,span-a,hi);
     const len=span+(side?3:0);
     if(!cap&&ten&&side){
       rim(k,false,ax,s,-len,-.1,seat+36,z,W,len);
       rim(k,false,ax,s,.1,len,seat,z,W,len);
       k.put(block(s*W,s*(W+3),-.1,7.9,seat+11,seat+47,.25),'pa',{name:'PA12 · 段差の縁',layer:zone,tag:'pa',move:delta(ax,s*78)});
     }else rim(k,cap,ax,s,-len,len,cap?z:seat+btm,cap?roof+5:z,W,len);
   }else path=skins(c,cap,ax,s,X,Y,roof);
   const joints=cap?
       both(side?(ten?63.5:(span-1)/2):X-55).map(u=>[u,roof]):
       side?c.side.map(([u,base])=>[u,base-(pa?1:ten?.5:1)]):pa?both(c.j).map(u=>[u,ht+btm]):[];
   for(let [u,h] of joints){
     const ba=cap||(!pa&&ten)?10:12.2;
     const gap=cap?.65:!pa&&ten?.5:1;
     const m=face(ax,s*22,0,cap?8:-10);
     const {zc,bx,by,wall,z:fl}=k.angle(ax,s,u,W-5,h,cap?-1:1,ba,gap,zone,m);
     const len=pa&&!cap?8.5:10.5;
     holes.push(slot(u,zc,5.5,len,true));flatHoles.push([bx,by,slot(bx,by,5.5,len,!side)]);
     if(pa)guardTab(k,ax,s,u,zc,W,!cap,cap?roof+1:h-5,cap);
     k.fixing(ax,s,u,zc,W+(pa?3:0),wall-2,zone,wallMove);
     k.fixing(2,cap?1:-1,bx,by,cap?roof+5:5-h,cap?fl-2:-fl-2,zone,[0,0,cap?44:-40]);
   }
   if(!cap){
     if(side){
       for(let [u,h] of c.axes){
         const shared=pa&&!ten&&!c.short&&Math.abs(u)<.05;
         holes.push(disc(u,h,2.75));
         if(shared)guardTab(k,ax,s,u,h,W,false,z-1,false,false);
         const small=pa&&((!ten&&!shared)||(ten&&u<0&&u>-30));
         k.fixing(ax,s,u,h,W+(shared?3:0),W-5-8-1.6,'body',wallMove,{od:small?12:15,reverse:true});
         k.hardware(prism(0,s*(W-9),8,disc(u,h,5),[disc(u,h,2.75)]),'washer','body',delta(0,s*25),'レールスペーサー 8 mm');
       }
     }
     if(pa){
       const high=ten?66.82053:c.short?65.5:c.axes[0][1];
       const points=side?(ten?[]:c.short?[0]:[-95,95]):ten?[-106,0,106]:both(c.j);
       for(let u of points){
         holes.push(disc(u,high,2.75));guardTab(k,ax,s,u,high,W,false,z-1,false,false);
         k.fixing(ax,s,u,high,W+3,W-5,zone,wallMove);
       }
       if(side&&!ten&&!c.short){
         holes.push(disc(0,14.7,2.75));guardTab(k,ax,s,0,14.7,W,true,seat,false,false);
         k.fixing(ax,s,0,14.7,W+3,W-5,zone,wallMove);
       }
     }else if(!ten){
       // Preserve the side and end ventilation pattern of the printed 7U.
       for(let i=side?-13:-8;i<=(side?13:7);i++){
         const u=side?i*11:i*11+5.5;
         holes.push(rect(u-1.5,31,u+1.5,48));
       }
     }
   }else if(!side){
     if(pa)guardLip(k,s,Y);else holes.push(...lip(k,s,Y,X-55));
   }
   k.board(ax,s*(W-2.5),path,holes,{name:(cap?'蓋':'本体')+' · '+faceName(ax,s),layer:zone,tag:'sheet',move:wallMove});
 }
 if(cap){
   let a=tabs(roofSlots(X),26,-Y+5+e,e),b=tabs(roofSlots(Y),26,X-5-e,e);
   let top=pa?rect(-X,-Y,X,Y):frame(-X,-Y,X,Y,a,b,tabs(roofSlots(X),26,Y-5-e,e),tabs(roofSlots(Y),26,-X+5+e,e));
   k.board(2,roof+2.5,top,flatHoles.map(v=>v[2]),{name:'蓋 · 天板（一枚板）',layer:zone,tag:'roof',move:[0,0,51]});
 }else{
   for(let f of (ten?[-1,1]:[0])){
     const h=seat+(f<0?36:0), ymin=f>0?.2:-Y,ymax=f<0?-.2:Y;
     const ys=floorY(c).filter(u=>!f||u*f>0);
     const floorShape=pa?rect(-X,ymin,X,ymax):frame(-X,ymin,X,ymax,
        f>0?[]:tabs(floorX(c),hand(c),-Y+5+e,e),tabs(ys,yhand(c),X-5-e,e),
        f<0?[]:tabs(floorX(c),hand(c),Y-5-e,e),tabs(ys,yhand(c),-X+5+e,e));
     k.board(2,h+2.5,floorShape,flatHoles.filter(([u,v])=>!f||v*f>0).map(v=>v[2]),
       {name:'本体 · '+(f<0?'前底板':f>0?'後底板':'底板（一枚板）'),layer:zone,tag:'floor',move:[0,18*f,-42]});
   }
 }
}
export function makeCase(id='7u40-metal',depth=30){
 const c=specs[id]; if(!c||![30,50].includes(depth))throw Error('unknown model');
 const k=buildKit(c,depth); walls(k,false);walls(k,true);fitRails(k);baseParts(k);return k;
}
