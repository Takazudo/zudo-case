import * as T from '../viewer/shared/vendor/three.module.js';
import {OrbitControls} from '../viewer/shared/vendor/OrbitControls.js';
import {RoomEnvironment} from '../viewer/shared/vendor/RoomEnvironment.js';
import {currentCase,inspection} from './current.js';
const get=s=>document.getElementById(s);
const vec=(...a)=>new T.Vector3(...a), Z=vec(0,0,1);
const standard=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide});
const glass=(color='#ffffff')=>new T.MeshPhysicalMaterial({color,metalness:0,roughness:.06,transmission:1,ior:1.49,thickness:5,attenuationColor:'#8bd6ce',attenuationDistance:180,side:T.FrontSide});
const m={pa:standard('#24292e',.02,.76),stand:standard('#2e3338',.02,.81),washer:standard('#24282b',.06,.69),
  recess:standard('#101416',.14,.67),alloy:standard('#d2d3cf',.86,.28),satin:standard('#a8aead',.72,.35),
  strip:standard('#a1a3a1',.77,.41),pcb:standard('#283637',.2,.52),rail:standard('#22282d',.2,.42),
  cyan:[glass('#c2eeed'),glass('#78d6cf')],
  glass:[glass(),glass('#c8e9e3')],solid:[standard('#9bd6ce',.06,.38),standard('#3d968b',.09,.4)],
  guide:[standard('#358f86',.06,.48),standard('#20635f',.06,.5)],pick:[standard('#f9be6d',.04,.38),standard('#b67330',.04,.52)]};
const edge=new T.LineBasicMaterial({color:'#379e98',opacity:.52,transparent:true,depthWrite:false});
const edgeHi=new T.LineBasicMaterial({color:'#80430d',opacity:.88,transparent:true});
const outline=new T.LineBasicMaterial({color:'#0a716e',opacity:.75,transparent:true});
const VIEWS={iso:[.86,-1.16,.85],front:[0,-1,0],side:[1,0,0],top:[0,-.00001,1],bottom:[0,-.00001,-1],cover:[.47,-.79,-1.18]};
const camera=new T.OrthographicCamera(-1,1,1,-1,1,8200);
camera.up.set(0,0,1);camera.position.copy(vec(...VIEWS.iso).normalize().multiplyScalar(2000));
const scene=new T.Scene(),canvas=get('view');
let ctrl,ren,kit,selected,last,raw,contact,shade,soft=false;
let request=0, dragging=false,stageW=0,stageH=0;
const schedule=()=>{if(!request)request=requestAnimationFrame(()=>{request=0;paint()})};
const linePicker=new T.Raycaster();
function base(){
 const plane=document.createElement('canvas');plane.width=plane.height=384;
 const p=plane.getContext('2d'); p.filter='blur(27px)';p.fillStyle='rgba(15,41,42,.24)';p.fillRect(68,68,248,248);
 p.filter='blur(9px)';p.fillStyle='rgba(5,31,31,.13)';p.fillRect(74,74,236,236);
 const tx=new T.CanvasTexture(plane);tx.colorSpace=T.SRGBColorSpace;
 const shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:tx,transparent:true,depthWrite:false,side:T.FrontSide}));
 scene.add(shadow);return shadow;
}
function backdrop(){
 const texture=document.createElement('canvas');texture.width=texture.height=512;
 let b=texture.getContext('2d'),g=b.createRadialGradient(205,74,10,205,74,516);
 g.addColorStop(0,'#fafbfa');g.addColorStop(.62,'#e9eeee');g.addColorStop(1,'#d6dfe0');
 b.fillStyle=g;b.fillRect(0,0,512,512);
 let tx=new T.CanvasTexture(texture);tx.colorSpace=T.SRGBColorSpace;tx.generateMipmaps=false;tx.minFilter=T.LinearFilter;
 scene.background=tx;
}
export async function setup(onCamera){
 let ctx;
 try {ctx=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:true});}catch{}
 if(ctx){
  ren=new T.WebGLRenderer({canvas,context:ctx,antialias:true,alpha:true,preserveDrawingBuffer:true});
  ren.outputColorSpace=T.SRGBColorSpace;
  ren.toneMapping=T.ACESFilmicToneMapping;ren.toneMappingExposure=1.07;
  ren.transmissionResolutionScale=.98;
  const room=new RoomEnvironment(); room.rotateX(Math.PI/2);
  const pmrem=new T.PMREMGenerator(ren);
  scene.environment=pmrem.fromScene(room,.04).texture;room.dispose();pmrem.dispose();
  scene.environmentIntensity=.86;
  scene.add(new T.HemisphereLight(0xf4ffff,0xbad3de,.95));
  const add=(color,int,x,y,z)=>{let l=new T.DirectionalLight(color,int);l.position.set(x,y,z);scene.add(l);};
  add(0xfff6e9,2.1,-4,-5,8);add(0xe5f7ff,1.4,5,3,7);add(0xf3ffff,.32,1,-5,1);
  contact=base();backdrop();
 }else{
  soft=true;ren=(await import('./software.js')).fallback(canvas,camera);
 }
 ctrl=new OrbitControls(camera,canvas);ctrl.enableDamping=false;ctrl.zoomToCursor=true;
 ctrl.minZoom=.32;ctrl.maxZoom=18;ctrl.rotateSpeed=.78;ctrl.panSpeed=.92;ctrl.zoomSpeed=1.18;
 ctrl.addEventListener('change',schedule);
 ctrl.addEventListener('start',()=>{dragging=true;});
 ctrl.addEventListener('end',()=>{dragging=false;schedule()});
 for(const control of ['travel']){let el=get(control);el.addEventListener('pointerdown',()=>{dragging=true});el.addEventListener('lostpointercapture',()=>{dragging=false;schedule()});el.addEventListener('change',()=>{dragging=false;schedule()});}
 let pos;
 canvas.addEventListener('pointerdown',e=>{pos=[e.clientX,e.clientY,performance.now()]});
 canvas.addEventListener('pointermove',e=>{
   if(pos&&Math.hypot(e.clientX-pos[0],e.clientY-pos[1])>4){pos=null;if(dragging&&e.buttons===1)onCamera();}
 });
 canvas.addEventListener('pointerup',e=>{
   if(!kit||!pos||performance.now()-pos[2]>500||e.button!==0)return;
   const r=canvas.getBoundingClientRect();
   linePicker.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera);
   const hits=linePicker.intersectObjects(kit.sheets.filter(p=>p.mesh.visible).map(p=>p.mesh),false);
   const next=hits.find(h=>h.object!==selected?.mesh);
   pick(hits[0]?.object===selected?.mesh?null:next?.object);
 });
 canvas.addEventListener('keydown',e=>{
    const rot={ArrowLeft:[.12,0],ArrowRight:[-.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[e.key];
    if(rot){e.preventDefault();ctrl._rotateLeft(rot[0]);ctrl._rotateUp(rot[1]);ctrl.update();onCamera()}
    if(e.key==='Escape')pick(); if(e.key==='+'||e.key==='=')zoom(1.25);if(e.key==='-')zoom(.8);
 });
 get('unselect').onclick=()=>pick();
 new ResizeObserver(resize).observe(get('surface'));resize();
}
function resize(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 stageW=w;stageH=h;ren.setPixelRatio(Math.min(devicePixelRatio||1,window.innerWidth<700?2:1.65));ren.setSize(w,h,false);
 if(kit) fit();
}
// The tab overlay is a colour cue only. Never add it to kit.parts or export it.
const orange=new T.MeshBasicMaterial({color:'#f58020'});
let markers=[];
function clearMarkers(){
 for(const p of markers){p.mesh.removeFromParent();p.geo.dispose()}
 markers=[];
}
function load(id,depth){
 clearMarkers();
 if(kit) for(let p of kit.parts){p.mesh.removeFromParent();p.mesh.geometry.dispose();if(p.lines)p.lines.geometry.dispose()}
 selected=null;get('selection').hidden=true;
 kit=currentCase(id,depth);
 for(const p of kit.parts){
   const mesh=new T.Mesh(p.geo,m[p.mat]);mesh.name=p.name;p.mesh=mesh;scene.add(mesh);
   if(p.profile&&!soft){
     let e=new T.EdgesGeometry(p.geo,35);
     p.lines=new T.LineSegments(e,edge);p.lines.renderOrder=12;mesh.add(p.lines);
   }
 }
}
function pick(mesh){
 if(!kit)return;
 selected=kit.sheets.find(p=>p.mesh===mesh);
 get('selection').hidden=!selected;
 if(selected){
   get('partName').textContent=selected.name;
   get('partSize').textContent=dim(selected)+' mm';
 }
 material();schedule();
}
export const fmt=n=>String(Math.round(n*1000)/1000);
export function dim(p){
 return p.bounds[1].map((b,i)=>b-p.bounds[0][i]).sort((a,b)=>b-a).map(fmt).join(' × ');
}
function material(){
 for(let p of kit.sheets){
   p.mesh.material=p===selected?m.pick:last.style==='solid'&&p.lip?m.guide:kit.extents&&last.style==='glass'?m.cyan:m[last.style];
   if(p.lines)p.lines.material=p===selected?edgeHi:last.style==='glass'?edge:outline;
 }
}
export function arrange(state,refit=true){
 const {id,depth,mode,lift,spread,check}=state;
 if(!kit||kit.c.id!==id||kit.depth!==depth)load(id,depth);
 last=state;
 if(kit.kind!==state.joint||kit.highlight!==check.tabs) {
   clearMarkers();
   kit.kind=state.joint;kit.highlight=check.tabs;
   kit.pair=state.joint?inspection(kit,state.joint):null;
   if(check.tabs&&kit.extents)for(const owner of kit.sheets)for(const tab of owner.profile.tabs){
     if(kit.pair&&(owner!==kit.pair.from||tab.to!==kit.pair.to.id))continue;
     const box=new T.Box3(vec(...tab.box[0]),vec(...tab.box[1]));
     const geo=new T.BoxGeometry(...box.getSize(vec()).addScalar(.018).toArray());
     geo.translate(...box.getCenter(vec()).toArray());
     const mesh=new T.Mesh(geo,orange);
     scene.add(mesh);
     markers.push({geo,mesh,owner,mat:'orange'});
   }
 }
 const pair=kit.pair;
 const capOnly=mode==='cover',baseOnly=mode==='base';
 const t=mode==='explode'?spread/100:0;
 let cap=mode==='open'?lift:mode==='explode'?t*(kit.extents?171:107):0;
 for(const p of kit.parts){
   if(pair){
     p.mesh.visible=p===pair.from||p===pair.to;
     p.mesh.position.copy(pair.pull).multiplyScalar(p===pair.from?state.withdraw:0);
     continue;
   }
   const lid=p.layer==='lid';
   p.mesh.visible=!(lid&&baseOnly||!lid&&capOnly||
     !check.hardware&&p.tag==='hardware'||!check.rails&&p.layer==='rail'||
     !check.stand&&p.layer==='base'||!check.detail&&(p.tag==='pa'||p.lip));
   p.mesh.position.set(...p.move).multiplyScalar(t);
   if(lid)p.mesh.position.z+=cap;
 }
 for(const p of markers){
   p.mesh.visible=p.owner.mesh.visible;
   p.mesh.position.copy(p.owner.mesh.position);
 }
 if(selected&&!selected.mesh.visible)pick();else material();
 if(contact){
   contact.visible=!pair&&!capOnly&&t<.05;contact.position.z=kit.c.ten?-40-(kit.c.frame?3.5:0):kit.c.frame?-13:-8;
   contact.position.y=2;contact.scale.set(kit.c.x*3.16,kit.c.y*3.14,1);
 }
 if(refit)fit();else schedule();return kit;
}
export function direction(id){
 const v=vec(...(id==='iso'&&kit?.pair?kit.pair.view:VIEWS[id])).normalize().multiplyScalar(2000);
 camera.position.copy(ctrl.target).add(v);camera.lookAt(ctrl.target);ctrl.update();fit();
}
export function fit(){
 if(!kit||!stageH||!stageW||!ctrl)return;
 const dir=camera.position.clone().sub(ctrl.target).normalize();
 const right=vec().crossVectors(Z,dir).normalize(),up=vec().crossVectors(dir,right).normalize();
 let l=1e6,r=-1e6,b=1e6,t=-1e6,near=-1e6,far=1e6;
 for(const p of kit.parts){
   if(!p.mesh.visible)continue;
   const [mn,mx]=p.bounds;
   for(let i=0;i<8;i++){
     let a=vec(i&1?mx[0]:mn[0],i&2?mx[1]:mn[1],i&4?mx[2]:mn[2]).add(p.mesh.position);
     const x=a.dot(right),y=a.dot(up),d=a.dot(dir);near=Math.max(near,d);far=Math.min(far,d);
     l=Math.min(x,l);r=Math.max(x,r);b=Math.min(y,b);t=Math.max(y,t);
   }
 }
 const center=right.clone().multiplyScalar((l+r)*.5).addScaledVector(up,(b+t)*.5).addScaledVector(dir,(near+far)*.5);
 let scale=Math.max((r-l)/(stageW*(stageW<600?.882:.86)),(t-b)/(stageH*.865));
 if(kit.pair){
   const {center:target,pull,length}=kit.pair;
   center.copy(target).addScaledVector(pull,12);
   scale=Math.max(Math.max(95,length*2)/stageW,100/stageH);
 }
 camera.left=-stageW*scale*.5;camera.right=-camera.left;camera.top=stageH*scale*.5;camera.bottom=-camera.top;
 camera.zoom=1;camera.updateProjectionMatrix();ctrl.target.copy(center);camera.position.copy(center).addScaledVector(dir,2000);camera.lookAt(center);ctrl.update();schedule();
}
export function zoom(f){camera.zoom=T.MathUtils.clamp(camera.zoom*f,.32,18);camera.updateProjectionMatrix();ctrl.update();schedule()}
function paint(){
 if(!kit||!stageW||get('workspace').hidden||canvas.getAttribute('aria-busy')==='true')return;
 camera.updateMatrixWorld();scene.updateMatrixWorld();
 if(soft)ren.render(kit,last,selected,dragging,markers);else ren.render(scene,camera);
 const px=stageW*camera.zoom/(camera.right-camera.left),n=[200,100,50,25,20,10,5,2,1].find(q=>q*px<(stageW<560?80:110))||1;
 get('scale').style.width=n*px+'px';get('scale').firstElementChild.textContent=n+' mm';
 get('loading').hidden=true;
}
