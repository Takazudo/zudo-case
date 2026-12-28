import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { parseStageDefinition } from "@takazudo/zudo-model-stage";
import { glb, sha } from "../../scripts/lib/metal-stage.mjs";

const colors = {
  sheets: "848d98",
  guards: "414956",
  body: "505967",
  rail: "75828c",
  pcb: "307467",
  parts: "a8b4c5",
  polymer: "38b8af",
  small: "f99843",
  base: "626975",
  roof: "6e809d",
  edge: "516782",
  bolts: "a8b4c5",
  cap: "38b8af",
};
const labels = {
  sheets: "本体アルミ板",
  guards: "ガード",
  body: "本体樹脂板",
  rail: "レール",
  pcb: "基板",
  parts: "本体金具・スペーサー",
  polymer: "樹脂外座金 Ø15",
  small: "樹脂外座金 Ø12",
  base: "脚・スタンド",
  roof: "天板",
  edge: "蓋壁・連結板",
  bolts: "蓋金具・内座金",
  cap: "蓋樹脂外座金 Ø15",
};

function category(id, kind, depth, points, printed, role) {
  if (depth)
    return (
      { lidRoof: "roof", lidEdges: "edge", splice: "edge", polymer: "cap" }[
        kind
      ] ?? "bolts"
    );
  if (role === "基板") return "pcb";
  if (role === "レール・ストリップ") return "rail";
  if (role === "ガード") return "guards";
  if (kind === "polymer") {
    const spans = [0, 1, 2].map((axis) => {
      const a = points.filter((_, k) => k % 3 === axis);
      return Math.max(...a) - Math.min(...a);
    });
    const diameter = Math.round(Math.max(...spans));
    if (![12, 15].includes(diameter)) throw Error(id);
    return diameter === 12 ? "small" : "polymer";
  }
  if (role === "スペーサー" || /ねじ|ナット/.test(role)) return "parts";
  if (
    /fixer|padder|frame3u|pad3u/i.test(id) ||
    ["railPCB", "board"].includes(kind)
  )
    return "pcb";
  if (["rail", "rails", "sourceFrame", "strip"].includes(kind)) return "rail";
  if (["span", "corner"].includes(kind)) return "guards";
  if (["sides", "ends", "floor", "panels"].includes(kind))
    return printed ? "body" : "sheets";
  if (["guide", "feet"].includes(kind)) return "base";
  return "parts";
}

function definition(title, parts, bytes) {
  const groups = Object.groupBy(parts, (p) => p.layer);
  const layers = Object.entries(groups).map(([id, rows]) => {
    const { cat, depth } = rows[0];
    const lift = {
      roof: 120,
      edge: 65,
      cap: 75,
      bolts: 80,
      rail: 45,
      pcb: 35,
      base: -60,
      parts: -30,
    };
    return {
      id,
      label: (depth ? depth + " mm・" : "") + labels[cat],
      match: rows.map((p) => p.id),
      explode: [0, lift[cat] ?? -10, 0],
    };
  });
  const scenes = [];
  function scene(id, label, keep, extra = {}) {
    const hide = layers
      .filter((l) => !keep(groups[l.id][0]))
      .map((l) => [l.id, "hide"]);
    scenes.push({ id, label, layers: Object.fromEntries(hide), ...extra });
  }
  scene("body", "本体", (p) => !p.depth);
  for (const d of [30, 50]) {
    const name = d === 30 ? "浅蓋" : "深蓋";
    scene(
      "assembled" + d,
      name + " " + d + " mm",
      (p) => !p.depth || p.depth === d,
    );
    scene("lid" + d, name + "のみ", (p) => p.depth === d);
    scene("explode" + d, name + "・分解", (p) => !p.depth || p.depth === d, {
      explode: 1,
    });
  }
  {
    scene("rail", "レールと基板", (p) => ["rail", "pcb"].includes(p.cat));
    scene("bottom", "底面", (p) => !p.depth, { view: "bottom" });
    scene("side", "側面", (p) => !p.depth, { view: "right" });
  }
  const result = {
    version: 1,
    title,
    sources: [
      {
        id: "case",
        url: "assembly.glb",
        unit: "mm",
        up: "z",
        sha256: sha(bytes),
      },
    ],
    filters: [
      ["aluminium", "アルミ板", "アルミ板"],
      ["pa12", "PA12", "ガード"],
      ["print", "自宅造形", "自宅造形"],
      ["washers", "樹脂外座金", "樹脂外座金"],
    ]
      .map(([id, label, role]) => ({
        id,
        label,
        match: parts.filter((p) => p.role === role).map((p) => p.id),
      }))
      .filter((f) => f.match.length),
    layers,
    scenes,
    parts: Object.fromEntries(
      parts.map((p) => [
        p.id,
        {
          label: labels[p.cat] + " · " + p.id,
          facts: [
            ["部品ID", p.id],
            ["区分", p.role],
            ["組立", p.depth ? p.depth + " mm 蓋" : "本体"],
          ],
        },
      ]),
    ),
  };
  if (Object.keys(result.parts).length !== parts.length)
    throw Error("Duplicate assembly ID");
  parseStageDefinition(result);
  return result;
}

const [input, out] = process.argv.slice(2);
const records = JSON.parse(
  readFileSync(new URL("references.json", import.meta.url)),
);
mkdirSync(out);
for (const [i, { model }] of records.entries()) {
  const bytes = readFileSync(join(input, model, "native.gz"));
  const parts = JSON.parse(gunzipSync(bytes)).map(
    ([id, kind, h, role, p, indices]) => {
      const depth = Number(h);
      if (![0, 30, 50].includes(depth)) throw Error(id);
      const cat = category(id, kind, depth, p, i === 2 || i === 7, role);
      return {
        id,
        role,
        cat,
        p,
        i: indices,
        depth,
        layer: cat + (depth || ""),
        color: colors[cat],
      };
    },
  );
  if (parts.length !== [379, 383, 308, 389, 293, 327, 421, 279][i])
    throw Error(model + " part count");
  const payload = glb(parts);
  if (payload.length >= 25 * 1024 * 1024) throw Error("Asset size: " + model);
  const stage = definition(
    model === "printed-5mm" ? "zudo-block-v2-7U40HP" : model,
    parts,
    payload,
  );
  const dir = join(out, model);
  mkdirSync(dir);
  writeFileSync(join(dir, "assembly.glb"), payload);
  writeFileSync(
    join(dir, "assembly.stage.json"),
    JSON.stringify(stage, null, 2) + "\n",
  );
  console.log(model, parts.length, payload.length, sha(payload));
}
