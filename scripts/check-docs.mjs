import { loadRouteMap } from './sync-doc-routes.mjs';
import { checkPlateGeometry } from './lib/ledger-checks.mjs';
import { checkProjectState } from './lib/state-checks.mjs';
import { extractDocumentUrls } from './lib/preview-links-check.mjs';
import { PRODUCTION_PREVIEW_ORIGIN } from './lib/preview-origin.mjs';
import { checkNavigationOrder, checkRouteMap } from './lib/doc-structure-checks.mjs';
import { checkR11Contract } from './lib/r11-contract.mjs';
import { checkR12Contract } from './lib/r12-contract.mjs';
import { checkR13Contract } from './lib/r13-contract.mjs';
import { checkR14Contract } from './lib/r14-contract.mjs';
import { checkR15Contract, R15_REVISION } from './lib/r15-contract.mjs';
import { readFile, readdir, mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const docs=path.join(root,'src/content/docs');
const errors=[], warnings=[], nav=[];let localLinks=0;
const assert=(v,s)=>{if(!v)errors.push(s);};
const near=(a,b)=>Math.abs(a-b)<0.00002;
const json=async p=>JSON.parse(await readFile(path.join(root,p),'utf8'));
async function exists(p){try{await access(p);return true;}catch{return false;}}
async function walk(p){let out=[];for(const e of await readdir(p,{withFileTypes:true})){const q=path.join(p,e.name);if(e.isDirectory())out.push(...await walk(q));else if(e.name.endsWith('.mdx'))out.push(q);}return out.sort();}
const all=await walk(docs), groups=new Map();
for(const p of all){
 const rel=path.relative(docs,p).split(path.sep).join('/'), text=await readFile(p,'utf8');
 const match=text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
 if(!match){errors.push(`${rel}: frontmatterなし`);continue;}
 const fm={};
 for(const ln of match[1].split('\n')){const m=ln.match(/^(title|description|sidebar_position|unlisted|search_exclude):\s*(.+)$/);if(!m)continue;try{fm[m[1]]=JSON.parse(m[2]);}catch{fm[m[1]]=m[2];}}
 assert(typeof fm.title==='string'&&fm.title.length>0,`${rel}: title必須`);
 assert(typeof fm.description==='string'&&fm.description.length>0,`${rel}: description必須`);
 assert(typeof fm.sidebar_position==='number',`${rel}: sidebar_positionは数値`);
 nav.push({path:rel,...fm,body:text.slice(match[0].length)});
 const parent=path.dirname(rel);if(!groups.has(parent))groups.set(parent,[]);groups.get(parent).push(rel);
 let fenced=false, admonitions=0;const content=[];
 for(const line of text.slice(match[0].length).split('\n')){
  if(/^\s*```/.test(line)){fenced=!fenced;continue;}if(fenced)continue;
  if(/^\s*:::\s*(?:warning|note|tip|danger|info)/.test(line))admonitions++;
  else if(/^\s*:::\s*$/.test(line))admonitions--;
  assert(admonitions>=0,`${rel}: admonition閉じ過ぎ`);
  assert(!/^#\s/.test(line),`${rel}: H1はfrontmatterで生成`);
  content.push(line);
 }
 assert(!fenced,`${rel}: コードフェンス未閉鎖`);assert(admonitions===0,`${rel}: admonition未閉鎖`);
 const body=content.join('\n');
 assert(!/sandbox:\/|\/workspace\/scratch\/|\/mnt\/data\//.test(body),`${rel}: 実行環境固有URLが本文に残る`);
 const urls=extractDocumentUrls(body);
 for(let u of urls){
  if(u.startsWith(`${PRODUCTION_PREVIEW_ORIGIN}/`)) u=new URL(u).pathname;
  if(/^(?:https?:|mailto:|data:|#)/i.test(u))continue;
  u=decodeURIComponent(u.split(/[?#]/)[0]);if(!u)continue;
  let dest=u.startsWith('/')?path.join(root,'public',u.slice(1)):path.resolve(path.dirname(p),u);
  if(u.startsWith('/docs/')){const route=u.slice(6).replace(/\/$/,'');const c=[path.join(docs,route+'.mdx'),path.join(docs,route,'index.mdx')];dest=(await exists(c[0]))?c[0]:c[1];}
  localLinks++;assert(await exists(dest),`${rel}: リンク先なし ${u}`);
 }
}
// Every directory needs its category index. Sibling ordering is checked per
// parent: a category index takes part in its parent's ordering, and unlisted
// compatibility pages are excluded from navigation ordering.
for (const parent of groups.keys())
 if(parent!=='.')assert(await exists(path.join(docs,parent,'index.mdx')),`${parent}: カテゴリーindex.mdxなし`);
errors.push(...checkNavigationOrder(nav));
errors.push(...checkRouteMap(nav, await loadRouteMap(root)));
const s=await json('project/current-spec.json'), release=await json('project/release-state.json');
errors.push(...checkPlateGeometry(s));
for(const [key,m]of Object.entries(s.models)){
 const a=s.adopted,t=m.metal_thickness_mm;
 assert(near(m.metal_mm[0],m.rail_length_mm+4*a.pcb_thickness_mm+2*a.side_spacer_mm+2*t),`${key}: 積層幅不一致`);
 assert(m.plates.reduce((n,p)=>n+p.quantity,0)===5,`${key}: 本体は5枚`);
 assert(m.plates.reduce((n,p)=>n+p.quantity*p.holes_each,0)===m.panel_holes,`${key}: パネル穴数不一致`);
 assert(m.joint_holes+m.hardware_counts.mountBolt===m.panel_holes,`${key}: 締結数不一致`);
 assert(m.hardware_counts.panelBracket*2===m.joint_holes,`${key}: ブラケットと接合穴数不一致`);
 for(const [v,g]of Object.entries(m.guards)){
  assert(g.catalog.reduce((n,p)=>n+p.quantity,0)===g.partCount,`${key}/${v}: ガード数量不一致`);
  assert(near(g.catalog.reduce((n,p)=>n+p.quantity*p.volumeCm3,0),g.volumeCm3),`${key}/${v}: ガード体積不一致`);
 }
}
const q=await json('project/quote-records.json');
const gates=await json('project/open-issues.json');
errors.push(...await checkProjectState({root,spec:s,release,quotes:q,gates}));
// The legacy R6/R8 spec invariants above stay for every spec model; the active 7U40 selection is R15-01.
// R11-04 (superseded, the set that was built) stays verified as an imported record.
errors.push(...checkR13Contract(root).map(e=>`R13契約: ${e}`));
errors.push(...checkR15Contract(root).map(e=>`R15契約: ${e}`));
errors.push(...checkR14Contract(root).map(e=>`R14契約（保存記録）: ${e}`));
errors.push(...checkR12Contract(root).map(e=>`R12契約（保存記録）: ${e}`));
errors.push(...checkR11Contract(root).map(e=>`R11契約（保存記録）: ${e}`));
{
 const cur=release.current_metal_7u40_candidate, sel=(await json('project/current-selection.json')).selections.find(x=>x.project==='metal-case'&&x.model==='7u40');
 assert(cur?.revision===R15_REVISION,`release-state.current_metal_7u40_candidate は ${R15_REVISION} であること`);
 assert(cur?.production_approved===false,'R15-01は製造承認ではない（production_approved:false）');
 assert(cur?.prices?.current_total_jpy===null,'R15-01の価格は未見積（null）');
 assert(sel?.revision===cur?.revision,'current-selection.json の7U40がrelease-stateの現行選択と不一致');
 assert(sel?.current_doc===cur?.current_doc&&await exists(path.join(docs,cur?.current_doc??'missing')),'7U40の現行ページがrelease-stateと一致し、存在すること');
 assert(release.current_fullset_candidate?.revision==='R10-FULLSET-01','旧来のcurrent_fullset_candidateはR10記録のまま');
}
nav.sort((a,b)=>a.path.localeCompare(b.path));
// Generated inventory of document paths (not the live sidebar configuration).
await writeFile(path.join(root,'project/navigation.json'),JSON.stringify(nav.map(({body,...x})=>x),null,2)+'\n');
const report={checkedAt:new Date().toISOString(),tool:'dependency-free static/document consistency check',
 officialZudoDocBuild:'not-run-in-this-check',mdxCompiler:'not-run-in-this-check',
 mdxPages:all.length,listedPages:nav.filter(x=>x.unlisted!==true).length,compatibilityPages:nav.filter(x=>x.unlisted===true).length,categories:groups.size,localLinksChecked:localLinks,errors,warnings,
 note:'リンク先の存在・frontmatter・数量/寸法の算術を確認。MDXコンパイル、機構の強度・干渉、発注適合の検証ではありません。'};
await mkdir(path.join(root,'project/validation'),{recursive:true});
await writeFile(path.join(root,'project/validation/static-check.json'),JSON.stringify(report,null,2)+'\n');
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else console.log(`OK: ${all.length} MDX（正式${nav.filter(x=>x.unlisted!==true).length}・互換${nav.filter(x=>x.unlisted===true).length}） / ${groups.size}カテゴリ / ${localLinks}内部リンク。公式ビルド・MDXコンパイルはこの検査の対象外です。`);
