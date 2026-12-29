import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { hash } from "node:crypto";
import { selection, lookup, models, asset } from "../public/previews/fdm-guard-01/contract.js";

const spec = JSON.parse(readFileSync("project/fdm-guard-01/study-spec.json"));
const all = new Map();
const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
function exposure(state) {
  const walls = state.panels.filter(p => (!p.layer || p.layer === "body") &&
    ["front", "back", "rear", "left", "right"].includes(p.face ?? p.id));
  assert.equal(walls.length, 4);
  for (const p of [...state.panels, ...(state.floorPanels ?? [])]) {
    assert.ok(p.panelAreaMm2 > 0 && p.coveredMm2 >= 0 && p.coveredMm2 <= p.panelAreaMm2);
    assert.ok(Math.abs(100 * (1 - p.coveredMm2 / p.panelAreaMm2) - p.visiblePct) < .001, p.id);
  }
  return 100 * (1 - sum(walls, "coveredMm2") / sum(walls, "panelAreaMm2"));
}

test("study registry and viewer resolve the same 32 conditions", () => {
  for (const [name, group] of Object.entries(spec.groups)) {
    const raw = readFileSync(group.manifest);
    assert.equal(hash("sha256", raw), group.sha256);
    const doc = JSON.parse(raw);
    for (const path of group.evidence) assert.ok(existsSync(path), path);
    for (const field of ["revision", "units", "production_approved", "physical_validation", "slicer_validation"])
      assert.equal(doc[field], spec[field]);
    assert.equal(group.cases.length, doc.cases.length);
    group.cases.forEach(({key, lidMm, sourceRevision, status, bom, checks}, i) => {
      const target = selection("#" + key.replace("/", "_") + "_" + lidMm);
      assert.equal("public" + target.manifest, group.manifest);
      const row = lookup(doc, target);
      assert.equal(row, doc.cases[i]);
      assert.equal(bom, "#/cases/" + i + "/parts");
      assert.equal(checks, "#/cases/" + i + "/checks");
      assert.equal(row.sourceRevision, sourceRevision);
      assert.equal(row.status, status);
      const token = key + "/" + lidMm;
      assert.ok(!all.has(token));
      all.set(token, row);
      for (const view of [row.views.before, row.views.after]) {
        const scene = Array.isArray(view.scene) ? view.scene.map(s => s.glb) : [view.scene];
        for (const path of [...scene, view.upper, view.lower])
          assert.ok(readFileSync("public" + asset(path, target.manifest)).length, path);
      }
      if (target.reference) {
        assert.ok(row.reason && !row.parts.length && !row.after.guardCount);
        assert.deepEqual(row.views.before, row.views.after);
        return;
      }
      assert.ok(exposure(row.after) > exposure(row.before), token);
      assert.deepEqual(row.before.panels.map(p => [p.id, p.panelAreaMm2]),
        row.after.panels.map(p => [p.id, p.panelAreaMm2]));
      for (const field of ["holeCount", "screwCount"])
        assert.equal(row.before[field], row.after[field]);
      assert.equal(sum(row.parts.filter(p => p.role === "guard"), "qty"), row.after.guardCount);
      assert.equal(new Set(row.parts.map(p => p.id)).size, row.parts.length);
      for (const p of row.parts) {
        const bytes = readFileSync("public" + asset(p.stl, target.manifest));
        assert.equal(hash("sha256", bytes), p.sha256);
        assert.equal(bytes.length, 84 + bytes.readUInt32LE(80) * 50);
        assert.ok(p.qty > 0 && Number.isInteger(p.qty));
        for (let j = 0; j < 2; j++)
          assert.ok((p.placement?.footprintMm ?? p.bboxMm)[j] + 6 <= [300, 320][j] + .001);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) {
          const value = p.assemblyTransform[a].reduce((v, x, k) =>
            v + x * (k === 3 ? Number(b === 3) : p.printTransform[k][b]), 0);
          assert.ok(Math.abs(value - Number(a === b)) < .0001);
        }
      }
      const c = row.checks;
      if (name === "metal") {
        assert.equal(c.newIntersections, 0);
        assert.equal(c.coverage.topExposedMm2, 0);
        for (const section of c.coverage.bottom) assert.equal(section.exposedMm2, 0);
      } else {
        for (const section of c.coverage) assert.equal(section.uncoveredMm2, 0);
        assert.deepEqual(c.collisions.contacts, []);
      }
    });
  }
  assert.equal(all.size, 32);
  for (const [family, ids] of Object.entries(models))
    for (const id of ids) for (const lid of [30, 50]) assert.ok(all.has([family, id, lid].join("/")));
});

test("metal sightlines cover both lids of every delivered model, including negative controls", () => {
  const group = spec.groups.metal;
  const reports = JSON.parse(readFileSync(group.evidence.find(p => p.endsWith("/sightlines.json"))));
  assert.equal(reports.length, group.cases.length);
  for (const { key, lidMm } of group.cases) {
    const matched = reports.filter(r => r.key === key && r.lidMm === lidMm);
    assert.equal(matched.length, 1, key);
    const { exposedMm2, rays } = matched[0];
    assert.equal(Object.keys(exposedMm2).length, key.includes("10box") ? 16 : 12);
    for (const area of Object.values(exposedMm2)) assert.equal(area, 0);
    assert.equal(rays.length, key.includes("10box") ? 14 : key.includes("84") ? 10 : 8);
    for (const ray of rays) {
      assert.ok(ray.first && ray.first !== ray.panel);
      assert.equal(ray.removedFirstHit, ray.panel);
    }
  }
});
