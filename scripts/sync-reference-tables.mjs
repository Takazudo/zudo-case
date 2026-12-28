import { readFile, writeFile, mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function renderLegacyPages(spec) {
const pages = [];
const models = Object.values(spec.models);
const f = (n, d=3) => Number(n.toFixed(d)).toString();
const dims = a => a.map(n=>f(n)).join(" × ");
function page(rel,title,desc,pos,body) {
  const text=`---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(desc)}\nsidebar_position: ${pos}\n---\n\n{/* GENERATED: node scripts/sync-reference-tables.mjs / project/current-spec.json */}\n\n${body.trim()}\n`;
  pages.push({ rel: path.posix.join("src/content/docs/metal-case", rel), text });
}
let i=10;
for (const m of models) {
 const g=m.guards.t1p2, h=m.hardware_counts, l=m.lid_preview;
 const plates=m.plates.map(p=>`| ${p.part} | ${dims(p.size_mm)} | ${p.quantity} | ${p.holes_each} |`).join("\n");
 const catalog=g.catalog.map(p=>`| ${p.name} | ${p.quantity} | ${dims(p.dimensions)} | ${f(p.volumeCm3)} |`).join("\n");
 const candidate=m.candidate_revision ? `## ${m.candidate_revision}の製作候補（未承認）

7u40の旧候補データです（R10一式より前のR9系、未承認）。R6の本体形状を起点に、独立したアルミ板${m.candidate_body_summary.independent_plate_count}枚、ブラケット用の${m.candidate_body_summary.bracket_slot_count}か所の長穴候補（幅×全長 ${dims(m.candidate_body_summary.bracket_slot_size_mm)}mm、移動量候補 ±${f(m.candidate_body_summary.bracket_slot_candidate_travel_each_direction_mm)}mm）、レール固定用の丸穴${m.candidate_body_summary.rail_round_hole_count}か所を出力しています。長穴の方向・移動量、金具と座金の適合は製造判断・現物確認が残ります。

蓋はアルミ板${m.candidate_lid_summary.aluminum_plate_count}枚とPA12枠${m.candidate_lid_summary.pa12_frame_piece_count}部品の直線持ち上げ式です。蓋と本体のロックはなく、運搬時の外周バンドは別部品です。嵌合、ノブ・ケーブルの空間、枠の保持は未確認です。製造承認や価格確定を示すデータではありません。

${m.candidate_links ? m.candidate_links.map(x=>`<PreviewLink path="${x.path}">${x.label}</PreviewLink>`).join(' ／ ') : `<PreviewLink path="/downloads/candidate/7u40-r9-prototype-01-aluminum-NOT-APPROVED.zip">R9アルミ候補ZIP</PreviewLink> ／ <PreviewLink path="/downloads/candidate/7u40-r9-prototype-01-pa12-NOT-APPROVED.zip">R9 PA12候補ZIP</PreviewLink> ／ <PreviewLink path="/downloads/candidate/7u40-r9-prototype-01-coupons-NOT-APPROVED.zip">R9クーポン候補ZIP</PreviewLink> ／ <PreviewLink path="/previews/r9-prototype-01.html">R9プレビュー</PreviewLink>`}

${m.candidate_interface ? `基本案のガード外形は${dims(m.candidate_interface.t1p2.guard_exterior_mm)}mm、実肉厚1.2mm、ガード上端・蓋座面Z=${f(m.candidate_interface.t1p2.lid_seat_z_mm)}mm。天板は${dims(m.candidate_interface.t1p2.lid_plate_mm)}mm。ガード${m.candidate_guard_summary.t1p2.count}個で体積${f(m.candidate_guard_summary.t1p2.volume_cm3)}cm³（1.0mm案は${f(m.candidate_guard_summary.t1p0.volume_cm3)}cm³）。比較1.0mm案も専用の蓋を使います。[旧候補の詳細](../design/history/r9-fitfix-01.mdx)とBOMを確認してください。以下のR6/R8表と画像は履歴です。` : ''}

` : "";
 const candidateSection=candidate ? `\n\n${candidate.trim()}\n\n` : "\n\n";
 const holeNote=m.candidate_revision
   ? `R6は丸穴。R9候補は長穴${m.candidate_body_summary.bracket_slot_count}＋丸穴${m.candidate_body_summary.rail_round_hole_count}`
   : "R6の丸穴。長穴未反映";
 const description=m.candidate_revision
   ? `${m.id}のR6/R8基準と、旧・未承認の${m.candidate_revision}候補を示す。`
   : `本体はR6の名目CAD、載せ蓋はR8プレビュー。${m.id}の寸法と数量。`;
 page(`models/${m.id}.mdx`,m.label,description,i,`
## この機種

${m.id==='7u40'?'**主な確認対象。** リュックへ入れて運ぶ用途を重視する40HPの３列ケース。':'金属平板と独立レールの構造を使う。'} ${m.id==='3u60'?'レール２本の単列。':'3U＋3U＋1Uは同じ平面に並ぶ。上下二段のケースではない。'}

![R6の組立形状](/assets/images/r6/${m.id}-assembled.png)

## ${m.candidate_revision ? "R6基準の寸法と数量（履歴）" : "寸法と数量"}

| 項目 | 値 |
|---|---|
| 本体アルミ外形 W×D×H | **${dims(m.metal_mm)}mm** |
| 1.2mmガード込み（脚・外側金具を除く） | ${dims(g.outerEnvelopeMm)}mm |
| ガードと仮脚込み（外側金具を除く） | ${dims(g.feetIncludedEnvelopeMm)}mm |
| 実レール長 | ${f(m.rail_length_mm)}mm |
| レールユニット外幅 | ${f(m.rail_frame_width_mm)}mm |
| 全ユニットの前後包絡 | ${f(m.frame_depth_mm,6)}mm |
| 前後板の内面までの片側余白 | ${f(m.front_back_gap_to_metal_mm,6)}mm |
| 上端ガードまでの片側余白 | ${f(m.front_back_gap_to_guard_mm,6)}mm |
| レール本数 | ${h.rail} |
| ブラケット | ${h.panelBracket} |
| レールと外箱のM5締結 | ${h.mountBolt}点 |
| 内側8mmスペーサー／外側1mm座金 | 各${h.innerSpacer}個 |
| 板の穴合計 | ${m.panel_holes}（${holeNote}） |${candidateSection}## ${m.candidate_revision ? "R6基準のアルミ本体５枚" : "アルミ本体５枚"}

| 部品 | サイズmm | 枚数 | 穴数/枚 |
|---|---|---:|---:|
${plates}

材質候補A5052、t1.5、黒アルマイト。外形・板厚は現在の名目値。長穴、穴中心、公差、表面の許容状態を確定してから製作承認する。

## ${m.candidate_revision ? "R6ガード1.2mmの参考内訳" : "ガード1.2mmの内訳"}

| 部品 | 数量 | 単体の外接寸法mm | 単体体積cm³ |
|---|---:|---|---:|
${catalog}

合計**${g.partCount}個、${f(g.totalVolumeCm3)}cm³**。1.0mm版は**${f(m.guards.t1p0.totalVolumeCm3)}cm³**。STLは１個ずつ、数量を注文画面へ指定する。

<PreviewLink path="/downloads/reference/${m.id}-r6-guards-t1p2-NOT-RELEASED.zip">1.2mm STL一式</PreviewLink> ／ <PreviewLink path="/downloads/reference/${m.id}-r6-guards-t1p0-NOT-RELEASED.zip">1.0mm STL一式</PreviewLink> ／ <PreviewLink path="/downloads/reference/${m.id}-r6-aluminum-NOT-RELEASED.zip">アルミ参考データ</PreviewLink>

## 蓋はR8の表示寸法

天板：**${dims(l.lidPlateMm)}mm**。蓋の外周：${dims(l.lidOuterMm)}mm。蓋付き高さは脚・模式ねじ頭まで**${f(l.closedHeightIncludingFeetMm)}mm**。バンド・側面ナットの突出は別。

前後の段差を差し込み、真上へ外す。30mmのノブ用高さ、2mm厚の段差、差し込み12mm、片側0.7mmの隙間は現在のプレビュー条件で、実物のフィットを保証しない。

バンド一周の幾何概算：**${f(l.strapLoopGeometricEstimateMm)}mm**。バックルと重なり代は含めていない。

${m.candidate_revision
  ? `R8の寸法は表示用の基準です。7u40では旧候補${m.candidate_revision}の蓋板・PA12枠も出力していますが、嵌合と仕様は未確定です。R7のロック用枠・前後M3穴は採用しません。[R8プレビュー](../resources/current-preview.mdx)と[発注前ゲート](../verification/before-order.mdx)を確認する。`
  : "**この載せ蓋の製作用CADは未更新。** R7のロック用枠・前後M3穴を発注しない。[R8プレビュー](../resources/current-preview.mdx)と[発注前ゲート](../verification/before-order.mdx)を確認する。"}

## 根拠

R6の ${m.sources[0]} と [本体サマリー](/evidence/r6-family-summary.json)、[ガードmanifest](/evidence/${m.id}-t1p2-r6-guard-manifest.json)、[R8パラメータ](/evidence/r8-preview-parameters.json)から表を生成した。今回、新しいCADを検証した値ではない。
 `);
 i+=10;
}
const cmp=models.map(m=>`| ${m.label} | ${dims(m.metal_mm)} | ${dims(m.candidate_interface ? [...m.candidate_interface.t1p2.guard_exterior_mm,m.candidate_interface.t1p2.guard_envelope_height_mm] : m.guards.t1p2.outerEnvelopeMm)} | ${m.hardware_counts.panelBracket} | ${m.hardware_counts.mountBolt} | ${m.guards.t1p2.partCount} | ${f(m.candidate_guard_summary?.t1p2.volume_cm3 ?? m.guards.t1p2.totalVolumeCm3)} | ${m.candidate_revision ? `${m.candidate_revision}・未承認` : "—"} |`).join("\n");
page("models/comparison.mdx","３機種の比較","共通値と、機種によって増える板・金具・ガードを一覧にする。",40,`
## 本体比較（7U40は旧R9候補の値）

| 機種 | アルミ外形mm | ガード込みmm | 金具 | ケース固定M5 | ガード個数 | 1.2mm体積cm³ | R9候補 |
|---|---|---|---:|---:|---:|---:|---|
${cmp}

上表の7U40ガード寸法・体積は旧候補[R9-FITFIX-01](../design/history/r9-fitfix-01.mdx)の生成値で、R10一式の値ではありません。R9-FITFIX-01は未承認のまま残る旧候補です。3u60と7u60の数値はR6/R8基準です。

単位mm。ガード込みは脚・外側ナット・蓋・バンドを除く。３機種ともアルミの高さは91mm、レールの側面離隔は8mm、前後の全ユニットからの余白は約8mm。

## 共通部と差分

40HPは実STL長204mm、60HPは305mm。HPの比で引き延ばしていない。3U→7Uは前後方向を長くし、fixerを7Uへ交換、3U padder２個と1U padder１個を各側へ配置する。

3Uは16個の金具と４点の外箱固定、7Uは18個と10点。長い左右板の底辺には中央金具を追加する。ガードの分割数も12→16個へ変わる。

[3U60](./3u60.mdx) ／ [7U40](./7u40.mdx) ／ [7U60](./7u60.mdx)

## 蓋と運搬

全機種でR8の載せ蓋＋バンド２本を採用。蓋高さ30mm、閉じたモデルの高さ128.8mmは共通の表示条件だが、ノブ高さ・締付時の天板のたわみを確認して最終化する。

R8の天板サイズは各機種ページに示した。機種間で同じ部品として注文できるかは、完成したCADのファイルと数量を照合して決める。似た外形だけで同一品へまとめない。

出典：[R6サマリー](/evidence/r6-family-summary.json)、[R8パラメータ](/evidence/r8-preview-parameters.json)。
`);
const counts = (key)=>models.map(m=>m.hardware_counts[key]);
const row=(name,nums,note)=>`| ${name} | ${nums.join(' | ')} | ${note} |`;
const modelNote=fn=>models.map(m=>`${m.id}: ${fn(m)}`).join('；');
const bom=[row('本体アルミ板',counts('aluminumPanel'),modelNote(m=>m.candidate_revision?'R9候補・未承認':'t1.5、黒アルマイト候補')),row('L字ブラケット',counts('panelBracket'),'在庫20×20×16mm、厚2mm'),row('板接合用M5ネジ',counts('panelJointBolt'),'底面は頭を外向き'),row('板接合用ナット',counts('panelJointNut'),'品番・必要ねじ長は別確認'),row('板接合用座金',counts('panelJointWasher'),'モデル上の数量。実部品の厚さと受け面確認'),row('ユニット→ケースM5',counts('mountBolt'),'頭1.4mm、軸長未確定'),row('同ロックナット',counts('mountNut'),'外側'),row('内側8mmスペーサー',counts('innerSpacer'),'内外径は模式値を含む'),row('外側1mmナイロン座金',counts('outerWasher'),'ユニット固定用'),row('ゴム脚',counts('foot'),'φ10×高さ3mmは仮'),row('本体PA12ガード',models.map(m=>m.guards.t1p2.partCount),modelNote(m=>m.candidate_revision?'R9の1.2mm候補あり。保持・黒染め未確認':'1.2mm基本、黒染め候補')),row('蓋アルミ板',[1,1,1],modelNote(m=>m.candidate_revision?'R9で出力、嵌合未検証・未承認':'R8表示寸法、製作図未更新')),row('蓋PA12枠',[4,4,4],modelNote(m=>m.candidate_revision?'R9で4部品を出力、保持未確認・未承認':'R8の表示分割。発注数量は再CAD後に確定')),row('天板の組立M3',[8,8,8],'R7からの表示上の数量。長さ・ナット座を再確認'),row('外周バンド',[2,2,2],'品番未選定、開閉用のねじロックなし')].join('\n');
page('manufacturing/bom.mdx','ケース側BOM','レールユニットの費用を除き、本体・蓋・バンドを分けて管理する。',10,`
## ケース１台分の部品

以下の表はR6のhardwareCountsとR8の構成を基準に生成し、7u40のR9候補を注記したもの。予備率、破損、予備金具は含めていない。**発注承認済みBOMではなく、数量確認の起点**。

| 部品 | 3U60 | 7U40 | 7U60 | 仕様／状態 |
|---|---:|---:|---:|---|
${bom}

旧候補R9-FITFIX-01の材質別ZIP・試験片の数量は[R9-FITFIX-01](../design/history/r9-fitfix-01.mdx)を参照（R10一式の数量ではない）。1.2mm/1.0mmの蓋は専用で、C2の再利用部材（order_quantity=0）は重複発注しません。

## レール費用の除外

レール、fixer、padder、レール端固定ネジ、モジュール用ナット等のレールユニットの製作費は計算に入れない。数量の参考として、3Uはレール２本/fixer２枚/padder２枚、7Uはレール６本/fixer２枚/padder６枚をモデルに含む。

## まだ数量を確定しないもの

蓋組立用のナット・座金、ガード保持の接着材や爪、当たり材、バンド位置決め、梱包などは最終設計/品番が未確定。R7にあった蓋→本体のM3４本、ナット受けと圧縮スペーサー４個は最終方式には不要。

## 在庫と費用

手持ちL字金具は追加支払0円でも、製品原価には使用数×実仕入単価を入れる。その他の小物も画面上の形状から品番を推測して買わない。ケース側のM5で使う8mmスペーサーと外側座金はレール費用除外とは別に計上する。

出典：[R6サマリー](/evidence/r6-family-summary.json)、各機種のmodel-summary.json、<a href="/evidence/r8-original-readme.md">R8 README</a>。
`);
return pages;
}

// ---------------------------------------------------------------------------
// Per-model current tables. 3U60 keeps the R6 body + R8 lid baseline
// (legacy template). 7U40 is generated from the active selection
// (release-state current_metal_7u40_candidate, R15-NO-CORNER-BRACKETS-01 since 2026-12-24)
// and its parts manifest. The superseded R6/R9 7U40 tables and the old
// comparison/BOM rows are written to one archive page. Three R03
// candidates use project/metal-r03.json, including the current 7U60.
// ---------------------------------------------------------------------------
export const ARCHIVE_7U40 = "src/content/docs/archive/metal-case/models/7u40-r6-r9.mdx";

export async function loadCurrent7u40Inputs(root) {
  const read = async p => JSON.parse(await readFile(path.join(root, p), "utf8"));
  const release = await read("project/release-state.json");
  const pointer = release.current_metal_7u40_candidate;
  if (!pointer || pointer.model !== "7u40") throw new Error("release-state current_metal_7u40_candidate missing");
  const out = path.posix.dirname(pointer.manifest_path);
  const validation = await read(`${out}/validation.json`);
  const params = await read(`${path.posix.dirname(out)}/parameters.json`);
  const manifest = await read(pointer.manifest_path);
  const w = manifest.washers;
  return { routes: await read("project/doc-routes.json"), exposed: await read("project/exposed-rail.json"), r04: await read("project/metal-3u84-r04.json"), r03: await read("project/metal-r03.json"), pointer, manifest, validation, lid: manifest.lid_fasteners, envelope: params.body, feet: params.feet, lidParams: params.lid,
    washers: { outside: w.body_outside, brackets: w.bracket_inside, inside: w.body_upper_inside, lid: w.lid_wall } };
}

export function renderReferencePages(spec, current) {
  if (!current) throw new Error("renderReferencePages needs the current 7U40 inputs (loadCurrent7u40Inputs)");
  const legacy = renderLegacyPages(spec);
  const byRel = rel => legacy.find(p => p.rel === `src/content/docs/metal-case/${rel}`).text;
  const f = (n, d = 4) => Number(n.toFixed(d)).toString();
  const dims = a => a.map(n => f(n, 3)).join(" × ");
  const zen = n => String(n).replace(/[0-9]/g, d => String.fromCharCode(d.charCodeAt(0) + 0xfee0));
  const r03Source = "project/metal-r03.json";
  const r15Sources = "project/current-spec.json + project/release-state.json (current_metal_7u40_candidate)";
  const head = (title, desc, pos, sources = r15Sources + " + " + r03Source + " + project/metal-3u84-r04.json") => `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(desc)}\nsidebar_position: ${pos}\n---\n\n{/* GENERATED: node scripts/sync-reference-tables.mjs / ${sources} */}\n\n`;
  const { pointer: c, manifest, validation, lid, envelope, feet, lidParams, washers: wb } = current;
  const short = c.revision.replace(/^(R\d+)-.*-(\d+)$/, "$1-$2");
  const slug = c.revision.toLowerCase();
  const env = [envelope.width, envelope.depth, envelope.height];
  const counts = validation.counts;
  const m7 = spec.models["7u40"], h7 = m7.hardware_counts;
  if (c.revision !== manifest.revision || c.production_approved !== false || manifest.production_approved !== false) throw new Error("7U40 pointer/manifest mismatch or approval drift");
  const parts = manifest.parts;
  const sheets = parts.filter(p => p.category === "aluminum");
  const pa12 = parts.filter(p => p.category === "pa12");
  const washer = parts.find(p => p.id === "round-washer");
  const screws = Object.entries(manifest.body_screws.by_length_mm).map(([length,n]) => `M5×${length}を${n}本`).join("、");
  const nuts = `通常${counts.body_normal_nuts}＋ナイロンロック${counts.body_lock_nuts}`;
  const cut = c.sheet_cutouts;
  const group = list => {
    const out = new Map();
    for (const p of list) {
      const key = `${p.id.replace(/-(?:-?1--?1|-?1-1|fl|fr|bl|br|front|back|left|right)$/, "")}|${dims(p.dimensions_mm)}|${f(p.volume_mm3 / 1000)}`;
      const g = out.get(key) ?? { ids: [], names: [], dims: dims(p.dimensions_mm), vol: p.volume_mm3 / 1000, qty: 0 };
      g.ids.push(p.id); g.names.push(p.name); g.qty += p.quantity; out.set(key, g);
    }
    return [...out.values()];
  };
  const link = (p, label) => `<PreviewLink path="${p}">${label}</PreviewLink>`;
  const sheetRows = sheets.map(p => `| ${p.name} | ${dims(p.dimensions_mm)} | ${p.quantity} |`).join("\n");
  const pa12Rows = group(pa12).map(g => `| ${g.names.join("、")} | ${g.qty} | ${g.dims} | ${f(g.vol)} |`).join("\n");
  const pages = [];
  const push = (rel, text) => pages.push({ rel: `src/content/docs/metal-case/${rel}`, text });

  push("models/3u60.mdx", byRel("models/3u60.mdx"));
  const cases = Object.values({ ...current.r03.models, ...current.r04.models });
  const design = "../design/metal-r03.mdx";
  const modelLink = m => link(current.r03.preview.path + "#" + m.preview_fragment, m.title);
  const wide = current.r03.models["7u60-metal"];
  push("models/7u60.mdx", head("3U＋3U＋1U・60HP", "7U60の現行設計候補R03の寸法と数量。", 30, r03Source) + `
## この機種

[金属ケース R03](${design}) の設計レビュー候補です。3U＋3U＋1Uを同一平面に並べ、既存の305 mmレール6本を使います。実機未検証・未見積もり・製造未承認です。

## 寸法と数量

金属本体は ${dims(wide.metal_mm)} mm。蓋込みのアルミ板は${wide.metal_plates_including_lid}枚、底のL金具は${wide.floor_brackets}個です。

${modelLink(wide)} の3D表示 ／ ${link(wide.download.path, "設計資料ZIP")} ／ [ケース側BOM](../manufacturing/bom.mdx)

## アルミ本体５枚

R03では底のL金具だけで板を締結します。縦角の金具はありません。

## ガード1.2mmの内訳

1.2 mmは旧版の仕様です。R03の本体はPA12部品${wide.pa12_body}点で、側面の上下を各114.6 mmの2点に分けます。

## 蓋はR8の表示寸法

この見出しは旧版へのリンク用です。R03の蓋には同じZIPの蓋板と枠を組み合わせてください。

## 根拠

現行の形状と数量はR03の組立STEPと parts.csv を参照してください。旧R6本体・R8載せ蓋の値は[旧比較表](../../archive/metal-case/models/7u40-r6-r9.mdx)に残しています。
`);

  push("models/7u40.mdx", head("7U40・40HP", `7U40の現行設計候補${c.revision}の寸法と数量。製造承認ではない。`, 20, r15Sources) + `
## この機種

**主な確認対象。** リュックへ入れて運ぶ用途を重視する40HPの３列ケース。3U＋3U＋1Uは同じ平面に並ぶ。上下二段のケースではない。現行は**${c.revision}**（CAD上のレビュー候補・現物未検証・製造承認なし）。実際の組立と造形の結果を反映した版で、設計の説明は[${short}の設計候補](../design/${slug}.mdx)を参照。

${link(c.preview, `${short}の3Dプレビューを開く`)}

## 寸法と数量

| 項目 | 値 |
|---|---|
| 本体アルミ外形 W×D×H | **${dims(env)}mm** |
| アルミ板 | t${f(envelope.metal, 3)}、${c.quantities.aluminum}枚（本体${sheets.filter(p => p.id.startsWith("panel-")).length}＋蓋板${sheets.filter(p => p.id === "lid-plate").length}） |
| PA12部品 | ${c.quantities.pa12}個（本体${c.quantities.pa12_body}＋蓋${c.quantities.pa12_lid}）、最長辺${f(Math.max(...pa12.flatMap(p => p.dimensions_mm)), 3)}mm |
| PA12の実体積 | 本体${f(c.pa12_volume_cm3.body)}＋蓋${f(c.pa12_volume_cm3.lid)}＝**${f(c.pa12_volume_cm3.total)}cm³** |
| 金属L字ブラケット | ${counts.body_brackets} |
| L金具の曲げ外面から穴芯まで | ${f(manifest.bracket_bore_from_bend_mm, 3)} mm（定規写真による推定、両脚共通） |
| 本体ねじ位置 | ${counts.body_screw_sites}（長穴${cut.body_slots}：${dims(c.body_slot_mm)}mm、上端の丸穴${cut.body_upper_round_holes}：Ø${f(c.upper_round_hole_mm, 3)}、側板下中央の丸穴${cut.side_lower_centers}） |
| 本体ねじ | ${screws}（レール別） |
| 本体ナット | ${nuts}。通常は左右上端4本と下中央2本のみ。ねじの掛かりは要確認 |
| 板の切欠き合計 | ${cut.total}（本体長穴${cut.body_slots}＋本体上端の丸穴${cut.body_upper_round_holes}＋下中央${cut.side_lower_centers}＋レール丸穴${cut.rail_round_holes}＋蓋丸穴${cut.lid_round_holes}）。専用の吊り穴はない |
| 丸座金（家庭印刷ASA） | ${washer.name}、${washer.quantity}個（外側本体${wb.outside}＋上部内側本体${wb.inside}＋金具の下${wb.brackets}＋蓋の壁${wb.lid}） |
| 実レール長／レール本数 | ${f(m7.rail_length_mm, 3)}mm／${h7.rail}本（${short}も元のレール・fixer/padder PCB・8mmスペーサーを変更しない。値は台帳の7U40レール構成） |
| レールと外箱のM5締結 | ${counts.body_round_rail_holes}点（レール丸穴。ナットはケース外側、左右の中央2本はガードと共締め） |

## アルミ板${zen(c.quantities.aluminum)}枚

| 部品 | 外形 mm | 枚数 | ${c.previous_revision}との違い |
|---|---|---:|---|
${sheets.map(p => `| ${p.name} | ${dims(p.dimensions_mm)} | ${p.quantity} | ${p.changed_from_r14 ? "縦角の長穴4個をなくした" : "同一形状"} |`).join("\n")}

材質候補A5052、t1.5、黒アルマイト。専用の吊り穴はなく、アルマイトの吊り方法は未確認。

## PA12部品${c.quantities.pa12}個

| 部品 | 個数 | 単体の外接寸法 mm | 単体体積 cm³ |
|---|---:|---|---:|
${pa12Rows}

寸法はアセンブリ姿勢での書き出し値で、印刷姿勢の検証値ではない。体積はCADの実体積で、価格の見積ではない。現在価格は未見積（null）。

## 蓋（${short}）

アルミ蓋板1枚とPA12蓋枠${c.quantities.pa12_lid}個の直線持ち上げ式。四辺の内側ガイドが本体開口に入り（差込み${f(lidParams.locator_engagement, 3)}mm、厚さ${f(lidParams.locator_thickness, 3)}mm、上辺ガードとの公称隙間は片側${f(lidParams.locator_clearance, 3)}mm、上部ナット・座金用の下側開放の逃げ8か所）、運搬時は外周バンド２本で保持する。蓋のねじ（天板${lid.vertical_screws}＋壁${lid.horizontal_screws}）は蓋の部品どうしを留めるもので、本体へのロックではない。

## 根拠

${link(c.packages.source, `${short}の編集用ソースと出力`)}内の\`out/parts-manifest.json\`（sha256 \`${c.manifest_sha256}\`）と\`out/validation.json\`から生成した。名目CADの整合確認で、強度・耐久・現物の嵌合や製造承認を示すものではない。旧R6基準・R9候補の7U40表は[アーカイブ](../../archive/metal-case/models/7u40-r6-r9.mdx)に保存している。
`);

  const legacyCmp = s => s.match(/\| 機種 \| アルミ外形mm[\s\S]*?\n\n/)[0];
  const r6 = ["3u60"].map(id => spec.models[id]);
  const overview = id => "../../" + (id === "10box" ? "10box-metal" : "zudo-block-metal-" + id.replace("u","u-") + "hp") + "/index.mdx";
  const cmpRows = [
    ...r6.map(m => `| [${m.label}](${overview(m.id)}) | R6本体＋R8載せ蓋（基準） | ${dims(m.metal_mm)} | 5＋蓋（R8は表示のみ） | ${m.hardware_counts.panelBracket} | ${m.hardware_counts.mountBolt} | ガード${m.guards.t1p2.partCount}個（1.2mm） | ${f(m.guards.t1p2.totalVolumeCm3)} |`),
    `| [${m7.label}](${overview("7u40")}) | ${c.revision} | ${dims(env)} | ${c.quantities.aluminum}（本体${c.quantities.aluminum - 1}＋蓋1） | ${counts.body_brackets} | ${counts.body_round_rail_holes} | PA12 ${c.quantities.pa12}個（本体${c.quantities.pa12_body}＋蓋${c.quantities.pa12_lid}） | ${f(c.pa12_volume_cm3.total)} |`,
  ];
  const ordered = [...cmpRows, ...cases.map(m =>
    `| [${m.title}](${overview(m.preview_fragment)}) | ${m.preview_fragment === "3u84" ? "R04" : "R03"} | ${dims(m.metal_mm)} | ${m.metal_plates_including_lid} | ${m.floor_brackets} | ZIP参照 | PA12 本体${m.pa12_body}＋蓋${m.pa12_lid} | — |`)];
  push("models/comparison.mdx", head("６機種の比較", "機種ごとの現行版と、その版での板・金具・樹脂部品の数量。", 40) + `
## 本体比較（機種ごとの現行版）

| 機種 | 現行の版 | アルミ外形 W×D×H mm | アルミ板 | L字金具 | ケース固定M5 | 樹脂部品 | 樹脂体積 cm³ |
|---|---|---|---:|---:|---:|---|---:|
${ordered.join("\n")}

[R03の3機種と3U84 R04](${design})はレール長に25.4 mmを足した幅です。金具・ねじの内訳は各ZIPの hardware.csv を参照してください。体積欄の「—」は未掲載です。

機種ごとに現行の版が異なる。7U40は${short}の値、3U60はR6本体・R8載せ蓋の基準値で、互いの寸法・数量を流用しない。どの版も製造承認ではない。旧R9候補の7U40行は[アーカイブ](../../archive/metal-case/models/7u40-r6-r9.mdx#旧３機種比較（7u40はr9候補値）)に保存している。

## 共通部と差分

40HPは実STL長204mm、60HPは305mm。HPの比で引き延ばしていない。84HPは432mm。元のレール・fixer/padder PCB・8mmスペーサーで組むレールユニットを本体から独立させる。3U→7Uは前後方向を長くし、fixerを7Uへ交換、3U padder２個と1U padder１個を各側へ配置する。

3U60のR6基準は、本体を丸穴とL字金具（3U60は16個）とPA12ガードで組む。7U40の${short}は、PA12ガードの溝とリブで板を並べ、金属L字金具${counts.body_brackets}個とM5ねじ${counts.body_screw_sites}本で締める。長穴は${dims(c.body_slot_mm)}mm、上端${cut.body_upper_round_holes}か所は丸穴Ø${f(c.upper_round_hole_mm, 3)}。

## 蓋と運搬

全機種とも直線持ち上げ式の載せ蓋＋外周バンド２本。3U60はR8の表示用プレビューが基準で、製作用CADは未更新。7U40は${short}のアルミ蓋板とPA12蓋枠８個（四辺の内側ガイド）。ノブの高さ・締付時の天板のたわみ・実物の嵌合は未確認。

機種間で同じ部品として注文できるかは、完成したCADのファイルと数量を照合して決める。似た外形だけで同一品へまとめない。

出典：3U60は[R6サマリー](/evidence/r6-family-summary.json)と[R8パラメータ](/evidence/r8-preview-parameters.json)、7U40は${short}の\`out/parts-manifest.json\`と\`out/validation.json\`。
`);

  const row = (name, a, b, note) => `| ${name} | ${a} | ${b} | ${note} |`;
  const hc = id => spec.models[id].hardware_counts;
  const h3 = hc("3u60");
  const bomRows = [
    row("本体アルミ板", h3.aluminumPanel, sheets.filter(p => p.id.startsWith("panel-")).length, "A5052 t1.5、黒アルマイト候補"),
    row("蓋アルミ板", "R8表示のみ", sheets.filter(p => p.id === "lid-plate").length, `7U40は${short}の蓋板（M5 ${counts.lid_plate_bolt_holes}穴）`),
    row("L字ブラケット", h3.panelBracket, counts.body_brackets, "在庫20×20×16mm、厚2mm（実測）"),
    row("本体の板接合M5ネジ", h3.panelJointBolt, counts.body_screw_sites, `R6は丸穴。${short}は長穴${dims(c.body_slot_mm)}が${cut.body_slots}、上端の丸穴Ø${f(c.upper_round_hole_mm, 3)}が${cut.body_upper_round_holes}。下中央の丸穴は${cut.side_lower_centers}。公称CADは${screws}`),
    row("本体の板接合ナット", h3.panelJointNut, `${counts.body_screw_sites}（${nuts}）`, `${short}はすべて内側。M5×8の6本だけ通常ナット`),
    row("本体の座金", h3.panelJointWasher, `${wb.outside + wb.inside + wb.brackets}（外側${wb.outside}＋上部内側${wb.inside}＋金具の下${wb.brackets}）`, `${short}は家庭印刷ASA丸座金Ø15/Ø5/t1`),
    row("蓋の組立ねじ（M5×12モデル）", "未定", `${lid.vertical_screws + lid.horizontal_screws}（天板${lid.vertical_screws}＋壁${lid.horizontal_screws}）`, "蓋の部品どうしの締結。本体へのロックではない"),
    row("蓋のナイロンロックナット", "未定", lid.nuts, "蓋板と壁に使用"),
    row("蓋の壁の座金", "—", lid.round_washers, `${short}は家庭印刷ASA丸座金`),
    row("ユニット→ケースM5", h3.mountBolt, counts.body_round_rail_holes, `${short}の仮寸法は左右中央のみM5×22、ほか8本はM5×20`),
    row("同ナット", h3.mountNut, h7.mountNut, "ケース外側。7U40はナイロンロック"),
    row("内側8mmスペーサー", h3.innerSpacer, h7.innerSpacer, "内外径は模式値を含む"),
    row("外側1mmナイロン座金", h3.outerWasher, h7.outerWasher, "ユニット固定用"),
    row("ゴム脚", h3.foot, h7.foot, `仮寸法。${short}はØ${f(feet.diameter, 3)}×高さ${f(feet.height, 3)}mmを表示。高さ3mmの脚座に貼付`),
    row("PA12部品", `ガード${spec.models["3u60"].guards.t1p2.partCount}`, `${c.quantities.pa12}（本体${c.quantities.pa12_body}＋蓋${c.quantities.pa12_lid}）`, `黒染めPA12-HP候補。R6は1.2mmガード、${short}は溝付きガード・蓋枠`),
  ];
  const legacyBom = byRel("manufacturing/bom.mdx");
  const keep = h => legacyBom.slice(legacyBom.indexOf(`## ${h}`)).split(/\n(?=## )/)[0].trim();
  push("manufacturing/bom.mdx", head("ケース側BOM", "機種ごとの現行版で、レールユニットの費用を除き、本体・蓋・バンドを分けて管理する。", 10) + `
## ケース１台分の部品

機種ごとの現行版で生成した表。3U60はR6のhardwareCountsとR8の構成、7U40は[${c.revision}](../design/${slug}.mdx)の部品manifestと検証記録の数量。予備率、破損、予備金具は含めていない。**発注承認済みBOMではなく、数量確認の起点**。

| 部品 | 3U60（R6/R8） | 7U40（${c.revision}） | 仕様／状態 |
|---|---:|---:|---|
${bomRows.join("\n")}

7U40のファイル一式は${link(c.packages.pa12, "PA12")}、${link(c.packages.aluminum, "アルミ")}、${link(c.packages["home-print"], "家庭印刷の丸座金")}のZIP。各ZIPの\`START-HERE.md\`が数量と版の入口。STEP・STL・DXFは同じ部品の別形式で、数量を二重に数えない。

<span id="r03の4機種"></span>

## R03の3機種と3U84 R04

[設計候補の比較図](${design})と各ZIPの parts.csv、hardware.csv で内訳を照合します。10BOXの自宅造形の脚2本と連結板2枚は造形点数の外数です。

| 機種別ZIP | レール | 板（蓋込み） | PA12本体＋蓋 | 底のL金具 | 加工穴 | 造形点数 |
|---|---|---:|---:|---:|---:|---:|
${cases.map(m => `| ${link(m.download.path, m.title)} | ${m.rail.stock_mm} mm × ${m.rail.quantity} | ${m.metal_plates_including_lid} | ${m.pa12_body}＋${m.pa12_lid} | ${m.floor_brackets} | ${m.plate_holes} | ${m.print_audit.pieces} |`).join("\n")}

${keep("レール費用の除外")}

## まだ数量を確定しないもの

ガード保持の接着材や爪、当たり材、バンド位置決め、梱包などは最終設計／品番が未確定。[M5ねじ・ナットの寸法図と購入先](../../shared/fasteners.mdx)を参照。通常ナットの高さ、ねじ長の一部、ナイロン部への掛かりは現物確認が必要。蓋と本体をつなぐロック（旧R7のM3など）は採用していない。

${keep("在庫と費用")}
`);

  // Archive: superseded 7U40 R6-baseline / R9-candidate tables and the old comparison/BOM rows.
  const old7 = byRel("models/7u40.mdx").replace(/^---[\s\S]*?\n---\n\n\{\/\*[^\n]*\*\/\}\n\n/, "");
  const fixLinks = t => t.replaceAll("](../design/history/", "](../design/").replaceAll("](../resources/", "](../../../metal-case/resources/").replaceAll("](../verification/", "](../../../metal-case/verification/").replaceAll("](./3u60.mdx)", "](../../../metal-case/models/3u60.mdx)").replaceAll("](./7u40.mdx)", "](../../../metal-case/models/7u40.mdx)").replaceAll("](./7u60.mdx)", "](../../../metal-case/models/7u60.mdx)");
  const oldCmp = legacyCmp(byRel("models/comparison.mdx"));
  const oldBomTable = legacyBom.match(/\| 部品 \| 3U60 \| 7U40[\s\S]*?\n\n/)[0];
  pages.push({ rel: ARCHIVE_7U40, text: `---\ntitle: "旧7U40表（R6基準・R9候補）"\ndescription: "現行版に置き換わった7U40のR6基準の寸法・数量、R9-FITFIX-01候補、旧３機種比較とBOMの7U40列。"\nsidebar_position: 10\nsearch_exclude: true\n---\n\n{/* GENERATED: node scripts/sync-reference-tables.mjs / project/current-spec.json */}\n\n:::warning[アーカイブ（履歴）]\n\n7U40の旧表です。R6基準の値とR9-FITFIX-01候補の値は、R10一式とR11-BUILD-FEEDBACK-04を経て${c.revision}に置き換わりました。現在の作業には [7U40の現行の寸法と数量](../../../metal-case/models/7u40.mdx) と [ケース側BOM](../../../metal-case/manufacturing/bom.mdx) を使ってください。現行の設計候補はEXPOSED-RAIL-02です。\n\n:::\n\n${fixLinks(old7.trim())}\n\n## 旧３機種比較（7U40はR9候補値）\n\n${fixLinks(oldCmp.trim())}\n\n7U40の行はR9-FITFIX-01候補の生成値です。\n\n## 旧BOM（7U40はR6基準・R9候補注記）\n\n${oldBomTable.trim()}\n` });
  // Keep the earlier row calculations reproducible under their original anchors.
  for (const [index, page] of [...pages].entries()) {
    if (page.rel === ARCHIVE_7U40) continue;
    const candidate = current.exposed;
    if (candidate.production_approved !== false || candidate.revision !== "EXPOSED-RAIL-02") throw Error("露出レール台帳の版と承認状態を確認してください");
    const model = page.rel.match(/models\/(\du\d+)\.mdx$/)?.[1];
    const rows = Object.entries(candidate.models).filter(([id]) => model ? id === model + "-metal" : id.endsWith("-metal"));
    if (rows.length !== (model ? 1 : 6)) throw Error(page.rel);
    const table = rows.map(([id,m])=>{
      const owner = id === "10box-metal" ? id : "zudo-block-metal-" + id.slice(0,2) + "-" + id.slice(2,4) + "hp";
      const name = id === "10box-metal" ? "10BOX-metal" : id.slice(0,4).toUpperCase();
      return `| [${name}](../../${owner}/index.mdx) | ${m.revision} | ${m.wall_top_mm} | ${m.panel_z_mm} | ${m.roof_inside_mm.join(" / ")} | ${m.small_washers} | ${[0,30,50].map(d => m.brackets[d]).join(" / ")} | ${[0,30,50].map(d=>m.placements[d]).join(" / ")} | [部品表・CAD](../../${owner}/files.mdx) |`;
    }).join("\n");
    const split = page.text.indexOf("*/}") + 3;
    const archive = page.rel.replace("/docs/metal-case/", "/docs/archive/metal-case/");
    const record = current.routes.entries.find(e => "src/content/docs/" + e.canonical === archive);
    const archiveHead = page.text.slice(0, split)
      .replace(/^title: "/m, 'title: "旧版・')
      .replace(/^sidebar_position: .+$/m, "sidebar_position: " + (150 + index) + "\nsearch_exclude: true");
    const prior = page.text.slice(split)
      .replaceAll("](../../archive/metal-case/", "](../")
      .replaceAll("](../../shared/", "](../../../shared/")
      .replace(/\]\(\.\.\/\.\.\/(zudo-block-metal-|10box-metal)/g, "](../../../$1");
    pages.push({ rel: archive, text: archiveHead + `

:::warning[アーカイブ（履歴）]

掲載時点の数量と設計です。現在の仕様は[EXPOSED-RAIL-02](../../../metal-case/models/comparison.mdx)で確認してください。

:::${prior}` });
    const intro = page.text.slice(0,split)
      .replace(/^description:.*$/m, 'description: "EXPOSED-RAIL-02の取付寸法、配置数と部品表。"')
      .replace(/sync-reference-tables.mjs \/ .+? \*\/}/, "sync-reference-tables.mjs / project/exposed-rail.json */}");
    const anchors = record.anchors.map(id => `<span id="${id}"></span>`).join("\n");
    const oldLink = path.posix.relative(path.posix.dirname(page.rel), archive);
    page.text = intro + `

## ${page.rel.endsWith("/comparison.mdx") ? "本体比較（機種ごとの現行版）" : "設計候補 EXPOSED-RAIL-02"}

金属3U・7UはEXPOSED-RAIL-02です。取付軸を保ったまま四方の壁を1.5延ばし、上縁を切り欠かずに座金との隙間を確保します。10BOX-metalはEXPOSED-RAIL-01を継続します。全機種でレールを露出させ、浅蓋と深蓋を自宅造形します。単位はmmです。パネル表面から天板内面まで30または50で、浅蓋と深蓋は択一です。配置数は表示部品の数で、発注数量は未確定です。

| 機種 | 版 | 上縁Z | パネル面Z | 天板内面Z 浅 / 深 | 外径12の樹脂外座金数 | L金具 本体 / 浅 / 深 | 配置数 本体 / 浅 / 深 | 資料 |
|---|---|---:|---:|---:|---:|---:|---:|---|
${table}

ZIPのBOM.csvは配置ごと、quantities.csvは原型と用途ごとの数量です。lid_mmの0に30または50の一方を加えます。home_printが1の原型をprint-parts.csvに収録しています。製造未承認です。

${anchors}
${page.rel.endsWith("/comparison.mdx") ? "" : '<span id="設計候補-exposed-rail-01"></span>\n'}
[旧版の表（アーカイブ）](${oldLink})
`;
  }
  return pages;
}

async function main() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--check")) {
    console.error("Usage: node scripts/sync-reference-tables.mjs [--check]");
    process.exitCode = 2;
    return;
  }

  const spec = JSON.parse(await readFile(path.join(root, "project/current-spec.json"), "utf8"));
  const pages = renderReferencePages(spec, await loadCurrent7u40Inputs(root));

  if (args.includes("--check")) {
    const drifted = [];
    for (const { rel, text } of pages) {
      try {
        const current = await readFile(path.join(root, rel), "utf8");
        if (current !== text) drifted.push(`${rel} (out of sync)`);
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
        drifted.push(`${rel} (missing)`);
      }
    }

    if (drifted.length) {
      console.error("Generated pages differ from their source registries:");
      for (const rel of drifted) console.error(`- ${rel}`);
      console.error("Run node scripts/sync-reference-tables.mjs to regenerate them.");
      process.exitCode = 1;
      return;
    }

    console.log("OK: generated reference pages match project/current-spec.json, project/metal-r03.json, project/metal-3u84-r04.json and the selected 7U40 inputs.");
    return;
  }

  for (const { rel, text } of pages) {
    const destination = path.join(root, rel);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, text);
  }
  console.log(`Generated ${pages.length} reference pages from project/current-spec.json, project/metal-r03.json, project/metal-3u84-r04.json and the selected 7U40 inputs.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  await main();
}
