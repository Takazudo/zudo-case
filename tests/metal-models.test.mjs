import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseStageDefinition } from "@takazudo/zudo-model-stage";
import { extract, sha } from "../scripts/lib/metal-stage.mjs";
import { models } from "../src/navigation/metal-models.js";

const json = (path) => JSON.parse(readFileSync(path));
const choices = json("project/current-selection.json").selections;
for (const model of models) {
  test(model.label + " preserves every preview ID, vertex and triangle", () => {
    const { key, owner } = model;
    const choice = choices.find(
      (s) => s.project === "metal-case" && s.model === key,
    );
    const registry = model.registry && json(model.registry);
    const source = extract(model, registry, choice);
    const page = readFileSync(
      "src/content/docs/" + owner + "/preview.mdx",
      "utf8",
    );
    const paths = [...page.matchAll(/<ModelStage src="([^"]+)"/g)];
    assert.equal(paths.length, 1);
    const path = "public" + paths[0][1];
    assert.ok(path.startsWith("public/models/" + owner + "/"));
    const stage = parseStageDefinition(json(path));
    assert.equal(stage.sources.length, 1);
    const [asset] = stage.sources;
    assert.equal(asset.unit, "mm");
    assert.equal(asset.up, "z");
    assert.equal(asset.url, "assembly.glb");
    const bytes = readFileSync(dirname(path) + "/" + asset.url);
    assert.equal(sha(bytes), asset.sha256);
    assert.equal(bytes.toString("ascii", 0, 4), "glTF");
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    const end = 20 + bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.toString("utf8", 20, end));
    const bin = end + 8;
    assert.equal(doc.nodes.length, source.length);
    assert.deepEqual(
      stage.layers.flatMap((l) => l.match).sort(),
      source.map((p) => p.id).sort(),
    );
    assert.deepEqual(
      stage.filters.map((f) => f.id),
      ["aluminium", "pa12"],
    );
    for (const [n, p] of source.entries()) {
      const node = doc.nodes[n];
      assert.deepEqual(node, { name: p.id, mesh: n });
      assert.equal(stage.parts[p.id].label, p.label);
      const primitive = doc.meshes[n].primitives[0];
      for (const [accessor, expected] of [
        [primitive.attributes.POSITION, new Float32Array(p.p)],
        [primitive.indices, new Uint32Array(p.i)],
      ]) {
        const view = doc.bufferViews[doc.accessors[accessor].bufferView];
        const start = bin + view.byteOffset;
        assert.ok(
          bytes
            .subarray(start, start + view.byteLength)
            .equals(Buffer.from(expected.buffer)),
          p.id,
        );
      }
    }
  });
}

test("Only 3U84 uses R04 and its centered side mounts", () => {
  const release = json("project/release-state.json");
  const choice = choices.find(s => s.model === "3u84");
  const selected = release.current_metal_3u84_candidate;
  const registry = json(choice.registry.file);
  const spec = registry.models["3u84-metal"];
  const root = "engineering/metal-3u84-r04/out/3u84-metal/";
  const checks = json(root + "checks.json");
  const audit = json(root + "side-audit.json");
  const rows = name => readFileSync(root + name + ".csv", "utf8")
    .trim().split(/\r?\n/).slice(1).map(line => line.split(","));
  assert.deepEqual(release.current_metal_r03_candidate.models, ["10box-metal", "7u60-metal", "7u84-metal"]);
  assert.deepEqual(selected.models, ["3u84-metal"]);
  assert.equal(choice.registry.file, selected.registry);
  assert.equal(choice.preview.path, registry.preview.path);
  for (const r of [selected, registry, checks]) {
    assert.equal(r.revision, "METAL-3U84-R04");
    assert.equal(r.production_approved, false);
    assert.equal(r.physical_validation, false);
    assert.equal(r.price_jpy, null);
  }
  assert.equal(checks.components, spec.assembly_solids);
  assert.equal(checks.counts.bracket, spec.floor_brackets);
  assert.equal(checks.counts.washer, spec.asa_washers);
  assert.equal(audit.old_sheet_holes_filled, 12);
  assert.equal(audit.quantities.prints[1], spec.print_audit.pieces);
  const holes = rows("holes");
  assert.equal(holes.length, spec.plate_holes);
  assert.equal(holes.filter(r => +r[4] > +r[5]).length, spec.slots);
  assert.equal(spec.side_tab_from_end_mm, 77);
  for (const side of ["left", "right"]) {
    const sideHoles = holes.filter(r => r[0] === "panel-" + side);
    assert.deepEqual(sideHoles.map(([, k, x]) => [k, +x]).sort(),
      [["lower",77],["rail",122],["rail",32],["upper",77]]);
  }
  const source = extract(models.find(m => m.key === "3u84"), registry, choice);
  assert.deepEqual(source.map(p => p.id).sort(), rows("assembly").map(r => r[0]).sort());
  for (const m of models.filter(m => m.registry)) {
    const key = m.key === "10box-metal" ? m.key : m.key + "-metal";
    const file = json(m.registry).models[key].download;
    const data = readFileSync("public" + file.path);
    assert.equal(data.length, file.bytes);
    assert.equal(sha(data), file.sha256);
    assert.ok(data.length < 25 * 1024 ** 2);
  }
});

test("Current print audit preserves selected CAD rows and totals, excluding the separate stand", () => {
  const path = "/downloads/candidate/metal-current/print-audit.csv";
  const page = readFileSync("src/content/docs/metal-case/design/metal-r03.mdx", "utf8");
  const rows = file => readFileSync(file, "utf8").trimEnd().split(/\r?\n/).slice(1);
  const current = rows("public" + path);
  const old = rows("public/downloads/candidate/metal-r03/print-audit.csv");
  const next = "engineering/metal-3u84-r04/out/print-audit.csv";
  const manifest = json("engineering/metal-3u84-r04/manifest.json");
  assert.equal(sha(readFileSync(next)), manifest.entries_sha256["print-audit.csv"]);
  assert.deepEqual(current.filter(r => r.startsWith("3u84-metal,")), rows(next));
  const other = r => !r.startsWith("3u84-metal,");
  assert.deepEqual(current.filter(other), old.filter(other));
  assert.equal(current.length, 100);
  let total = 0;
  for (const model of models.filter(m => m.registry)) {
    const choice = choices.find(s => s.project === "metal-case" && s.model === model.key);
    const id = choice.registry.key.split(".")[1];
    const spec = json(choice.registry.file).models[id];
    const selected = current.filter(r => r.startsWith(id + ","));
    const qty = selected.reduce((sum, line) => sum + Number(line.split(",")[2]), 0);
    assert.equal(selected.length, spec.print_audit.files);
    assert.equal(qty, spec.print_audit.pieces);
    total += qty;
  }
  assert.equal(total, 374);
  assert.ok(page.includes("検査したSTLは100ファイル、各機種1台分で計" + total + "点"));
  assert.ok(page.includes('path="' + path + '"'));
  assert.ok(!page.includes("/metal-r03/print-audit.csv"));
});
