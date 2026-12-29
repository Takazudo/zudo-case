import {setup,arrange,direction,fit,zoom,dim,fmt} from './render.js';
import {specs} from './data.js';
import {section} from './section.js';
import {download} from './export.js';
const $=id=>document.getElementById(id);
if(window.self!==window.top)document.documentElement.classList.add('embedded');
const icons={
 book:'M4 3h12a2 2 0 0 1 2 2v16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 19q0-2 2-2h13M7 7h7m-7 4h4',
 fit:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M9 9h6v6H9z',
 reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M5 5l14 14M19 5 5 19',
 cube:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
 closed:'M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M2 12l10 5 10-5m-10 0v10',
 open:'M2 5.5l10-4 10 4-10 4zM2 12l4-1.6m12 0 4 1.6-10 4-10-4v6l10 4 10-4v-6M12 16v6',
 base:'M2 9l10-5 10 5v7l-10 5-10-5zM2 9l10 5 10-5m-10 5v7M12 4v5l-6 2.1M12 9l6 2.1',
 cover:'M2 9l10-5 10 5v5l-10 5-10-5zM2 9l10 5 10-5m-10 5v5',
 explode:'M2 5.5l10-4 10 4-10 4zM2 12l3-1.2m14 0 3 1.2-10 4-10-4M2 18l3-1.2m14 0 3 1.2-10 4-10-4',
 section:'M4 3h7v18H4zM14 7h6v14h-6zM4 10l7-7M4 17l7-7M7 21l4-4',download:'M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5'};
for(let el of document.querySelectorAll('[data-i]'))el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[el.dataset.i]+'"/></svg>';
const hashId=()=>Object.hasOwn(specs,location.hash.slice(1))?location.hash.slice(1):'7u40-metal';
let state={id:hashId(),depth:30,mode:'open',lift:80,spread:82,dir:'iso',style:'glass',check:{hardware:true,stand:true,rails:true,detail:true}},k,cut=false;
if(location.hash && location.hash!=="#"+state.id)history.replaceState(null,"","#"+state.id);
let lastMetal=specs[state.id].frame?state.id:'7u40-metal';
const txt=(id,v)=>$(id).textContent=v;
function toggle(id,value){for(let el of $(id).querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.key===String(value)))}
function listen(id,fn){
 $(id).addEventListener('click',e=>{const el=e.target.closest('[data-key]');if(el)fn(el.dataset.key)});
}
function title(c){return c.ten?(c.frame?'10BOX':'10BOX-v2'):(c.short?'3U ':'7U ')+c.hp+'HP'}
function notes(){
 const c=k.c,base=c.frame?(c.ten?'10BOX-metal':'zudo-block-metal-'+(c.short?'3U':'7U')+'-'+c.hp+'HP'):c.ten?'10BOX-v2':'zudo-block-v2-7U40HP';
 txt('noteHeading',base+' のアクリル案');
 const changes=c.frame?
 'アルミ板を1.5 mmから5 mmに変更。レール、側板の内面、底板の内面を固定し、外側と底側に3.5 mmずつ増やしました。アクリルの外形は元の '+fmt(c.x*2-7)+' × '+fmt(c.y*2-7)+' mm から '+fmt(c.x*2)+' × '+fmt(c.y*2)+' mm になります。蓋は天板1枚と壁4枚を黒いPA12ガードで囲みます。':
 '本体・蓋とも各部を5 mmの平板で構成します。板面から出る位置決めリブをなくし、外周の凹凸をかみ合わせます。継ぎ目の片側の逃げは0.15 mmの仮設定です。前後の内ヘリは別板で、1枚につきM5ねじ・ナット・外座金を各2個（通し穴φ5.5 mm）で固定します。左右にはヘリを設けません。';
 const floors=c.ten?'前側の底を36 mm高くするため、前後の底板を分けています。スタンドの前後長は264 mmです。':c.frame?'底板は一枚です。':'天板・底板とも分割なしです。7Uの側面と前後の通気スリットおよび側板下の5.5 × 10.5 mm長穴を残し、脚座は別体扱いにしました。';
 const gap=fmt(c.y-(c.frame?8.85:10.6)-k.railEnd);
 const guideNote='中央に載せたとき、位置決め部とレール一式の前後方向の隙間は、表示モデルの外接範囲で片側約'+gap+' mmです。ねじ・ナットの張り出しはこの値に含みません。';
 const roof='本体上縁 Z'+fmt(c.z)+'、パネル面 Z'+fmt(c.p)+'、天板内面 Z'+fmt(k.roof)+' mm。';
 $('detailNote').innerHTML='<p>'+changes+'</p><p>'+floors+' '+roof+'</p><p>'+guideNote+'</p>';
 txt('refNote','zudo-case の '+c.rev+'を基準にしています。ケース外形・組立軸は sheets.py、placements.csv および各系列のモデルに準拠。今回追加した形状は独立した比較案です。');
 let rows=new Map();
 for(let p of k.sheets){
   const dims=dim(p).split(' × ').slice(0,2).join(' × '),name=p.name.replace('（一枚板）','');
   let g=name.replace(/左板|右板/,'左右板').replace(/前板|後板/,'前後板').replace(/^(前|後) · 内ヘリ/,'蓋 · 前後のヘリ');
   if(c.ten&&p.layer==='body')g=name.replace(/左板|右板/,'左右板');
   const key=g+dims;
   if(rows.has(key))rows.get(key).count++;else rows.set(key,{g,dims,count:1});
 }
 $('sheetList').innerHTML=[...rows.values()].map(r=>'<tr><td>'+r.g+'</td><td>'+r.dims+'</td><td>'+r.count+'</td></tr>').join('');
 $("lipParts").textContent=c.frame?"":"前後の内ヘリ固定用　M5ねじ・六角ナット・外座金（外径12 mm）各4個。通し穴はφ5.5 mm。";
}
function drawing(){
 const open=Number($('sep').value);
 $('drawing').innerHTML=section(k.c,open);txt('sepLabel',open+' mm');
 txt('sectionNote',k.c.frame?'黒いPA12で板端を保護。前後の位置決め片が本体の内側に入ります。破線は元のアルミ板の外面です。':'前後の蓋壁を0.6 mm内寄せし、裏面に5 mmの別板をM5でねじ留め。組立時はヘリが本体の内側に5.5 mm入ります。寸法は仮設定です。');
}
function cutMode(b){
 cut=b;$('workspace').hidden=b;$('cutaway').hidden=!b;$('section').querySelector('span').textContent=b?'3Dに戻る':'接合部を断面で見る';
 if(b){$('sep').value='0';drawing()}else requestAnimationFrame(fit);
 if(innerWidth<=900)$('workspace').parentElement.scrollIntoView({block:'start'});
}
function slider(){
 const ex=state.mode==='explode',t=$('travel');
 t.closest('.travel').style.visibility=['cover','base'].includes(state.mode)?'hidden':'visible';
 t.disabled=['cover','base'].includes(state.mode);
 txt('travelCaption',ex?'分解量':'蓋の高さ');t.max=ex?100:160;
 t.value=ex?state.spread:state.mode==='open'?state.lift:0;
 txt('travelLabel',t.value+(ex?' %':' mm'));
}
function draw({refit=true,orient=false}={}){
 const c=specs[state.id];
 toggle('families',c.frame?'metal':c.id);toggle('sizes',c.id);toggle('height',state.depth);toggle('surfaceStyle',state.style);
 toggle('modes',state.mode);toggle('directions',state.dir);
 $('sizeField').hidden=!c.frame;slider();
 txt('modelTitle',title(c));
 txt('subtitle',c.frame?'金属ケース派生  /  PA12フレーム':c.ten?'3U 60HP × 2列  /  36 mm段差':'zudo-block-v2  /  3U + 3U + 1U');
 txt('width',fmt(c.x*2));txt('depth',fmt(c.y*2));txt('heightValue',fmt(c.p+state.depth+5+(c.frame?3.5:0)));
 txt('difference',c.frame?'金属版より幅・奥行ともに＋7 mm':c.ten?'一枚天板と、段差を保つ前後2枚の底板':'天板・底板ともに一枚板');
 txt('jointTitle',c.frame?'PA12で囲む蓋':'前後だけの内ヘリ');
 txt('jointDesc',c.frame?'一枚の天板と4枚の壁を黒いガードで囲み、前後の位置決め片で蓋を合わせます。':'天板と壁の凹凸をかみ合わせます。内ヘリは別板を切り出し、M5ねじ・ナット・外座金を各2組で固定します。');
 txt('standName',c.ten?'スタンド':'脚');txt('specialName',c.frame?'PA12ガード':'内ヘリ');
 for(let key in state.check)$(key).checked=state.check[key];
 k=arrange(state,refit);if(orient)direction(state.dir||'iso');if(cut)drawing();
}
function select(id){
 if(innerWidth<=900&&scrollY>150)window.scrollTo({top:0,behavior:'instant'});
 if(!Object.hasOwn(specs,id))return;
 if(specs[id].frame)lastMetal=id;
 state.id=id;state.check.detail=true;
 if(location.hash!=='#'+id)history.replaceState(null,'','#'+id);
 draw();
}
function setView(v){
 state.dir=v;direction(v);toggle('directions',v);
}
function mode(v){
 let change=false;$('unselect').click();
 if(v==='cover'){state.dir='cover';change=true}
 else if(state.dir==='cover'||state.mode==='cover'){state.dir='iso';change=true}
 if(v==='open'&&state.lift<5)state.lift=80;
 if(v==='explode'&&state.spread<1)state.spread=82;
 state.mode=v;draw({orient:change});
}
$('about').onclick=()=>{notes();$('info').showModal();$('info').scrollTop=0};
$('exit').onclick=()=>$('info').close();
$('info').addEventListener('click',e=>{if(e.target===$('info'))$('info').close()});
listen('families',v=>select(v==='metal'?lastMetal:v));listen('sizes',select);
listen('height',v=>{state.depth=+v;draw();if(innerWidth<=900&&(window.self!==window.top||scrollY>150))$('workspace').parentElement.scrollIntoView({block:'start'})});listen('directions',setView);listen('modes',mode);
listen('surfaceStyle',v=>{state.style=v;draw({refit:false})});
$('travel').oninput=e=>{
 const n=+e.target.value;
 if(state.mode==='explode')state.spread=n;
 else {state.mode=n>0?'open':'closed';state.lift=n}
 toggle('modes',state.mode);slider();k=arrange(state,true);
};
$('checks').onchange=e=>{state.check[e.target.id]=e.target.checked;draw({refit:false})};
$('section').onclick=()=>cutMode(!cut);$('closeSection').onclick=()=>cutMode(false);$('sep').oninput=drawing;
$('plus').onclick=()=>zoom(1.24);$('minus').onclick=()=>zoom(1/1.24);
$('reset').onclick=()=>setView(state.mode==='cover'?'cover':'iso');$('center').onclick=fit;
$('export').onclick=()=>download(k,state);
window.addEventListener('hashchange',()=>select(hashId()));
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&cut&&!$('info').open)cutMode(false)});
try{await setup(()=>{state.dir='';toggle('directions','')});draw({orient:true})}
catch(e){console.error(e);txt('loading','3Dを初期化できませんでした。ページを再読み込みしてください。')}
