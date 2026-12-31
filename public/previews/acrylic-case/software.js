// Orthographic CPU rasterizer. Same model, Z-buffer and orbit controls on devices without WebGL.
import * as T from '../viewer/shared/vendor/three.module.js';
const colors={orange:[255,132,28],pa:[40,45,49],stand:[47,54,59],washer:[30,34,37],recess:[13,19,20],alloy:[186,190,195],satin:[152,161,168],strip:[133,141,143],pcb:[35,48,53],rail:[38,45,51],pick:[255,190,89],solid:[146,209,198]};
const clamp=(x)=>x>255?255:x<0?0:x;
function cache(p){
 const g=p.geo.index?p.geo.toNonIndexed():p.geo;
 const v=g.attributes.position.array,n=g.attributes.normal.array;
 const ed=p.profile?new T.EdgesGeometry(g,36):null;
 return {v,n,pos:new Float32Array(v.length),edges:ed?.attributes.position.array,faceLimit:g.groups[0]?.count*3};
}
export function fallback(canvas,camera){
 const ctx=canvas.getContext('2d',{alpha:false}),mat=new T.Matrix4();
 let unit=1,w=1,h=1,scale=1,width,height,depth,img,pixel;
 const cached=new WeakMap();
 let X,Y,Z,U,V,W,D,E,F,tx,ty,tz,lighting=false;
 function resize(f){
    const x=Math.round(w*f),y=Math.round(h*f);
    if(x===width&&y===height)return;
    canvas.width=width=x;canvas.height=height=y;
    img=ctx.createImageData(x,y);pixel=img.data;depth=new Float32Array(x*y);
 }
 function background(k,state,dir){
    const c=k.c;
    const z=c.ten?(c.frame?-43.5:-40):c.frame?-12.5:-7.5;
    const x0=tx+z*Z,y0=ty+z*W;
    const shadow=!state.joint&&state.mode!=='cover'&&dir>0&&(state.mode!=='explode'||state.spread<8);
    const a=X*c.x,b=U*c.x,d=Y*c.y,f=V*c.y;
    const det=a*f-b*d;
    for(let j=0,i=0;j<height;j++){
     const vertical=(j/height-.23)*.87;
     for(let x=0;x<width;x++,i+=4){
       const horizontal=(x/width-.4)*.68;
       let sh=0;
       if(shadow){
        const q=x-x0,r=j-y0;
        const rx=Math.abs((f*q-d*r)/det), ry=Math.abs((a*r-b*q)/det);
        if(rx<1.56&&ry<1.56){
         const g=Math.max(0,rx-.75)**2+Math.max(0,ry-.75)**2;
         sh=(25+28*dir)/(1+g*19+g*g*320);
        }
       }
       const t=Math.min(1,Math.sqrt(horizontal*horizontal+vertical*vertical));
       pixel[i]=249-35*t-sh;pixel[i+1]=251-29*t-.88*sh;pixel[i+2]=250-27*t-.84*sh;pixel[i+3]=255;
     }
    }
    depth.fill(-1e15);
 }
 function line(x0,y0,z0,x1,y1,z1,r,g,b,alpha){
    const len=Math.max(Math.abs(x1-x0),Math.abs(y1-y0));
    if(len<.45)return;
    const n=Math.ceil(len),dx=(x1-x0)/n,dy=(y1-y0)/n,dz=(z1-z0)/n;
    const vertical=Math.abs(dx)<Math.abs(dy);
    for(let j=0;j<n;j++,x0+=dx,y0+=dy,z0+=dz){
      if(x0<0||x0>=width-1||y0<0||y0>=height-1)continue;
      let ix=(y0|0)*width+(x0|0),t=vertical?x0-(x0|0):y0-(y0|0);
      for(let k=0;k<2;k++,ix+=vertical?1:width){
       if(depth[ix]>z0+1.3)continue;
       let a=alpha*(k?t:1-t),i=ix*4;
       pixel[i]+=a*(r-pixel[i]);pixel[i+1]+=a*(g-pixel[i+1]);pixel[i+2]+=a*(b-pixel[i+2]);
      }
    }
 }
 function draw(p,key,glass){
   if(!cached.has(p))cached.set(p,cache(p));
   const {v,n,pos,edges,faceLimit}=cached.get(p);
   const {x,y,z}=p.mesh.position,ox=X*x+Y*y+Z*z+tx,oy=U*x+V*y+W*z+ty,oz=D*x+E*y+F*z+tz;
   for(let i=0;i<v.length;i+=3){
     let x=v[i],y=v[i+1],z=v[i+2];
     pos[i]=X*x+Y*y+Z*z+ox;pos[i+1]=U*x+V*y+W*z+oy;pos[i+2]=D*x+E*y+F*z+oz;
   }
   const base=key==='solid'&&p.lip?[39,157,148]:colors[key],metal=key==='alloy'||key==='satin'||key==='strip';
   for(let i=0;i<pos.length;i+=9){
     const x0=pos[i], y0=pos[i+1], z0=pos[i+2],x1=pos[i+3],y1=pos[i+4],x2=pos[i+6],y2=pos[i+7];
     const ax=x1-x0,ay=y1-y0,bx=x2-x0,by=y2-y0;
     const det=ax*by-ay*bx;
     if(det>=-.00002)continue;
     const minX=Math.max(0,Math.ceil(Math.min(x0,x1,x2))),maxX=Math.min(width-1,Math.floor(Math.max(x0,x1,x2)));
     const minY=Math.max(0,Math.ceil(Math.min(y0,y1,y2))),maxY=Math.min(height-1,Math.floor(Math.max(y0,y1,y2)));
     if(minX>maxX||minY>maxY)continue;
     const id=1/det,dux=by*id,duy=-bx*id,dvx=-ay*id,dvy=ax*id,az=pos[i+5]-z0,bz=pos[i+8]-z0;
     const nx=n[i],ny=n[i+1],nz=n[i+2],ndv=Math.max(0,D*nx+E*ny+F*nz);
     const diffuse=.37+.48*Math.max(0,-.39*nx-.42*ny+.81*nz)+.27*Math.max(0,.78*nx+.38*ny+.48*nz)+.14*nz;
     const cut=i>=faceLimit;
     let r,g,b,alpha=1;
     if(glass){
       const rim=(1-Math.min(1,ndv))**3;
       const face=!!(p.tag==='guide');
       alpha=cut?.58+.21*rim:(face?.36:.125)+.35*rim;
       r=cut?42+74*diffuse:face?34:106;g=cut?144+62*diffuse:face?165:223;b=cut?136+61*diffuse:face?156:211;
     }else{
       const incidence=2*ndv*nz-F,env=Math.max(0,incidence*.65+.32);
       const spec=metal?55*env+60*Math.pow(1-ndv,3)+63*Math.pow(Math.max(0,1-4*Math.abs(incidence-.5)),4):
              (key==='rail'?14:7)*env+13*Math.pow(1-ndv,4);
       const f=key==='solid'||key==='pick'?.54+.54*diffuse:metal?.54+diffuse*.49:diffuse+.058+.32*Math.max(0,-nz)+.07*(1-Math.abs(nz));
       r=clamp(base[0]*f+spec);g=clamp(base[1]*f+spec);b=clamp(base[2]*f+spec*1.02);
       if(key==='solid'&&cut){r*=.48;g*=.79;b*=.8}
     }
     for(let iy=minY;iy<=maxY;iy++){
       let u=(minX-x0)*dux+(iy-y0)*duy,vv=(minX-x0)*dvx+(iy-y0)*dvy;
       let j=iy*width+minX;
       for(let ix=minX;ix<=maxX;ix++,j++,u+=dux,vv+=dvx){
         if(u<-.00001||vv<-.00001||u+vv>1.00001)continue;
         const zz=z0+az*u+bz*vv;
         if(zz<depth[j]-.0001)continue;
         let q=j*4;
         if(glass){
           const refl=ix/width+iy/height*.43;
           const stripe=Math.max(0,1-Math.abs((refl-.47)*6))+.48*Math.max(0,1-Math.abs((refl-.9)*13));
           const shine=4+stripe*stripe*(cut?38:19);
           pixel[q]+=alpha*(r-pixel[q])+shine;
           pixel[q+1]+=alpha*(g-pixel[q+1])+shine;
           pixel[q+2]+=alpha*(b-pixel[q+2])+shine;
         }else{depth[j]=zz;pixel[q]=r;pixel[q+1]=g;pixel[q+2]=b;}
       }
     }
   }
   if(edges){
     const a=key==='pick'?[147,75,24,.93]:[23,117,113,glass?.57:.9];
     for(let i=0;i<edges.length;i+=6){
       const x=edges[i],y=edges[i+1],z=edges[i+2],u=edges[i+3],v=edges[i+4],w=edges[i+5];
       line(X*x+Y*y+Z*z+ox,U*x+V*y+W*z+oy,D*x+E*y+F*z+oz,X*u+Y*v+Z*w+ox,U*u+V*v+W*w+oy,D*u+E*v+F*w+oz,...a);
     }
   }
 }
 function ao(){
   const steps=[[-1,2],[3,0],[-2,-3],[1,-4],[6,3],[-6,1],[1,7],[-4,6]];
   const k=Math.min(2,scale);
   for(let y=15;y<height-15;y++)for(let x=15;x<width-15;x++){
     const i=y*width+x,d=depth[i];if(d<-1e8)continue;
     let n=0;
     for(let s=0;s<8;s++){
       const v=steps[s],j=i+Math.round(v[0]*k)+width*Math.round(v[1]*k);
       const q=depth[j]-d;
       if(q>2&&q<24)n+=(1-q/24);
     }
     const t=1-n*.055;pixel[i*4]*=t;pixel[i*4+1]*=t;pixel[i*4+2]*=t;
   }
 }
 return {setPixelRatio(x){unit=x},setSize(a,b){w=a;h=b},render(kit,state,selected,drag,markers){
   const f=Math.min(Math.max(unit,1.65),Math.sqrt((drag?240000:2100000)/(w*h)));
   resize(f);
   const m=mat.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements;
   X=m[0]*width/2;Y=m[4]*width/2;Z=m[8]*width/2;tx=(1+m[12])*width/2;
   U=-m[1]*height/2;V=-m[5]*height/2;W=-m[9]*height/2;ty=(1-m[13])*height/2;
   D=camera.matrixWorld.elements[8];E=camera.matrixWorld.elements[9];F=camera.matrixWorld.elements[10];tz=0;
   scale=width*camera.zoom/(camera.right-camera.left);
   background(kit,state,F);
   const clear=[];
   for(const p of kit.parts){
     if(!p.mesh.visible)continue;
     const key=p===selected?'pick':p.profile?state.style:p.mat;
     if(key==='glass')clear.push(p);else draw(p,key,false);
   }
   for(const marker of markers)if(marker.mesh.visible)draw(marker,'orange',false);
   if(!drag)ao();
   for(const p of clear)draw(p,'glass',true);
   ctx.putImageData(img,0,0);
 }};
}
