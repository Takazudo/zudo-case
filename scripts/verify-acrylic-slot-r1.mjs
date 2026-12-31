// After build and prepare:worker-assets. Both origins serve only local output.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {startStaticServer} from './lib/static-server.mjs';
import {PRODUCTION_PREVIEW_ORIGIN as preview} from './lib/preview-origin.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const docs='https://zudo-case.zudolab.dev';
const url=preview+'/previews/acrylic-case/glass-cyan.html';
const index=JSON.parse(readFileSync('project/acrylic-case/through-slot-r1.json'));
const out=process.env.SLOT_PROOF;
if(out)mkdirSync(out,{recursive:true});
const servers=new Map([[docs,await startStaticServer({root:'dist'})],
  [preview,await startStaticServer({root:'dist-preview'})]]);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
const errors=[];
const ready=p=>p.waitForSelector('#loading',{state:'hidden'});
const click=async(p,group,key)=>{
 const button=p.locator('#'+group+' [data-key="'+key+'"]');
 await button.click();
 assert.equal(await button.getAttribute('aria-pressed'),'true');
};
async function snapshot(p,label){
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 if(out)await p.screenshot({path:out+'/'+label+'.png'});
}
async function pixels(p,soft){
 const result=await p.evaluate(soft=>{
   const view=document.querySelector('#view');
   if(!view.getContext(soft?'2d':'webgl2'))return null;
   const ctx=document.createElement('canvas').getContext('2d');
   ctx.drawImage(view,0,0,240,150);
   const bytes=ctx.getImageData(0,0,240,150).data;
   let dark=0,orange=0,cyan=0;
   for(let i=0;i<bytes.length;i+=4){
     if(bytes[i]<135)dark++;
     if(bytes[i]>155&&bytes[i]>bytes[i+1]*1.35&&bytes[i+2]<130)orange++;
     if(bytes[i+1]-bytes[i]>15)cyan++;
   }
   return {orange,dark,cyan};
 },soft);
 assert.ok(result&&result.cyan>5,JSON.stringify(result));
 return result;
}
async function bounds(p){
 const failed=await p.evaluate(()=>{
   const issues=[];
   if(document.documentElement.scrollWidth>innerWidth)issues.push('overflow');
   for(const button of document.querySelectorAll('button, #checks label, .travel input')){
     const r=button.getBoundingClientRect();
     if(!r.width)continue;
     if(r.x<0||r.right>innerWidth+.5||r.height<36||button.scrollWidth>button.clientWidth+1)
       issues.push([button.innerText,r.x,r.width,r.height]);
   }
   return issues;
 });
 assert.deepEqual(failed,[]);
}
async function checkFiles(page){
 await page.goto(docs+'/docs/acrylic-case/');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('main a[href*="/acrylic-case/files"]').first().click();
 await page.waitForURL(docs+'/docs/acrylic-case/files/');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await snapshot(page,'files-'+page.viewportSize().width);
 const printed=JSON.parse(readFileSync('project/acrylic-slot-h2d-r1/assets.json'));
 for(const [file,{sha256,bytes}] of Object.entries(printed)){
   const path='/downloads/studies/acrylic-slot-h2d-r1/'+file;
   if(!file.startsWith('source/')||['source/h2d.json','source/parts.manifest.json'].includes(file))
     assert.equal(await page.locator('main a[href="'+preview+path+'"]').count(),1,file);
   const res=await fetch(servers.get(preview).origin+path);
   assert.ok(res.ok,file);
   const data=Buffer.from(await res.arrayBuffer());
   assert.equal(data.length,bytes,file);
   assert.equal(createHash('sha256').update(data).digest('hex'),sha256,file);
 }
 for(const record of Object.values(index.models))for(const [file,hash] of Object.entries(record.files)){
   const path=file.endsWith('.bin')?'/previews/acrylic-case/'+file:'/downloads/studies/acrylic-slot-r1/'+file;
   if(!file.endsWith('.bin'))assert.equal(await page.locator('main a[href="'+preview+path+'"]').count(),1);
   const res=await fetch(servers.get(preview).origin+path);
   assert.ok(res.ok);
   assert.equal(createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex'),hash);
 }
}
async function checkModel(p,id,depth,soft,width){
 const ten=id==='tenbox-v2';
 await p.goto(url+'#'+id);
 await ready(p);
 await click(p,'height',depth);
 const base=width+'-'+index.models[id].case+'-'+depth+'-';
 assert.equal(await p.textContent('#heightValue'),String(+(depth+(ten?95.131:85)).toFixed(3)));
 assert.ok((await p.textContent('#difference')).includes(ten?'337.4 × 308':'236.4 × 349'));
 for(const mode of ['closed','explode']){
   await click(p,'modes',mode);
   await snapshot(p,base+mode);
   assert.ok((await pixels(p,soft)).dark>30);
 }
 await click(p,'modes','closed');
 await p.keyboard.press('Tab');
 await p.locator('#view').focus();
 assert.equal(await p.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'solid');
 await p.press('#view','ArrowRight');
 await p.press('#view','+');
 await p.locator('#view').click();
 await p.locator('#selection').waitFor();
 for(const kind of ['foot','edge','floor','roof','side','corner']){
   await click(p,'joints',kind);
   assert.ok(await p.locator('#selection').isHidden());
   const length=['foot','roof'].includes(kind)?ten?64:40:['edge','corner'].includes(kind)?12:20;
   assert.ok((await p.innerText('#pairDetail')).includes(length+.4+' × 5.4'));
   for(const [key,num] of [['Home',0],['End',32],['Home',0]]){
     await p.press('#travel',key);
     assert.equal(await p.textContent('#travelLabel'),num+' mm');
   }
   await p.locator('#travel').evaluate(el=>{el.value=16;el.dispatchEvent(new Event('input'))});
   assert.equal(await p.textContent('#travelLabel'),'16 mm');
   await snapshot(p,base+kind);
   assert.ok((await pixels(p,soft)).orange>8,base+kind);
   if(kind==='corner'){
     await p.uncheck('#tabs');
     await p.evaluate(()=>new Promise(requestAnimationFrame));
     assert.equal((await pixels(p,soft)).orange,0);
     await p.check('#tabs');
   }
 }
 await p.click('#back');
 await click(p,'modes','cover');
 const wait=p.waitForEvent('download');
 await p.click('#export');
 const file=await wait;
 const bytes=readFileSync(await file.path());
 const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 assert.equal(doc.extras.reference,index.revision);
 assert.equal(doc.scenes[0].name,id+' / '+depth+' mm');
 assert.equal(doc.meshes.filter(m=>m.name==='ヘリ固定 M5 · 軸').length,4);
 assert.deepEqual(doc.scenes[0].nodes.map(i=>doc.nodes[i].name),['lid']);
 await p.uncheck('#detail');
 const filtered=p.waitForEvent('download');
 await p.click('#export');
 const visible=readFileSync(await (await filtered).path());
 const view=JSON.parse(visible.subarray(20,20+visible.readUInt32LE(12)));
 assert.equal(view.meshes.length,doc.meshes.length-14);
 assert.ok(!view.meshes.some(m=>/ヘリ|guide/.test(m.name)));
 await p.check('#detail');
 await click(p,'modes','base');
 await click(p,'modes','open');
 await p.press('#travel','End');
 assert.equal(await p.textContent('#travelLabel'),'160 mm');
 for(const id of ['hardware','rails','stand']){
   await p.uncheck('#'+id);
   await p.check('#'+id);
 }
 await click(p,'families','metal');
 assert.ok(await p.locator('#jointControls').isHidden());
 await click(p,'families',id);
 await p.click('#about');
 assert.match(await p.innerText('#info'),/0\.20 mm/);
 await p.keyboard.press('Escape');
 await p.click('#section');
 await p.press('#sep','End');
 assert.equal(await p.innerText('#sepLabel'),'22 mm');
 await p.click('#closeSection');
 await p.click('#reset');
 await bounds(p);
 console.log(base,soft?'software':'webgl2','6 joints, export, notes, section, controls OK');
}
try{
 console.log(browser.version());
 for(const soft of [true,false]){
   const width=soft?390:1440;
   const context=await browser.newContext({locale:'ja-JP',hasTouch:soft,
     colorScheme:soft?'dark':'light',viewport:{width,height:soft?844:1040}});
   context.setDefaultTimeout(90000);
   await context.route('**/*',async r=>{
     const u=new URL(r.request().url()),server=servers.get(u.origin);
     if(!server){errors.push(u.href);return r.abort()}
     const response=await r.fetch({url:server.origin+u.pathname+u.search});
     if(!response.ok())errors.push(u.href);
     await r.fulfill({response});
   });
   if(soft)await context.addInitScript(()=>{
     const get=HTMLCanvasElement.prototype.getContext;
     HTMLCanvasElement.prototype.getContext=function(t,...args){return t.startsWith('webgl')?null:get.call(this,t,...args)};
   });
   const p=await context.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   await checkFiles(p);
   await p.goto(docs+'/docs/acrylic-case/preview/');
   const iframe=p.locator('main iframe');
   await iframe.scrollIntoViewIfNeeded();
   const frame=await (await iframe.elementHandle()).contentFrame();
   await ready(frame);
   for(const id of Object.keys(index.models)){
     await click(frame,'families',id);
     await click(frame,'height',50);
     await click(frame,'joints','corner');
     await snapshot(p,'embed-'+id+'-'+width);
     assert.ok((await pixels(frame,soft)).orange>8);
     await frame.click('#back');
   }
   for(const id of Object.keys(index.models))for(const depth of [30,50])await checkModel(p,id,depth,soft,width);
   if(soft){
     assert.deepEqual(await p.evaluate(()=>{
       const css=getComputedStyle(document.documentElement);
       return [css.fontSize,...['--accent','--default','--line','--panel','--muted'].map(k=>css.getPropertyValue(k).trim())];
     }),['16px','#006c66','#163734','#d9e1e1','#fff','#576b6d']);
     for(const width of [374,375,376,619,620,621,899,900,901,1440]){
       await p.setViewportSize({width,height:width>900?740:640});
       await bounds(p);
     }
     await p.setViewportSize({width:390,height:844});
     await p.tap('#joints [data-key="floor"]');
     assert.ok(await p.locator('#inspection').isVisible());
     await p.tap('#back');
     await p.goto(url+'#invalid');
     await p.waitForURL(url+'#7u40-metal');
     await p.route('**/10box-v2.bin',r=>r.abort());
     await p.reload();await ready(p);
     await click(p,'families','tenbox-v2');
     await p.getByText(/R1の読み込みに失敗/).waitFor();
     assert.ok(await p.locator('#export').isDisabled());
     await click(p,'families','printed-5mm');
     await ready(p);
   }
   await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{
 await browser.close();
 await Promise.all([...servers.values()].map(s=>s.close()));
}
