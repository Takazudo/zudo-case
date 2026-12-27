import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { models } from "../src/navigation/metal-models.js";
import { extract, glb, stage } from "./lib/metal-stage.mjs";

const read = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(read(path));
const choices = json("project/current-selection.json").selections;
const docs = "src/content/docs";
const download = (path, title) =>
  '<PreviewLink path="' + path + '">' + title + "</PreviewLink>";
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
  const page = (slug, title, description, order, body) =>
    emit(
      docs + "/" + owner,
      slug + ".mdx",
      [
        "---",
        'title: "' + title + '"',
        'description: "' + description + '"',
        "sidebar_position: " + order,
        "---",
        "",
        "{/* GENERATED: node scripts/sync-metal-models.mjs */}",
        "",
        body.trim(),
        "",
      ].join("\n"),
    );
  const reference = key === "3u60";
  const intro =
    key === "10box-metal"
      ? "前後の3Uを段違いに置き、中央のダブルレールを共有します。底板は前後に分かれ、左右の脚と連結板で傾けられます。"
      : reference
        ? "305 mmのレール2本を使う単列ケースです。R6本体は丸穴でガードの嵌合は未確定です。R8は真上に外す載せ蓋の概念表示で、蓋の製作用データはありません。"
        : key === "7u40"
          ? "リュックでの運搬を想定し、3U＋3U＋1Uを同一平面に収めます。縦角にL金具はなく、前後板の端の直角とM5×8の掛かりは実機で確認が必要です。"
          : (key.startsWith("7")
              ? "3U＋3U＋1Uを同じ平面に並べます。"
              : "3Uの単列に幅広のモジュールを配置できます。") +
            (key.endsWith("84")
              ? "Gie-Tecのレールとストリップは現物の断面・長さの照合が必要です。"
              : "既存の305 mmレールを使い、側板に通気スリットはありません。冷却は実機で確認します。");
  const legacy = spec
    ? null
    : read(docs + "/metal-case/models/" + key + ".mdx");
  const table = spec
    ? [
        "| 項目 | 値 |",
        "|---|---|",
        "| 金属本体の幅 × 奥行 × 高さ | " + spec.metal_mm.join(" × ") + " mm |",
        "| レール | " +
          spec.rail.profile +
          "・" +
          spec.rail.stock_mm +
          " mm × " +
          spec.rail.quantity +
          "本 |",
        "| アルミ板（蓋込み） | " + spec.metal_plates_including_lid + "枚 |",
        "| PA12本体・蓋 | " + spec.pa12_body + "点・" + spec.pa12_lid + "点 |",
        "| 底のL金具 | " + spec.floor_brackets + "個 |",
        "| 板の加工穴 | " + spec.plate_holes + "か所 |",
      ].join("\n")
    : legacy.split("## 寸法と数量\n")[1].split("\n## ")[0].trim();
  const links = spec
    ? download(spec.download.path, "設計資料一式（ZIP）") +
      "\n\n組立STEPと parts.csv、hardware.csv を照合してください。"
    : reference
      ? legacy.split("\n").find((l) => l.startsWith("<PreviewLink"))
      : Object.entries(
          json("project/release-state.json").current_metal_7u40_candidate
            .packages,
        )
          .map(
            ([k, path]) =>
              "- " +
              download(
                path,
                {
                  source: "編集用ソースと出力",
                  pa12: "PA12一式",
                  "pa12-body": "PA12本体のみ",
                  aluminum: "アルミ板",
                  "home-print": "家庭印刷の丸座金",
                }[k],
              ),
          )
          .join("\n");
  page(
    "index",
    label,
    label + "の現行仕様と確認事項。" + revision,
    21 + index,
    [
      intro,
      ...(key === "3u84" ? [
        "左右の側板は奥行154 mm。上下に各1個、計4個のタブを両端から" + spec.side_tab_from_end_mm + " mm（Y=0）に置きます。上の丸穴は蓋を避けて3 mm下げたZ=74.5、下の長穴はZ=14.7です。レールの固定軸はY=±45 mmです。",
        "上のM5×8は公称掛かり1.5 mmです。締付時の端部の浮き、回転、滑りと強度は実機で確認が必要です。",
        download(registry.preview.path, "左右の側面図を拡大する"),
      ] : []),
      "**" +
        revision +
        "**　" +
        (reference ? "参考基準" : "設計レビュー候補") +
        "。現物未検証・未見積・製造未承認です。",
      "[3Dで確認する](./preview.mdx) ／ [部品とファイル](./files.mdx)",
      "## 寸法と数量",
      table,
      "[機種を比較する](../metal-case/models/comparison.mdx) ／ [発注前の確認](../metal-case/verification/before-order.mdx)",
    ].join("\n\n"),
  );
  page(
    "preview",
    "3Dプレビュー",
    label + "の本体、蓋、レールと分解表示。",
    10,
    [
      reference ? "R6本体＋R8概念蓋" : revision,
      '<ModelStage src="' +
        dir +
        '/assembly.stage.json" id="' +
        owner +
        '" title="' +
        (spec?.title ?? key.toUpperCase()) +
        '" height="clamp(24rem, 62svh, 36rem)" lang="ja" />',
      "シーンで本体・蓋・分解・レールを選びます。レイヤーでアルミ板とPA12の表示を切り替えられます。ドラッグで回転、ホイールやピンチで拡縮し、部品を選ぶとIDを確認できます。画面幅やレイヤー欄の開閉で一部が隠れたら、ツールバーの「全体」か、表示域にフォーカスして F キーで収め直せます。色と分解距離は識別用です。" +
        (key === "10box-metal"
          ? "「段差」で前後の高さ、「脚と底板」で脚2本と連結板2枚を確認してください。"
          : ""),
      "読み込めない場合は再読み込みするか、[部品とファイル](./files.mdx)から資料を確認してください。",
    ].join("\n\n"),
  );
  page(
    "files",
    "部品とファイル",
    label + "の" + revision + "の資料と表示部品。",
    20,
    [
      "**" + label + "**　" + revision + "。製造未承認です。",
      links,
      ...(key === "3u84" ? ["板穴30か所のうち長穴12か所。ASA座金50枚、M5×8は2本、M5×14は12本です。造形部品は合計74点です。"] : []),
      reference
        ? "R6本体の参考資料です。ガードは1.2 mmが主案、1.0 mmは比較用です。R8の蓋に製作用ファイルはありません。"
        : "同じ部品の別形式や部分セットを重複して数えないでください。",
      ...(key.endsWith("84")
        ? [
            download(
              "/downloads/candidate/metal-r03/gie-tec-84hp-A4.pdf",
              "84HPレールの実寸照合図（A4・100%印刷）",
            ),
          ]
        : []),
      "## 表示部品",
      "[3Dプレビュー](./preview.mdx)のレイヤー別の内訳です。表示メッシュの数は発注数量と異なる場合があります。",
      "| 区分 | 表示数 |\n|---|---:|\n" +
        JSON.parse(definition)
          .layers.map((l) => "| " + l.label + " | " + l.match.length + " |")
          .join("\n"),
    ].join("\n\n"),
  );
}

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
const designDir = docs + "/metal-case/design";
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
