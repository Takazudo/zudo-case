export const framed = [
  "7u40-metal",
  "7u60-metal",
  "7u84-metal",
  "3u60-metal",
  "3u84-metal",
  "10box-metal",
];
const boards = ["printed-5mm", "tenbox-v2"];
export const models = {
  metal: framed,
  acrylic: [...framed, ...boards],
  printed: boards,
};
export const root = "/downloads/studies/fdm-guard-01/";
export function selection(hash) {
  const [material, id, height, ...extra] = (hash || "#metal_7u40-metal_30")
    .slice(1)
    .split("_");
  if (
    !Object.hasOwn(models, material) ||
    !models[material].includes(id) ||
    !["30", "50"].includes(height) ||
    extra.length
  )
    throw Error("無効な比較条件です。素材・機種・蓋を選び直してください。");
  const reference = boards.includes(id);
  return {
    material,
    id,
    key: material + "/" + id,
    lidMm: Number(height),
    reference,
    manifest: root + (reference ? "reference" : material) + "/manifest.json",
  };
}
export function lookup(data, { key, lidMm, reference, material, id }) {
  if (
    data.revision !== "FDM-GUARD-01" ||
    data.units !== "mm" ||
    ["production_approved", "physical_validation", "slicer_validation"].some(
      (k) => data[k] !== false,
    )
  )
    throw Error("台帳の版・単位・検証状態が一致しません");
  const rows = data.cases.filter((r) => r.key === key && r.lidMm === lidMm);
  const revision =
    material === "acrylic"
      ? "ACRYLIC-01"
      : reference || id === "10box-metal"
        ? "EXPOSED-RAIL-01"
        : "EXPOSED-RAIL-02";
  if (
    rows.length !== 1 ||
    rows[0].status !== (reference ? "reference" : "study") ||
    rows[0].sourceRevision !== revision
  )
    throw Error("対象データが一意に確認できません");
  return rows[0];
}
export function asset(path, manifest) {
  if (typeof path !== "string" || !path || /^[a-z]+:|^[\/\\]/i.test(path))
    throw Error("相対パスがありません");
  const url = new URL(path, new URL(manifest, "https://assets.invalid"));
  if (
    url.origin !== "https://assets.invalid" ||
    !/^\/(downloads|previews|models)\//.test(url.pathname)
  )
    throw Error("参照先が不正です");
  return url.pathname;
}
