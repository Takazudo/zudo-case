import { selection, lookup, asset, models } from "./contract.js";
import { viewer, load } from "./scene.js";
const $ = (q) => document.querySelector(q);
const material = $("#material"),
  model = $("#model"),
  lid = $("#lid"),
  canvas = $("canvas"),
  image = $("img"),
  out = $("output"),
  metrics = $("#metrics"),
  parts = $("#parts");
const labels = {
  "printed-5mm": "7U40 v2",
  "tenbox-v2": "10BOX-v2",
  "10box-metal": "10BOX-metal",
};
const label = (id) =>
  labels[id] ?? id.replace("-metal", "").toUpperCase() + "HP";
function options(id) {
  model.replaceChildren(
    ...models[material.value].map((x) => new Option(label(x), x)),
  );
  if (models[material.value].includes(id)) model.value = id;
}
function add(parent, tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
const format = (v) =>
  v == null
    ? "対象外"
    : typeof v === "object"
      ? Object.entries(v)
          .map(([k, x]) => (isNaN(k) ? k + " " : "") + format(x))
          .join("、") || "なし"
      : String(v);
const cache = new Map();
let seq = 0,
  view,
  row,
  state,
  version,
  mode;
function reset() {
  canvas.hidden = image.hidden = true;
  delete canvas.dataset.ready;
  out.hidden = false;
  out.textContent = "読み込み中…";
}
function error(e) {
  reset();
  view?.clear();
  out.textContent = "表示できません。" + e.message;
}
function describe() {
  const reference = state.reference;
  const columns = reference ? [row.before] : [row.before, row.after];
  add(metrics, "p", row.sourceRevision + " ／ " + row.lidMm + " mm");
  if (reference) {
    add(metrics, "p", "板同士で固定するため追加の枠は対象外です。");
    const link = add(
      metrics,
      "a",
      (state.material === "printed" ? "アクリル" : "自宅造形") +
        "の同じ機種と比較",
    );
    link.href =
      "#" +
      (state.material === "printed" ? "acrylic" : "printed") +
      "_" +
      state.id +
      "_" +
      state.lidMm;
  }
  add(metrics, "h3", "板の露出率と部品数");
  const table = add(metrics, "table", "");
  function line(values, tag = "td") {
    const tr = add(table, "tr", "");
    values.forEach((v) => add(tr, tag, format(v)));
  }
  line(reference ? ["項目", "現行"] : ["項目", "現行", "細枠案"], "th");
  const panels = columns.map((c) =>
    Object.fromEntries(
      Object.entries(c.panels ?? {}).map(([k, p]) => [p.id ?? p.name ?? k, p]),
    ),
  );
  for (const key of new Set(panels.flatMap(Object.keys))) {
    line([
      key,
      ...panels.map((set) => {
        const p = set[key];
        return p?.visiblePct == null
          ? (p?.reason ?? "対象外")
          : Number(p.visiblePct).toFixed(1) + "%";
      }),
    ]);
  }
  for (const [name, key] of [
    ["ガード", "guardCount"],
    ["穴", "holeCount"],
    ["ネジ", "screwCount"],
  ])
    line([name, ...columns.map((c) => c[key])]);
  if (!reference) {
    add(metrics, "h3", "穴の変更候補");
    add(
      metrics,
      "p",
      format(row.after.changes ?? row.after.holeChanges ?? row.after.reason),
    );
  }
  const more = add(metrics, "details", "");
  add(more, "summary", "確認項目と制約");
  for (const value of [row.checks, row.limitations])
    add(more, "p", format(value));
  if (reference) return;
  add(parts, "h3", "試作部品と造形姿勢");
  for (const p of row.parts.filter((x) => x.stl)) {
    const card = add(parts, "details", "");
    add(card, "summary", p.id + " × " + p.qty);
    add(card, "p", "外形 mm　" + format(p.bboxMm));
    add(card, "p", "分割　" + format(p.splitReason ?? "なし"));
    for (const [which, title] of [
      ["front", "表（＋Z）"],
      ["back", "裏（ベッド側）"],
    ]) {
      add(card, "button", title).onclick = () => {
        display(which, false, p.stl);
        $("#stage").scrollIntoView({ block: "center" });
      };
    }
    add(card, "br", "");
    for (const key of ["stl", "step", "glb"])
      if (p[key]) {
        const link = add(card, "a", key.toUpperCase() + " ↓　");
        link.href = asset(p[key], state.manifest);
        link.download = "";
        if (key === "stl") link.dataset.sha256 = p.sha256;
      }
    add(card, "p", "SHA-256　" + p.sha256);
  }
}
async function display(next, keep = false, print) {
  if (!row) return;
  const n = ++seq;
  const part = print && row.parts.find((p) => p.stl === print);
  $("#caption").textContent = part
    ? part.id + " · " + (next === "front" ? "表（＋Z）" : "裏（ベッド側）")
    : "";
  mode = next;
  reset();
  for (const b of document.querySelectorAll(".bar button"))
    b.setAttribute(
      "aria-pressed",
      String(!print && [mode, version].includes(b.value)),
    );
  try {
    const resolve = (p) => asset(p, state.manifest);
    const v = row.views[version];
    if (["upper", "lower"].includes(mode)) {
      image.src = resolve(v?.[mode] ?? row.views[mode]?.[version]);
      await image.decode();
      if (n !== seq) return;
      image.alt = (mode === "upper" ? "上" : "下") + "小口の断面";
      image.hidden = false;
    } else {
      view ??= viewer(canvas);
      const group = await load(
        print ?? v?.scene ?? v,
        resolve,
        mode,
        state.material === "acrylic",
      );
      if (n !== seq) {
        view.dispose(group);
        return;
      }
      canvas.hidden = false;
      view.show(group, mode, keep);
      canvas.dataset.ready =
        state.key + "/" + state.lidMm + "/" + version + "/" + mode;
    }
    out.hidden = true;
  } catch (e) {
    if (n === seq) error(e);
  }
}
async function change() {
  const n = ++seq;
  reset();
  row = null;
  $("#caption").textContent = "";
  metrics.replaceChildren();
  parts.replaceChildren();
  $("#name").textContent = "比較条件";
  if (!location.hash) history.replaceState(null, "", "#metal_7u40-metal_30");
  $("#share").href = location.href;
  try {
    state = selection(location.hash);
    material.value = state.material;
    options(state.id);
    lid.value = state.lidMm;
    $("#name").textContent =
      material.selectedOptions[0].text + " · " + label(state.id);
    $("#versions button[value=after]").hidden = state.reference;
    version = state.reference ? "before" : "after";
    if (!cache.has(state.manifest)) {
      const res = await fetch(state.manifest);
      if (!res.ok) throw Error("台帳を読み込めません");
      const data = await res.json();
      if (n !== seq) return;
      cache.set(state.manifest, data);
    }
    row = lookup(cache.get(state.manifest), state);
    describe();
    display("seat");
  } catch (e) {
    if (n === seq) {
      row = null;
      error(e);
    }
  }
}
options();
$("form").onchange = (e) => {
  if (e.target === material) options(model.value);
  location.hash = [material.value, model.value, lid.value].join("_");
};
$("#versions").onclick = (e) => {
  if (!row || !e.target.value) return;
  version = e.target.value;
  const printing = ["front", "back"].includes(mode);
  display(printing ? "seat" : mode, !printing && !canvas.hidden);
};
$("#modes").onclick = (e) => {
  if (e.target.value)
    display(e.target.value === "fit" ? "seat" : e.target.value);
};
window.onhashchange = change;
change();
