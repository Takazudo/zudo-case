import { syncCandidates } from "./lib/exposed-docs.mjs";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { models } from "../src/navigation/metal-models.js";
import { extract, glb, stage } from "./lib/metal-stage.mjs";

const read = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(read(path));
const choices = json("project/current-selection.json").retained_metal_selections;
const docs = "src/content/docs";
const download = (path, title) => '<PreviewLink path="' + path + '">' + title + "</PreviewLink>";
function emit(dir, file, data) {
  const path = dir + "/" + file;
  if (process.argv.includes("--check")) {
    if (!readFileSync(path).equals(Buffer.from(data)))
      throw Error("再生成が必要です " + path);
    return;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, data);
}
for (const [index, model] of models.entries()) {
  const { key, owner, label } = model;
  const choice = choices.find(
    (s) => s.project === "metal-case" && s.model === key,
  );
  const registry = model.registry && json(model.registry);
  const spec = registry?.models[choice.registry.key.split(".")[1]];
  if (
    choice.production_approved !== false ||
    (registry &&
      (!spec || model.registry !== choice.registry.file ||
        registry.production_approved !== false ||
        registry.revision !== choice.revision))
  )
    throw Error("選択台帳と機種が一致しません " + key);
  const revision = choice.revision;
  if (key === "3u84") {
    const root = "engineering/metal-3u84-r04/";
    emit("public/downloads/candidate/metal-3u84-r04", "3u84-metal-r04.zip", readFileSync(root + "3u84-metal-r04.zip"));
    emit("public/previews", "metal-3u84-r04.html", `<!doctype html>
<html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>3U84 R04 左右側面図</title>
<style>body{font:1rem/1.6 sans-serif;margin:4%;color:#182638}svg{width:100%;height:auto}</style>
<h1>3U84 R04 左右側面図</h1>
<p>左右とも、上下のタブ各1個を端から77 mmの位置に配置。橙はガード、青はレールの締結位置です。現物未検証・未見積・製造未承認。</p>
${read(root + "out/3u84-metal/sides.svg")}</html>
`);
  }
  const parts = extract(model, registry, choice);
  if (spec && parts.length !== spec.assembly_solids)
    throw Error("部品数 " + key);
  const bytes = glb(parts);
  const dir = "/models/" + owner + "/" + revision.split(" ")[0].toLowerCase();
  emit("public" + dir, "assembly.glb", bytes);
  const definition = stage(label, parts, bytes);
  emit("public" + dir, "assembly.stage.json", definition);
}
syncCandidates(models,emit);

// The shared comparison combines the selected revisions, never all rows of an old audit.
const auditInputs = new Map([
  ["METAL-R03", "public/downloads/candidate/metal-r03/print-audit.csv"],
  ["METAL-3U84-R04", "engineering/metal-3u84-r04/out/print-audit.csv"],
]);
const auditUrl = "/downloads/candidate/metal-current/print-audit.csv";
const csv = [];
const table = [];
let pieces = 0;
for (const choice of choices.filter(s => s.project === "metal-case" && auditInputs.has(s.revision))) {
  const registry = json(choice.registry.file);
  const id = choice.registry.key.split(".")[1];
  const { title, print_audit: audit } = registry.models[id];
  const [header, ...lines] = read(auditInputs.get(choice.revision)).trimEnd().split(/\r?\n/);
  if (!csv.length) csv.push(header);
  const rows = lines.filter(line => line.startsWith(id + ","));
  const count = rows.reduce((sum, line) => sum + Number(line.split(",")[2]), 0);
  if (csv[0] !== header || registry.revision !== choice.revision ||
      rows.length !== audit.files || count !== audit.pieces)
    throw Error("造形監査と現行台帳の不一致 " + id);
  csv.push(...rows);
  pieces += count;
  const longest = key => audit.longest_by_group_mm["PA12/" + key + "-"].toFixed(1);
  table.push(`| ${title} | ${longest("body")} | ${longest("lid")} | ${audit.max_box_diagonal_mm.toFixed(2)} | ${count} |`);
}
if (table.length !== 4) throw Error("造形監査は4機種必要です");
emit("public/downloads/candidate/metal-current", "print-audit.csv", csv.join("\n") + "\n");
const designDir = docs + "/archive/metal-case/design";
const design = read(designDir + "/metal-r03.mdx");
const block = /\{\/\* BEGIN print-audit \*\/\}[\s\S]*?\{\/\* END print-audit \*\/\}/;
if (!block.test(design)) throw Error("造形監査の生成範囲がありません");
const files = csv.length - 1;
emit(designDir, "metal-r03.mdx", design.replace(block, `{/* BEGIN print-audit */}

| 機種 | 本体最長辺 | 蓋最長辺 | 最大対角線 | 検査点数 |
|---|---:|---:|---:|---:|
${table.join("\n")}

検査したSTLは${files}ファイル、各機種1台分で計${pieces}点です。自宅造形の脚と連結板は別に2ファイル、4点です。造形後の反りや、重ねた部分の収まりは試作で確認します。

${download(auditUrl, "全" + files + "ファイルの寸法と数量を見る（CSV）")}

{/* END print-audit */}`));
