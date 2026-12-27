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
