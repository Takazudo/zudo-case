// Binary glTF in metres, with a name for each fitted part. Use alpha for portable clear panels.
const materials={
 glass:['#b6eee7',0,.1,.21],cut:['#5bbdb2',0,.12,.60],solid:['#95d6cd',.02,.4],edge:['#39988f',.01,.38],
 stand:['#2c3337',.05,.6],pa:['#262b30',.01,.69],washer:['#24292d',.01,.57],rail:['#252c32',.18,.4],pcb:['#283c40',.09,.48],
 strip:['#acb4b8',.57,.41],recess:['#141718',.21,.56],alloy:['#dde0df',.79,.29],satin:['#a8b1af',.67,.36]};
export function glb(k,style='glass'){
 const mKeys=Object.keys(materials);
 const doc={asset:{version:'2.0',generator:'ZUDO CASE · Acrylic study R01'},scene:0,scenes:[{name:k.c.id+' / '+k.depth+' mm',nodes:[]}],nodes:[],meshes:[],materials:[],buffers:[{byteLength:0}],accessors:[],bufferViews:[],extras:{units:'m',reference:k.c.rev,physical_validation:false,production_approved:false}};
 const views=[],groups={},bytes=doc.buffers[0];
 for(const [n,[hex,metal,rough,a=1]] of Object.entries(materials)){
   const rgb=hex.slice(1).match(/../g).map(s=>{const t=parseInt(s,16)/255;return t<.04045?t/12.92:((t+.055)/1.055)**2.4});
   doc.materials.push({name:n,pbrMetallicRoughness:{baseColorFactor:[...rgb,a],metallicFactor:metal,roughnessFactor:rough},alphaMode:a<1?'BLEND':'OPAQUE',doubleSided:a===1});
 }
 function store(arr,target){
   views.push(arr);
   const i=doc.bufferViews.push({buffer:0,byteOffset:bytes.byteLength,byteLength:arr.byteLength,target})-1;
   bytes.byteLength+=arr.byteLength;return i;
 }
 function acc(bufferView,componentType,count,type,extra={}){
   return doc.accessors.push({bufferView,componentType,count,type,...extra})-1;
 }
 for(const p of k.parts){
   if(p.mesh&&!p.mesh.visible)continue;
   if(!groups[p.layer]){
     doc.scenes[0].nodes.push(doc.nodes.length);groups[p.layer]={name:p.layer,children:[]};doc.nodes.push(groups[p.layer]);
   }
   const a=p.geo.attributes,source=a.position.array,n=a.normal.array,faces=p.geo.index?.array;
   const count=source.length/3,verts=[],norms=[],ix=[],local=new Map();
   let mn=[Infinity,Infinity,Infinity],mx=[-Infinity,-Infinity,-Infinity];
   const {x:dx=0,y:dy=0,z:dz=0}=p.mesh?.position||{};
   for(let i=0;i<(faces?.length||count);i++){
     const q=3*(faces?faces[i]:i),pt=[source[q]+dx,source[q+2]+dz,-source[q+1]-dy],ns=[n[q],n[q+2],-n[q+1]];
     const key=pt.join(',')+';'+ns.join(',');
     if(!local.has(key)){
       local.set(key,verts.length/3);
       for(let j=0;j<3;j++){
         const v=Math.fround(pt[j]/1000);
         verts.push(v);norms.push(ns[j]);mn[j]=Math.min(mn[j],v);mx[j]=Math.max(mx[j],v);
       }
     }
     ix.push(local.get(key));
   }
   const pos=acc(store(new Float32Array(verts),34962),5126,verts.length/3,'VEC3',{min:mn,max:mx});
   const nor=acc(store(new Float32Array(norms),34962),5126,norms.length/3,'VEC3');
   const f=store(new Uint32Array(ix),34963);
   const subsets=p.profile?p.geo.groups:[{start:0,count:ix.length}];
   let primitives=subsets.map(({start,count},i)=>{
     const name=p.profile?(i===0?style:style==='glass'?'cut':'edge'):p.mat;
     return {attributes:{POSITION:pos,NORMAL:nor},indices:acc(f,5125,count,'SCALAR',{byteOffset:start*4}),material:mKeys.indexOf(name)};
   });
   groups[p.layer].children.push(doc.nodes.length);doc.nodes.push({name:p.name,mesh:doc.meshes.length});
   doc.meshes.push({name:p.name,primitives});
 }
 const json=new TextEncoder().encode(JSON.stringify(doc)),J=(json.length+3)&~3;
 const buffer=new Uint8Array(28+J+bytes.byteLength);
 const v=new DataView(buffer.buffer);
 [0x46546c67,2,buffer.length,J,0x4e4f534a].forEach((x,i)=>v.setUint32(i*4,x,true));
 buffer.fill(32,20,20+J);buffer.set(json,20);
 v.setUint32(20+J,bytes.byteLength,true);v.setUint32(24+J,0x004e4942,true);
 let start=28+J;
 for(const a of views){buffer.set(new Uint8Array(a.buffer),start);start+=a.byteLength}
 return buffer;
}
export function download(k,state){
 const a=document.createElement('a');
 a.download='glass-cyan-'+state.id+'-'+state.depth+'mm-'+state.mode+'.glb';
 a.href=URL.createObjectURL(new Blob([glb(k,state.style)],{type:'model/gltf-binary'}));
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
