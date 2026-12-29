import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCase } from '../public/previews/acrylic-case/panels.js';
import { Vector3 } from '../public/previews/viewer/shared/vendor/three.module.js';

const root = 'public/downloads/studies/acrylic-case/';
const manifest = JSON.parse(readFileSync(root + 'manifest.json'));
const { parts, cases } = manifest;
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.00005, a + ' vs ' + b);
const sorted = (values) => values.toSorted((a, b) => a - b);

test('reproducible quote only, no price or approvals', () => {
  assert.equal(manifest.purpose, 'quote-only');
  assert.equal(manifest.units, 'mm');
  assert.equal(manifest.physical_validation, false);
  assert.equal(manifest.production_approved, false);
  assert.equal(manifest.price_jpy, null);
  execFileSync(process.execPath, ['scripts/export-acrylic-quote.mjs', '--check']);
});

// Follow each boundary of the horizontal end cap to measure the bore independently.
function checkCap(edges, points, part) {
  const next = new Map();
  for (const [a, b] of edges.values())
    if (!edges.has(b + ':' + a)) {
      assert.ok(!next.has(a));
      next.set(a, b);
    }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value;
    let i = start;
    const loop = [];
    do {
      loop.push(points[i]);
      assert.ok(next.has(i));
      const j = next.get(i);
      next.delete(i);
      i = j;
    } while (i !== start);
    loops.push(
      ['x', 'y'].map((k) => Math.max(...loop.map((p) => p[k])) - Math.min(...loop.map((p) => p[k]))),
    );
  }
  assert.equal(loops.length, 2);
  const bore = loops.sort((a, b) => a[0] - b[0])[0];
  bore.forEach((v, i) => close(v, part.openings_mm[0][i]));
}

test('each binary STL has one consistently oriented closed shell, mm volume and expected through holes', () => {
  assert.equal(Object.keys(parts).length, 77);
  assert.equal(new Set(Object.values(parts).map((p) => p.sha256)).size, 77);
  for (const [id, p] of Object.entries(parts)) {
    const data = readFileSync(root + p.file);
    assert.equal(createHash('sha256').update(data).digest('hex'), p.sha256);
    assert.equal(id, p.group + '-' + p.sha256.slice(0, 12));
    assert.equal(p.file, id + '.stl');
    assert.equal(data.readUInt32LE(80), p.triangles);
    assert.equal(data.length, 84 + 50 * p.triangles);
    const points = [],
      indices = new Map(),
      edges = new Set(),
      adjacent = [],
      caps = [new Map(), new Map()];
    let volume = 0;
    function vertex(v) {
      const key = v.toArray().join();
      if (!indices.has(key)) {
        indices.set(key, points.length);
        points.push(v);
        adjacent.push([]);
      }
      return indices.get(key);
    }
    for (let pos = 84; pos < data.length; pos += 50) {
      const [n, a, b, c] = [0, 12, 24, 36].map(
        (offset) => new Vector3(...[0, 4, 8].map((i) => data.readFloatLE(pos + offset + i))),
      );
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      assert.ok(normal.length() > 0);
      volume += a.dot(normal) / 6;
      assert.ok(normal.normalize().distanceTo(n) < 1e-6);
      const ids = [a, b, c].map(vertex);
      for (const [i, u] of ids.entries()) {
        const v = ids[(i + 1) % 3],
          key = u + ':' + v;
        assert.ok(!edges.has(key));
        edges.add(key);
        adjacent[u].push(v);
        if (Math.abs(n.z) === 1) caps[Number(n.z > 0)].set(key, [u, v]);
      }
    }
    for (const key of edges) assert.ok(edges.has(key.split(':').reverse().join(':')));
    const reached = new Set([0]);
    for (const index of reached) for (const v of adjacent[index]) reached.add(v);
    assert.equal(reached.size, points.length);
    assert.ok(volume > 0);
    close(volume, p.volume_mm3);
    for (const [i, k] of ['x', 'y', 'z'].entries()) {
      close(Math.min(...points.map((v) => v[k])), 0);
      close(Math.max(...points.map((v) => v[k])), p.size_mm[i]);
    }
    const expected = { 外座金: 5.36, 内座金: 5.6, 'レールスペーサー 8 mm': 5.5, ねじ受け: 5.6 }[p.label];
    const slot = p.label === 'ねじ受け' && p.openings_mm[0][1] === 8.5;
    assert.deepEqual(p.openings_mm, expected ? [slot ? [5.55, 8.5] : [expected, expected]] : []);
    assert.equal(points.length - edges.size / 2 + p.triangles, expected ? 0 : 2);
    if (expected) for (const cap of caps) checkCap(cap, points, p);
  }
});

test('all sixteen case lists cover the actual printed solids once with matching dimensions', () => {
  const counts = {
    '7u40-metal': [120, 94],
    '7u60-metal': [120, 94],
    '7u84-metal': [136, 94],
    '3u60-metal': [96, 70],
    '3u84-metal': [112, 70],
    '10box-metal': [116, 106],
    'tenbox-v2': [0, 88],
    'printed-5mm': [0, 92],
  };
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(counts).sort());
  const used = new Set();
  for (const [model, variants] of Object.entries(cases)) {
    assert.deepEqual(Object.keys(variants), ['30', '50']);
    for (const [depth, { totals, quantities, other }] of Object.entries(variants)) {
      const kit = makeCase(model, Number(depth));
      const seen = new Set();
      const actual = { pa12: 0, home: 0 };
      for (const [id, { indices, qty, layers }] of Object.entries(quantities)) {
        const p = parts[id];
        used.add(id);
        actual[p.group] += qty;
        assert.equal(qty, indices.length);
        const byLayer = {};
        for (const i of indices) {
          assert.ok(!seen.has(i));
          seen.add(i);
          const source = kit.parts[i];
          byLayer[source.layer] = (byLayer[source.layer] ?? 0) + 1;
          assert.equal(p.group, source.name.includes('PA12') || source.tag === 'pa' ? 'pa12' : 'home');
          const [min, max] = source.bounds;
          const dims = sorted(max.map((n, j) => n - min[j]));
          sorted(p.size_mm).forEach((v, j) => close(v, dims[j]));
          assert.equal(source.geo.parameters.shapes.holes.length, p.openings_mm.length);
        }
        assert.deepEqual(layers, byLayer);
      }
      kit.parts.forEach((p, i) =>
        assert.equal(
          seen.has(i),
          ['pa', 'stand', 'washer'].includes(p.mat) && p.name !== 'ゴム脚（仮）',
          p.name,
        ),
      );
      assert.deepEqual(totals, actual);
      assert.deepEqual([actual.pa12, actual.home], counts[model]);
      assert.equal(
        Object.values(other.acrylic).reduce((a, b) => a + b),
        kit.parts.filter((p) => p.profile).length,
      );
      if (!actual.pa12)
        for (const key of ['軸', '六角ナット']) assert.equal(other.hardware['lid / ヘリ固定 M5 · ' + key], 4);
    }
  }
  assert.equal(used.size, Object.keys(parts).length);
});
