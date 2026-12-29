import { solid, Manifold } from '../scripts/acrylic-guard-units.mjs';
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
  assert.equal(manifest.partition, 'conditional-span-A');
  assert.equal(manifest.units, 'mm');
  assert.equal(manifest.physical_validation, false);
  assert.equal(manifest.production_approved, false);
  assert.equal(manifest.price_jpy, null);
  execFileSync(process.execPath, ['scripts/export-acrylic-quote.mjs', '--check', '--diagnostic']);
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
  assert.equal(Object.keys(parts).length, 88);
  assert.equal(new Set(Object.values(parts).map((p) => p.sha256)).size, 88);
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
    if (p.label === '外周ガード') {
      assert.ok(Math.max(...p.size_mm) <= 183.51);
      assert.equal(points.length - edges.size / 2 + p.triangles, 2 - 2 * p.genus);
      assert.ok(p.genus >= p.openings_mm.length);
      for (const h of p.openings_mm) assert.ok(['5.55,8.5', '5.6,5.6'].includes(h.join()));
      continue;
    }
    const expected = { 外座金: 5.36, 内座金: 5.6, 'レールスペーサー 8 mm': 5.5 }[p.label];
    assert.deepEqual(p.openings_mm, expected ? [[expected, expected]] : []);
    assert.equal(points.length - edges.size / 2 + p.triangles, expected ? 0 : 2);
    if (expected) for (const cap of caps) checkCap(cap, points, p);
  }
});

test('all sixteen case lists cover the actual printed solids once with matching dimensions', () => {
  const counts = {
    '7u40-metal': [20, 94],
    '7u60-metal': [20, 94],
    '7u84-metal': [28, 94],
    '3u60-metal': [16, 70],
    '3u84-metal': [24, 70],
    '10box-metal': [16, 106],
    'tenbox-v2': [0, 88],
    'printed-5mm': [0, 92],
  };
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(counts).sort());
  const used = new Set();
  for (const [model, variants] of Object.entries(cases)) {
    assert.deepEqual(Object.keys(variants), ['30', '50']);
    for (const [depth, { totals, quantities, other, guard_spans }] of Object.entries(variants)) {
      const kit = makeCase(model, Number(depth));
      const seen = verifyGuards(kit, quantities, guard_spans);
      const actual = { pa12: 0, home: 0 };
      for (const [id, { indices, qty, layers }] of Object.entries(quantities)) {
        const p = parts[id];
        used.add(id);
        actual[p.group] += qty;
        if (quantities[id].units) continue;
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

// Restore the actual downloaded float32 triangles to the original mm frame.
// Compare against the complete source independently of the span partition.
function verifyGuards(kit, quantities, spans) {
  const owned = [];
  const keep = (m) => {
    owned.push(m);
    return m;
  };
  try {
    const seen = new Set(),
      units = new Map();
    for (const [id, row] of Object.entries(quantities)) {
      if (!row.units) continue;
      const stl = readFileSync(root + parts[id].file);
      assert.equal(row.qty, row.units.length);
      for (const u of row.units) {
        const layer = u.face.split('/')[0];
        assert.equal(row.layers[layer], row.units.filter((v) => v.face.startsWith(layer + '/')).length);
        assert.ok(!units.has(u.id));
        for (const i of u.indices) {
          assert.equal(kit.parts[i].layer, layer);
          assert.equal(kit.parts[i].tag, 'pa');
          assert.ok(!seen.has(i));
          seen.add(i);
        }
        if (u.indices.includes(105) && kit.parts[105].name.includes('ねじ受け') && u.face === 'body/left') {
          assert.ok(u.indices.includes(0) && u.indices.includes(14) && !u.indices.includes(4));
        }
        assert.deepEqual(
          u.tab_indices,
          u.indices.filter((i) => kit.parts[i].name.includes('ねじ受け')),
        );
        assert.equal(u.tab_indices.length, parts[id].openings_mm.length);
        const xyz = [];
        for (let pos = 84; pos < stl.length; pos += 50)
          for (let i = 0; i < 9; i++)
            xyz.push(u.offset_mm[i % 3] + u.sign[i % 3] * stl.readFloatLE(pos + 12 + 4 * i));
        const m = keep(solid(xyz));
        assert.ok(Math.abs(m.volume() - u.volume_mm3) < 0.04);
        units.set(u.id, { layer, m });
        for (const i of u.tab_indices) {
          const p = kit.parts[i];
          const axis = p.move[0] ? 0 : 1;
          const hole = p.geo.parameters.shapes.holes[0].getPoints();
          const center = ['x', 'y'].map(
            (k) => (Math.min(...hole.map((v) => v[k])) + Math.max(...hole.map((v) => v[k]))) / 2,
          );
          const point = (w, t) =>
            axis === 0 ? [w, center[0] + t, center[1]] : [center[0] + t, w, center[1]];
          const hits = (t) =>
            m.rayCast(point(p.bounds[0][axis] - 1, t), point(p.bounds[1][axis] + 1, t)).length;
          assert.equal(hits(0), 0);
          assert.equal(hits(2.7), 0);
          assert.equal(hits(3), 2);
        }
      }
    }
    assert.deepEqual(sorted([...seen]), sorted(spans.flatMap((s) => s.indices)));
    for (const span of spans) {
      let net = span.union_mm3;
      for (const d of span.deductions) {
        assert.equal(units.get(d.owner).layer, span.face.split('/')[0]);
        net -= d.volume_mm3;
      }
      assert.ok(Math.abs(net - span.net_mm3) < 0.01);
    }
    // Check pairs directly as well as comparing aggregate volumes. The
    // separately modeled base pads keep their original STL and orientation.
    const mounted = [...units.values()].map((v) => v.m);
    for (const [id, row] of Object.entries(quantities)) {
      if (parts[id].group !== 'pa12' || row.units) continue;
      assert.equal(parts[id].label, '脚座');
      const data = readFileSync(root + parts[id].file);
      for (const i of row.indices) {
        const p = kit.parts[i],
          coords = [];
        assert.equal(p.layer, 'base');
        for (let pos = 84; pos < data.length; pos += 50)
          for (let j = 0; j < 9; j++) coords.push(p.bounds[0][j % 3] + data.readFloatLE(pos + 12 + 4 * j));
        const pad = keep(solid(coords));
        const original = keep(solid(p.geo.attributes.position.array));
        assert.ok(keep(original.subtract(pad)).volume() + keep(pad.subtract(original)).volume() < 0.01);
        mounted.push(pad);
      }
    }
    for (const [i, a] of mounted.entries())
      for (const b of mounted.slice(0, i)) assert.ok(Math.abs(keep(a.intersect(b)).volume()) < 1e-5);
    for (const layer of ['body', 'lid']) {
      const originals = kit.parts.filter((p) => p.tag === 'pa' && p.layer === layer);
      if (!originals.length) continue;
      const source = keep(Manifold.union(originals.map((p) => keep(solid(p.geo.attributes.position.array)))));
      const outputs = [...units.values()].filter((v) => v.layer === layer).map((v) => v.m);
      const actual = keep(Manifold.union(outputs));
      const duplicates = outputs.reduce((sum, m) => sum + m.volume(), 0) - actual.volume();
      const missing = keep(source.subtract(actual)).volume(),
        added = keep(actual.subtract(source)).volume();
      const net = spans.filter((s) => s.face.startsWith(layer + '/')).reduce((sum, s) => sum + s.net_mm3, 0);
      assert.ok(Math.abs(net - source.volume()) < 0.05);
      // Float32 booleans at nearly coincident surfaces can differ by a few
      // thousandths of a cubic millimetre across a complete layer.
      assert.ok(Math.abs(duplicates) < 0.01 && Math.abs(missing) + Math.abs(added) < 0.001);
    }
    return seen;
  } finally {
    for (const m of owned) m.delete();
  }
}
