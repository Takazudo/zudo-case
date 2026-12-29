// One quote unit per reviewed display solid. No CAD inference or assembly booleans.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { Vector3 } from '../public/previews/viewer/shared/vendor/three.module.js';
import { makeCase } from '../public/previews/acrylic-case/panels.js';
import { specs } from '../public/previews/acrylic-case/data.js';

const out = 'public/downloads/studies/acrylic-case';
const source = 'public/previews/acrylic-case';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const check = process.argv.includes('--check');
const files = new Map();
const shapes = new Map();
const study = JSON.parse(readFileSync('project/acrylic-case/study-spec.json'));
const manifest = {
  revision: study.revision,
  purpose: 'quote-only',
  units: 'mm',
  production_approved: false,
  physical_validation: false,
  price_jpy: null,
  source: { commit: '097191f5377ca5c40e0bb9cc492cbed1bfe955d5', sha256: {} },
  assumptions: {
    pa12: '外注候補・黒染めPA12。プレビューの独立した立体単位で比較。ガードの一体化・重なり・接合方法は未確定。',
    home: '自宅造形候補。座金は黒ASA、その他は樹脂の仮定。材質・色・仕上げは未確定。',
    indices: 'makeCase(model, depth).parts の0始まりの添字。同じIDは1台分の数量を合算。各深さは択一。',
    orientation: '軸回転と平行移動のみ。最小座標を原点とする。穴寸法はポリゴンの外接幅。',
  },
  parts: {},
  cases: {},
};
for (const file of [
  'panels.js',
  'solids.js',
  'rail.js',
  'data.js',
  '../viewer/shared/vendor/three.module.js',
  '../viewer/shared/vendor/three.core.js',
]) {
  manifest.source.sha256[file] = sha(readFileSync(source + '/' + file));
}

function classification(p) {
  if (p.name === 'ゴム脚（仮）') return;
  if (p.name === '別体脚座 26 mm角') return ['home', '脚座'];
  if (p.name === 'PA12 脚座') return ['pa12', '脚座'];
  if (p.tag === 'pa') {
    assert.equal(p.mat, 'pa');
    if (p.name.endsWith('ガード')) return ['pa12', '外周ガード'];
    return ['pa12', p.name.replace(/^.*PA12[ ·]*/, '')];
  }
  if (p.mat === 'stand') return ['home', p.name.replace('10BOX · ', '')];
  if (p.mat === 'washer') return ['home', p.name.split(' · ').at(-1)];
}

// Use a right-handed permutation: through holes face +Z, long guards run along X.
// Rotate the 10BOX stand onto its broad face. Keep the actual polygonal contours.
function local(p) {
  const size = p.bounds[1].map((x, i) => x - p.bounds[0][i]);
  const holes = p.geo.parameters.shapes.holes;
  let axes = [0, 1, 2];
  if (holes.length || p.name.includes('着脱スタンド')) {
    const normal = p.name.includes('着脱スタンド') ? 0 : size.indexOf(Math.min(...size));
    axes = [
      [1, 2, 0],
      [0, 2, 1],
      [0, 1, 2],
    ][normal];
  } else if (size[1] > size[0]) axes = [1, 0, 2];
  const flip = axes[1] < axes[0] || axes[2] === 1;
  const position = p.geo.getAttribute('position');
  const coordinates = [];
  for (let i = 0; i < position.count; i++) {
    const v = new Vector3().fromBufferAttribute(position, i).toArray();
    const xyz = axes.map((axis, j) =>
      Math.fround(flip && j === 2 ? p.bounds[1][axis] - v[axis] : v[axis] - p.bounds[0][axis]),
    );
    coordinates.push(new Vector3(...xyz));
  }
  const points = [...new Map(coordinates.map((v) => [v.toArray().join(), v])).values()];
  const dimensions = axes.map((axis) => Math.fround(size[axis]));
  const openings = holes.map((h) => {
    const pts = h.getPoints();
    return ['x', 'y']
      .map((key) => Math.max(...pts.map((v) => v[key])) - Math.min(...pts.map((v) => v[key])))
      .map((n) => +n.toFixed(6));
  });
  return { coordinates, points, dimensions, openings };
}

// Float32 world translations introduce a few ULPs. Require a bijection over
// the complete oriented vertex sets within 0.00004 mm, not just equal boxes.
function equivalent(a, b) {
  if (
    a.points.length !== b.points.length ||
    a.coordinates.length !== b.coordinates.length ||
    a.dimensions.some((n, i) => Math.abs(n - b.dimensions[i]) > 0.00004)
  )
    return false;
  const unmatched = new Set(b.points);
  for (const v of a.points) {
    let found;
    for (const q of unmatched)
      if (q.distanceToSquared(v) <= 0.00004 ** 2) {
        found = q;
        break;
      }
    if (!found) return false;
    unmatched.delete(found);
  }
  return true;
}

function encode({ coordinates }) {
  assert.equal(coordinates.length % 3, 0);
  const count = coordinates.length / 3;
  const buffer = Buffer.alloc(84 + 50 * count);
  buffer.write('ACRYLIC-01 | mm | quote only');
  buffer.writeUInt32LE(count, 80);
  let volume = 0;
  for (let i = 0; i < count; i++) {
    const [a, b, c] = coordinates.slice(i * 3, i * 3 + 3);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(normal.lengthSq() > 0, 'degenerate triangle');
    volume += normal.dot(a) / 6;
    let cursor = 84 + 50 * i;
    for (const v of [normal.normalize(), a, b, c])
      for (const n of v.toArray()) {
        assert.ok(Number.isFinite(n));
        cursor = buffer.writeFloatLE(n, cursor);
      }
  }
  assert.ok(volume > 0);
  return { buffer, volume };
}

function register(p, group, label) {
  assert.equal(p.geo.index, null);
  const mesh = local(p);
  for (const [id, m] of shapes) {
    const part = manifest.parts[id];
    if (part.group === group && equivalent(m, mesh)) {
      assert.equal(label, part.label);
      return id;
    }
  }
  const { buffer, volume } = encode(mesh);
  const hash = sha(buffer);
  const id = group + '-' + hash.slice(0, 12);
  assert.ok(!shapes.has(id));
  const file = id + '.stl';
  shapes.set(id, mesh);
  files.set(file, buffer);
  manifest.parts[id] = {
    group,
    label,
    file,
    size_mm: mesh.dimensions,
    volume_mm3: volume,
    triangles: mesh.coordinates.length / 3,
    openings_mm: mesh.openings,
    sha256: hash,
  };
  return id;
}

function inventory(k) {
  const quantities = {},
    other = {};
  for (const [index, p] of k.parts.entries()) {
    const kind = classification(p);
    if (kind) {
      const id = register(p, ...kind);
      const row = (quantities[id] ??= { qty: 0, indices: [], layers: {} });
      row.qty++;
      row.layers[p.layer] = (row.layers[p.layer] ?? 0) + 1;
      row.indices.push(index);
      continue;
    }
    // The viewer splits fasteners, brackets and rail-end screws into meshes.
    // Count a shaft once, and both perpendicular bracket leaves as a pair.
    const category = p.profile
      ? 'acrylic'
      : p.layer === 'rail'
        ? 'rail_pcb'
        : p.layer === 'base'
          ? 'rubber'
          : 'hardware';
    const key = p.layer + ' / ' + p.name;
    const group = (other[category] ??= {});
    group[key] = (group[key] ?? 0) + 1;
  }
  for (const group of Object.values(other)) {
    for (const key of Object.keys(group)) {
      if (key.includes('L金具')) {
        assert.equal(group[key] % 2, 0);
        group[key] /= 2;
      }
      if (/ · (六角穴付き頭|六角穴|座面|ロックリング)$|レール端軸$/.test(key)) delete group[key];
    }
  }
  const totals = { pa12: 0, home: 0 };
  for (const [id, row] of Object.entries(quantities)) totals[manifest.parts[id].group] += row.qty;
  return { totals, quantities, other };
}

assert.deepEqual(Object.keys(specs).sort(), Object.keys(study.models).sort());
for (const id of Object.keys(specs)) {
  const variants = (manifest.cases[id] = {});
  for (const depth of study.lid_mm) {
    const kit = makeCase(id, depth);
    assert.equal(kit.parts.length, study.models[id].parts);
    variants[depth] = inventory(kit);
    console.log(id, depth, variants[depth].totals);
  }
}
files.set(
  'manifest.json',
  Buffer.from(
    JSON.stringify(manifest, null, 2).replace(/\[\s+[\d.,\s]+\]/g, (values) =>
      JSON.stringify(JSON.parse(values)),
    ) + '\n',
  ),
);
if (!check) mkdirSync(out, { recursive: true });
for (const [file, data] of files) {
  if (check) assert.ok(readFileSync(out + '/' + file).equals(data), file + ' drifted');
  else writeFileSync(out + '/' + file, data);
}
assert.deepEqual(
  readdirSync(out)
    .filter((f) => f.endsWith('.stl'))
    .sort(),
  [...files.keys()].filter((f) => f.endsWith('.stl')).sort(),
);
console.log(shapes.size, 'unique quote STL files');
