import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { specs } from '../public/previews/acrylic-case/data.js';
import { box, bounds, fromPoints, triangles } from '../engineering/fdm-guard-01/acrylic/geometry.mjs';
import { readAssembly, firstHit, measure, exterior } from '../engineering/fdm-guard-01/acrylic/edges.mjs';

const read = file => readFileSync('public/downloads/studies/fdm-guard-01/acrylic/' + file);
const rows = JSON.parse(read('manifest.json')).cases;
const assembly = row => readAssembly(read(row.views.after.scene), row.parts, read);

for (const row of rows) {
  test(row.key + ' / ' + row.lidMm + ' mm · guards read back from both files', () => {
    const c = specs[row.key.split('/')[1]];
    const roof = c.p + row.lidMm;
    const glb = read(row.views.after.scene);
    const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
    const washers = doc.nodes.filter(n => n.extras.label?.endsWith('外座金'));
    assert.equal(washers.length, row.after.holeCount);
    for (const washer of washers) {
      const pos = doc.meshes[washer.mesh].primitives[0].attributes.POSITION;
      const { min, max } = doc.accessors[pos];
      const thickness = Math.min(...max.map((v,i) => (v - min[i]) * 1000));
      assert(Math.abs(thickness - 1) < 0.00005);
    }
    for (const [format, items] of Object.entries(assembly(row))) {
      const result = measure(items, c, roof);
      assert.deepEqual(result, row.checks.readback[format]);
      assert.equal(result.guides.length, 4);
      assert.equal(result.returns.length, 8);
      assert(result.surfaces.every(([, area, missing]) => area > 0 && missing === 0));
      assert(result.guides.every(g => Math.abs(c.z - 5.5 - g.tipZMm) < 0.00005));
      const hit = (...args) => firstHit(items, ...args);
      if (c.hp === 84) {
        for (const piece of items.filter(p => /^lid-(front|rear)-/.test(p.id))) {
          assert(Math.abs(piece.box[0][2] - 76) < 0.00005, piece.id);
        }
        assert.equal(hit(1, -1, 0.011, -2.787).kind, 'guard');
        assert.equal(hit(1, -1, 0.011, roof + 2.121).kind, 'guard');
        if (c.short && row.lidMm === 30) {
          assert.equal(hit(1, -1, 0.011, 119.091).kind, 'guard');
          const front = items.filter(p => p.id.startsWith('lid-front-'));
          assert(Math.abs(hitAtGuide(front) - 76) < 0.00005);
        }
      }
      if (c.ten) {
        for (const x of [-167.93, 167.93]) {
          for (const z of [6.33, 21.11, 29.713]) {
            const p = hit(1, -1, x, z);
            assert.equal(p.kind, 'guard');
            assert(Math.abs(p.w + 1.5) < 0.00005);
          }
        }
      }
    }
  });
}
function hitAtGuide(front) {
  return firstHit(front, 2, -1, 120.744, -73.4).w;
}

// Remove material from a decoded output, independent of the generator's masks.
// Retain the rest of the assembly so that an uncovered ray actually hits a sheet.
function remove(items, pattern, cutter) {
  return items.map(p => {
    if (!pattern.test(p.id)) return p;
    const points = triangles(fromPoints(p.points).subtract(cutter));
    return { ...p, points, box: bounds(points) };
  });
}

test('R-01 · missing guide and truncated return must each fail', () => {
  const c = specs['3u84-metal'], roof = c.p + 30;
  const { glb } = assembly(rows.find(r => r.key === 'acrylic/' + c.id && r.lidMm === 30));
  const lost = remove(glb, /^lid-front-/, box(-200, 200, -75.4, -69, 74, 81.5));
  assert(Math.abs(hitAtGuide(lost.filter(p => p.id.startsWith('lid-front-'))) - 81.5) < 0.00005);
  assert.throws(() => measure(lost, c, roof), /guide/);
  const short = remove(glb, /^body-front-/, box(232.3, 235, -80.5, -77, 50, 75));
  assert.throws(() => measure(short, c, roof), /return/);
});

test('R-02 · corner and centre openings reveal the original sheet', () => {
  const c = specs['3u84-metal'], roof = c.p + 30;
  const { glb } = assembly(rows.find(r => r.key === 'acrylic/' + c.id && r.lidMm === 30));
  const corner = remove(glb, /^body-left-/, box(-235, -232, -77.4, -77.2, -3, 1));
  assert.equal(firstHit(corner, 0, -1, -77.3, -2.787).kind, 'sheet');
  assert.throws(() => exterior(corner, c, roof), /"kind":"sheet"/);
  // This narrow defect lies between the sampled rays and must fail the area test.
  const slit = remove(glb, /^body-front-/, box(0.05, 0.1, -83, -80.4, -3, 1));
  assert.equal(firstHit(slit, 1, -1, 0.08, -2.787).kind, 'sheet');
  assert.throws(() => exterior(slit, c, roof), /floor exposed/);
});

test('R-03 · removing just the step flange reveals the side wall', () => {
  const c = specs['10box-metal'];
  const { glb } = assembly(rows.find(r => r.key === 'acrylic/' + c.id && r.lidMm === 30));
  const open = remove(glb, /^body-right-/, box(163, 168.7, -2, -0.1, 3, 30));
  const hit = firstHit(open, 1, -1, 167.93, 21.11);
  assert.equal(hit.kind, 'sheet');
  assert(Math.abs(hit.w) < 0.00005);
  assert.throws(() => exterior(open, c, c.p + 30), /step exposed/);
});
