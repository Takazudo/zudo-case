import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { parseStageDefinition } from "@takazudo/zudo-model-stage";

export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const unpack = (base64) =>
  JSON.parse(gunzipSync(Buffer.from(base64, "base64")));
const read = (path) => readFileSync("public" + path, "utf8");

export function extract({ key, slot }, registry, selection) {
  const html = registry?.mesh ? readFileSync(registry.mesh.path, "utf8") : read(registry?.preview.path ?? selection.preview.path);
  if (registry) {
    if (sha(html) !== (registry.mesh ?? registry.preview).sha256)
      throw Error("Preview digest mismatch");
    const raw = registry.mesh ? [html] : html
      .match(/const raw=\[([^\]]+)/)[1]
      .match(/[A-Za-z0-9+/=]{100,}/g);
    const rows = unpack(raw[slot ?? 0]);
    return rows.map(([id, label, cat, color, , vertices, i]) => ({
      id,
      label,
      cat,
      color,
      p: vertices.map((n) => n / 1000),
      i,
    }));
  }
  if (key === "7u40") {
    const data = JSON.parse(
      html.match(/id="model-data"[^>]*>(.+)<\/script>/)[1],
    );
    if (data.revision !== selection.revision) throw Error(data.revision);
    return data.scenes.assembly.map(({ id, name, cat, mesh }) => ({
      id,
      label: name,
      cat: id.startsWith("rail-") ? "rail" : cat,
      ...data.meshes[mesh],
    }));
  }
  const model = unpack(html.match(/GZIP = "([^"]+)/)[1])[key];
  return [...model.body, ...model.lid].map(
    ({ id, name, category, positions, indices }) => ({
      id,
      label: name,
      cat: category,
      p: positions,
      i: indices,
    }),
  );
}

// Retain Z-up millimetres verbatim. ModelStage applies the axis transform exactly once.
export function glb(parts) {
  const nodes = [],
    meshes = [],
    materials = [],
    bufferViews = [],
    accessors = [],
    chunks = [];
  let byteLength = 0;
  function accessor(array, target, componentType, type, count, bounds = {}) {
    const bytes = Buffer.from(array.buffer);
    chunks.push(bytes);
    bufferViews.push({
      buffer: 0,
      byteOffset: byteLength,
      byteLength: bytes.length,
      target,
    });
    byteLength += bytes.length;
    return (
      accessors.push({
        bufferView: bufferViews.length - 1,
        componentType,
        type,
        count,
        ...bounds,
      }) - 1
    );
  }
  for (const { id, cat, color, p, i } of parts) {
    const xyz = new Float32Array(p);
    const min = [Infinity, Infinity, Infinity],
      max = min.map((n) => -n);
    xyz.forEach((n, j) => {
      min[j % 3] = Math.min(min[j % 3], n);
      max[j % 3] = Math.max(max[j % 3], n);
    });
    if (
      !min.every(Number.isFinite) ||
      xyz.length % 3 ||
      !i.length ||
      i.length % 3 ||
      i.some((n) => !Number.isInteger(n) || n < 0 || n >= xyz.length / 3)
    )
      throw Error(id);
    const POSITION = accessor(xyz, 34962, 5126, "VEC3", xyz.length / 3, {
      min,
      max,
    });
    const indices = accessor(
      new Uint32Array(i),
      34963,
      5125,
      "SCALAR",
      i.length,
    );
    const hex =
      color ??
      (/guard|corner|span|lidFrame/.test(cat)
        ? "414956"
        : /metal|panel/i.test(cat)
          ? "808797"
          : "b4bdc9");
    const rgb = hex.match(/../g).map((c) => (parseInt(c, 16) / 255) ** 2.2);
    const material =
      materials.push({
        name: cat,
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [...rgb, 1],
          metallicFactor: 0.18,
          roughnessFactor: 0.65,
        },
      }) - 1;
    nodes.push({ name: id, mesh: meshes.length });
    meshes.push({
      primitives: [{ attributes: { POSITION }, indices, material }],
    });
  }
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, j) => j) }],
    nodes,
    meshes,
    materials,
    buffers: [{ byteLength }],
    bufferViews,
    accessors,
  });
  const data = Buffer.from(
    json + " ".repeat((4 - (Buffer.byteLength(json) % 4)) % 4),
  );
  const words = (...v) => Buffer.from(new Uint32Array(v).buffer);
  return Buffer.concat([
    words(
      0x46546c67,
      2,
      28 + data.length + byteLength,
      data.length,
      0x4e4f534a,
    ),
    data,
    words(byteLength, 0x004e4942),
    ...chunks,
  ]);
}

const labels = {
  panels: "本体アルミ板",
  metal: "本体アルミ板",
  span: "辺ガード",
  corner: "角ガード",
  guards: "ガード",
  brackets: "L金具",
  washer: "座金",
  hardware: "本体締結",
  guide: "ゴム脚（仮）",
  mount: "取付部品",
  stand: "脚と連結板",
  rail: "レール",
  rails: "レール",
  strip: "ナットバー",
  end: "端部",
  board: "基板",
  lidMetal: "蓋板",
  lidFrame: "蓋枠",
  lidHardware: "蓋の締結",
  sourceFrame: "レール周辺",
  spacers: "スペーサー",
  fasteners: "締結部品",
  feet: "脚",
  locator: "蓋の位置決め",
  lidGasket: "蓋の当たり材",
};
export function stage(title, parts, bytes) {
  const groups = Object.groupBy(parts, (p) => p.cat);
  const layers = Object.entries(groups).map(([id, items], j) => ({
    id,
    label: labels[id],
    match: items.map((p) => p.id),
    explode: /^(lid|locator)/.test(id)
      ? [0, 90 + j * 5, 0]
      : /rail|board|sourceFrame/.test(id)
        ? [0, 60, 0]
        : [0, -j * 9, 0],
  }));
  const only = (re) =>
    Object.fromEntries(
      layers.filter((l) => !re.test(l.id)).map((l) => [l.id, "hide"]),
    );
  const definition = {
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
      {
        id: "aluminium",
        label: "アルミ板",
        match: parts
          .filter((p) => ["panels", "metal", "lidMetal"].includes(p.cat))
          .map((p) => p.id),
      },
      {
        id: "pa12",
        label: "PA12",
        match: parts
          .filter((p) =>
            ["guards", "span", "corner", "lidFrame"].includes(p.cat),
          )
          .map((p) => p.id),
      },
    ],
    layers,
    parts: Object.fromEntries(
      parts.map(({ id, label, cat }) => [
        id,
        {
          label,
          facts: [
            ["部品ID", id],
            ["区分", labels[cat]],
          ],
        },
      ]),
    ),
    scenes: [
      { id: "assembled", label: "組立" },
      { id: "body", label: "本体", layers: only(/^(?!lid|locator)/) },
      { id: "lid", label: "蓋", layers: only(/^(lid|locator)/) },
      { id: "explode", label: "分解", explode: 1 },
      {
        id: "rail",
        label: "レール",
        layers: only(/rail|strip|board|sourceFrame/),
      },
      ...(groups.stand
        ? [
            {
              id: "step",
              label: "段差",
              layers: only(/rail|panels|board|span/),
              view: "right",
            },
            {
              id: "feet",
              label: "脚と底板",
              layers: only(/stand|panels/),
              view: "bottom",
            },
          ]
        : []),
    ],
  };
  if (Object.keys(definition.parts).length !== parts.length)
    throw Error("Duplicate ID: " + title);
  parseStageDefinition(definition);
  return JSON.stringify(definition, null, 2) + "\n";
}
