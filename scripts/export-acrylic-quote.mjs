import { guards, sameGuard } from './acrylic-guard-units.mjs';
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
  partition: 'conditional-span-A',
  assumptions: {
    guard_spans:
      'panels.js の rim の各区間（左右はY、前後はX）。indices は元立体の所属。union_mm3 は区間内の和、deductions は先行する同じ層の unit id に既に含まれる体積、net_mm3 は差引後。区間内で離れた上下の帯は別々に計上。',
    seams:
      '既存の隙間は保持。ねじ受けが隣の帯をまたぐ箇所と角は接触面に追加の逃げなし。実際の組立性、継ぎ目の公差や固定方法は未確認。',
    openings: 'ガードは tab_indices に対応するねじ受けの穴。3U側枠の大窓は除く。',
    pa12: '外注候補・黒染めPA12。仮分割案A。各面の区間ごとに和を取り、角は左右優先。中央のねじ受けは負側、3分割では両端側を優先。共有体積を後続区間から除き、連結立体ごとに計上。接合・製作分割は未確定。',
    home: '自宅造形候補。座金は黒ASA、その他は樹脂の仮定。材質・色・仕上げは未確定。',
    indices: 'makeCase(model, depth).parts の0始まりの添字。同じIDは1台分の数量を合算。各深さは択一。',
    orientation:
      'ガードの元座標は offset_mm + sign × STL座標。最小座標を原点とする。穴寸法はポリゴンの外接幅。',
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
  return registerMesh(mesh, group, label);
}
function registerMesh(mesh, group, label) {
  for (const [id, m] of shapes) {
    const part = manifest.parts[id];
    if (
      part.group === group &&
      part.label === label &&
      (mesh.genus === undefined ? equivalent(m, mesh) : sameGuard(m, mesh))
    ) {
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
    genus: mesh.genus,
    sha256: hash,
  };
  return id;
}

function inventory(k) {
  const quantities = {},
    other = {};
  const { result, audits } = guards(k.parts);
  for (const { info, mesh, holes } of result) {
    mesh.openings = holes.flatMap((p) => local(p).openings);
    const id = registerMesh(mesh, 'pa12', '外周ガード');
    const row = (quantities[id] ??= { qty: 0, units: [], layers: {} });
    row.qty++;
    row.units.push(info);
    const layer = info.face.split('/')[0];
    row.layers[layer] = (row.layers[layer] ?? 0) + 1;
  }
  for (const [index, p] of k.parts.entries()) {
    if (p.tag === 'pa') continue;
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
  return { totals, quantities, guard_spans: audits, other };
}

// Reproduce the pre-partition display meshes separately for diagnostics.
// They intersect, so they must never enter the public quote inventory.
if (process.argv.includes('--diagnostic')) {
  const dir = '.cache/acrylic-display-solids';
  const mapping = { purpose: 'overlapping display solids only', cases: {} };
  for (const model of Object.keys(specs)) {
    for (const depth of study.lid_mm) {
      const indices = (mapping.cases[model + '/' + depth] = {});
      for (const [index, p] of makeCase(model, depth).parts.entries()) {
        if (p.tag !== 'pa') continue;
        const label = p.name.endsWith('ガード') ? '外周ガード' : p.name.replace(/^.*PA12[ ·]*/, '');
        indices[index] = register(p, 'pa12', label);
      }
    }
  }
  const hashes = Object.values(manifest.parts)
    .map((p) => p.sha256)
    .sort();
  assert.equal(hashes.length, 67);
  assert.equal(sha(hashes.join('\n')), 'aa324cd2703edc05c88e614968166132a754909144538023adceed7bd4cab237');
  if (!check) {
    mkdirSync(dir, { recursive: true });
    for (const [name, data] of files) writeFileSync(dir + '/' + name, data);
    writeFileSync(dir + '/indices.json', JSON.stringify(mapping, null, 2) + '\n');
  }
  console.log('Verified 67 diagnostic meshes only');
  process.exit(0);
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
