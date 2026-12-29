import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bounds, size } from '../engineering/fdm-guard-01/acrylic/geometry.mjs';
import { sha, readStl, transform } from '../engineering/fdm-guard-01/acrylic/formats.mjs';

const root = 'public/downloads/studies/fdm-guard-01/';
const json = (p) => JSON.parse(readFileSync(p));
const study = json('project/acrylic-case/study-spec.json');
const near = (a, b) => assert(Math.abs(a - b) < 0.0001, a + ' / ' + b);
function inspect(bytes) {
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12);
  const glb = JSON.parse(bytes.subarray(20, 20 + length));
  assert.equal(glb.extras.units, 'm');
  assert.equal(glb.extras.up, 'Y');
  assert.equal(glb.buffers[0].byteLength, bytes.length - 28 - length);
  assert(glb.nodes.every((n) => n.extras.layer && n.extras.role && n.extras.explode.length === 3));
  return glb;
}
for (const group of ['acrylic', 'reference']) {
  const dir = root + group + '/';
  const doc = json(dir + 'manifest.json');
  const changed = group === 'acrylic';
  test(group + ' revision and evidence', () => {
    assert.equal(doc.revision, 'FDM-GUARD-01');
    for (const flag of ['production_approved', 'physical_validation', 'slicer_validation']) {
      assert.equal(doc[flag], false);
    }
    const proof = json('project/fdm-guard-01/' + group + '/evidence.json');
    for (const [path, digest] of Object.entries(proof.inputs)) {
      assert.equal(sha(readFileSync(path)), digest, path);
    }
    for (const [path, digest] of Object.entries(proof.outputs)) {
      assert.equal(sha(readFileSync(dir + path)), digest, path);
    }
    assert.equal(doc.cases.length, changed ? 12 : 8);
    assert.equal(new Set(doc.cases.map((c) => c.key + c.lidMm)).size, doc.cases.length);
  });
  for (const row of doc.cases) {
    const { key, lidMm, parts, checks, before, after, views } = row;
    test(key + ' / ' + lidMm + ' mm', () => {
      const [family, id] = key.split('/');
      assert([30, 50].includes(lidMm));
      assert.equal(row.sourceRevision, family === 'printed' ? 'EXPOSED-RAIL-01' : 'ACRYLIC-01');
      assert.equal(id.endsWith('-metal'), changed);
      if (family === 'acrylic') {
        assert.equal(checks.profilesSha256, study.models[id].checks[lidMm].profiles_sha256);
        near(checks.roofInsideMm - checks.panelZMm, lidMm);
      }
      for (const view of Object.values(views).flatMap(Object.values)) {
        assert(!view.includes('..') && !view.startsWith('/'));
        if (view.endsWith('.svg')) assert.match(readFileSync(dir + view, 'utf8'), /<svg.*<title>/);
      }
      const glb = inspect(readFileSync(dir + views.after.scene));
      const guardNodes = glb.nodes.filter((n) => n.extras.kind === 'guard');
      assert.equal(parts.length, guardNodes.length);
      assert.equal(before.holeCount, after.holeCount);
      assert.equal(before.screwCount, after.screwCount);
      for (const p of after.panels) {
        near(p.visiblePct, 100 * (1 - p.coveredMm2 / p.panelAreaMm2));
      }
      if (!changed) {
        assert(row.reason);
        assert.deepEqual(before, after);
        assert.equal(parts.length, 0);
        assert.deepEqual(views.before, views.after);
        return;
      }
      const old = inspect(readFileSync(dir + views.before.scene));
      assert.equal(old.nodes.length, study.models[id].parts);
      assert.equal(after.panels.length, study.models[id].sheets);
      assert(after.bodyVisiblePct > before.bodyVisiblePct);
      assert.equal(parts.length, id.includes('84') ? 12 : 8);
      assert.deepEqual(checks.collisions.contacts, []);
      assert.equal(checks.coverage.length, id === '10box-metal' ? 5 : 4);
      assert(checks.coverage.every((c) => c.uncoveredMm2 === 0));
      assert(checks.coverage.every((c) => c.sections.length === 6 &&
        c.sections.every((s) => s.uncoveredMm2 === 0 && s.targetMm2 > 0)));
      for (const [i, p] of after.panels.entries()) {
        if (p.face === 'floor' || p.face === 'roof') {
          assert(checks.changes[i].deltaPctPoint >= 0 || checks.changes[i].reason);
        } else {
          assert(p.visiblePct > before.panels[i].visiblePct);
        }
      }
      assert.equal(after.guardHoleCount, checks.fit.tools);
      assert.deepEqual(after.candidates, checks.holes.filter((h) => h.purpose === 'guard-only').map((h) => h.id));
      assert.equal(checks.fit.maxTabLossOrFillMm2, 0);
      assert.equal(checks.fit.tools, checks.holes.filter((h) => h.tab !== null).length);
      const actualTabs = parts.flatMap((p) => p.tabIndices).sort();
      assert.deepEqual(actualTabs, checks.holes.map((h) => h.tab).filter((t) => t !== null).sort());
      for (const p of parts) {
        const data = readFileSync(dir + p.stl);
        assert.equal(sha(data), p.sha256);
        const { m, bed, points } = readStl(data);
        near(m.volume(), p.volumeMm3);
        near(bed, p.bedAreaMm2);
        assert.equal(p.qty, 1);
        assert(p.tabIndices.length);
        assert(p.bboxMm[0] + 6 <= 300 && p.bboxMm[1] + 6 <= 320);
        assert.equal(!!p.splitReason, p.wholePlacement.clearanceMm < 0);
        size(bounds(points)).forEach((v, i) => near(v, p.bboxMm[i]));
        const node = guardNodes.find((n) => n.name === p.id);
        const pos = glb.meshes[node.mesh].primitives[0].attributes.POSITION;
        const restored = points.map((pt) => {
          const [x, y, z] = transform(p.assemblyTransform, pt);
          transform(p.printTransform, [x, y, z]).forEach((v, i) => near(v, pt[i]));
          return [x, z, -y];
        });
        const [min, max] = bounds(restored);
        glb.accessors[pos].min.forEach((v, i) => near(v * 1000, min[i]));
        glb.accessors[pos].max.forEach((v, i) => near(v * 1000, max[i]));
      }
    });
  }
}
