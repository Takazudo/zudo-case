import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeCase } from '../public/previews/acrylic-case/panels.js';
import { specs } from '../public/previews/acrylic-case/data.js';
import { glb } from '../public/previews/acrylic-case/export.js';
import { section } from '../public/previews/acrylic-case/section.js';
import { renderPreviewIndex, loadSelection } from '../scripts/prepare-worker-assets.mjs';

const study = JSON.parse(readFileSync('project/acrylic-case/study-spec.json'));
const path = '/previews/acrylic-case/glass-cyan.html';
test('separate study, supplier candidates, direct links and preview landing', async () => {
  const selection = await loadSelection();
  const entry = selection.selections.find((e) => e.project === 'acrylic-case');
  assert.equal(entry.revision, 'ACRYLIC-01');
  assert.equal(entry.revision, study.revision);
  assert.equal(entry.preview.path, path);
  assert.equal(entry.production_approved, false);
  assert.equal(study.physical_validation, false);
  assert.equal(study.production_approved, false);
  assert.ok(renderPreviewIndex(selection).includes(path));
  const index = readFileSync('src/content/docs/acrylic-case/index.mdx', 'utf8');
  assert.ok(
    index.includes('アクリル板の購入・カット候補 [Elecrow](https://www.elecrow.com/acrylic-cutting.html)'),
  );
  assert.ok(index.includes('3DP造形の依頼先候補 [JLC3DP](https://jlc3dp.com/3d-printing-quote)'));
  const page = readFileSync('src/content/docs/acrylic-case/preview.mdx', 'utf8');
  for (const id of Object.keys(specs)) assert.ok(page.includes(`<PreviewLink path="${path}#${id}"`));
  assert.equal(page.split('<PreviewFrame ').length, 2);
  assert.ok(page.includes(`<PreviewFrame path="${path}"`));
  assert.ok(page.includes(`<PreviewLink path="${path}"`));
});

function verifyLip(k) {
  const { c, parts, sheets } = k;
  const hardware = parts.filter((p) => p.name.startsWith('ヘリ固定 M5'));
  const plates = sheets.filter((p) => p.layer === 'lid' && p.profile.axis === 1);
  assert.equal(plates.length, 4);
  assert.equal(hardware.length, 24);
  const span = (p, i) => p.bounds[1][i] - p.bounds[0][i];
  for (const sign of [-1, 1])
    for (const side of [-1, 1]) {
      const x = sign * c.x * 0.395,
        z = c.z + 16;
      for (const p of plates.filter((p) => Math.sign(p.profile.mid) === side)) {
        const hole = p.profile.holes.find((h) => Math.abs(h[0][0] - x - 2.75) < 0.0001);
        assert.ok(hole);
        for (const [u, v] of hole) close(Math.hypot(u - x, v - z), 2.75);
      }
      const atAxis = hardware.filter(
        (p) => Math.sign(p.bounds[0][0]) === sign && Math.sign(p.bounds[0][1]) === side,
      );
      for (const [label, width, length, height] of [
        ['軸', 5, 16.46, 5],
        ['六角穴付き頭', 9.3, 2.45, 9.3],
        ['外座金', 12, 1, 12],
        ['六角ナット', 4.62 * Math.sqrt(3), 4.6, 9.24],
      ]) {
        const p = atAxis.find((p) => p.name.endsWith(' · ' + label));
        assert.equal(p.layer, 'lid');
        close(p.bounds[0][0] + width / 2, x);
        close(p.bounds[0][2] + height / 2, z);
        [width, length, height].forEach((v, i) => close(span(p, i), v));
      }
      // Nut flats clear the nearest edge of the 24 mm notch.
      assert.ok(c.x - 55 - 12 - Math.abs(x) - (4.62 * Math.sqrt(3)) / 2 > 0.5);
    }
  // Conservative assembled bounds. Plate bores and bearing surfaces are checked separately.
  let gap = Infinity;
  for (const p of hardware)
    for (const q of parts) {
      if (hardware.includes(q) || plates.includes(q)) continue;
      gap = Math.min(
        gap,
        Math.hypot(
          ...p.bounds[0].map((v, i) => Math.max(0, v - q.bounds[1][i], q.bounds[0][i] - p.bounds[1][i])),
        ),
      );
    }
  close(gap, c.ten ? 1.248436 : 0.94445);
  assert.match(section(c, 0), /M5 ねじ/);
  assert.match(section(c, 22), /M5 六角ナット/);
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, [a, b].join(' vs '));
const cases = {
  '7u40-metal': [236.4, 341, 10],
  '7u60-metal': [337.4, 341, 10],
  '7u84-metal': [464.4, 341, 10],
  '3u60-metal': [337.4, 161, 10],
  '3u84-metal': [464.4, 161, 10],
  '10box-metal': [337.4, 301, 11],
  'tenbox-v2': [337.4, 300, 13],
  'printed-5mm': [236.4, 341, 12],
};
assert.deepEqual(Object.keys(cases).sort(), Object.keys(specs).sort());
assert.throws(() => makeCase('not-a-case', 30));
assert.throws(() => makeCase('7u40-metal', 31));
for (const [id, [width, length, num]] of Object.entries(cases)) {
  const framed = id.endsWith('-metal'),
    stepped = id.includes('box');
  const rev = framed && !stepped ? 'EXPOSED-RAIL-02' : 'EXPOSED-RAIL-01';
  let body;
  for (const depth of [30, 50])
    test(`${id} at ${depth} mm`, () => {
      const k = makeCase(id, depth),
        { c, parts, sheets, roof } = k;
      assert.equal(c.id, id);
      assert.equal(c.frame, framed);
      assert.equal(c.ten, stepped);
      assert.equal(c.rev, rev);
      close(c.x * 2, width);
      close(c.y * 2, length);
      close(roof, c.p + depth);
      const tagged = (x) => sheets.filter((p) => p.tag === x);
      assert.equal(sheets.length, num);
      assert.equal(tagged('sheet').length, 8);
      const tops = tagged('roof'),
        floors = tagged('floor'),
        guides = tagged('guide');
      assert.equal(tops.length, 1);
      assert.equal(tops[0].layer, 'lid');
      assert.equal(tops[0].profile.axis, 2);
      close(tops[0].bounds[0][2], roof);
      assert.equal(floors.length, stepped ? 2 : 1);
      if (stepped) close(Math.abs(floors[0].profile.mid - floors[1].profile.mid), 36);
      assert.equal(guides.length, framed ? 0 : 2);
      assert.equal(
        parts.some((p) => p.tag === 'pa' && p.layer === 'lid'),
        framed,
      );
      for (const s of sheets) {
        const { axis, mid, t, outer, holes } = s.profile;
        assert.equal(t, 5);
        assert.ok(outer.length >= 4);
        assert.ok([outer, ...holes].flat(2).every(Number.isFinite));
        close(s.bounds[0][axis], mid - 2.5);
        close(s.bounds[1][axis], mid + 2.5);
        if (s.tag === 'sheet') {
          const inset = s.layer === 'lid' && !framed && axis === 1 ? 0.6 : 0;
          close(Math.abs(mid) + 2.5, (axis === 0 ? c.x : c.y) - inset);
        }
      }
      for (const token of ['軸', '六角ナット'])
        assert.equal(
          parts.filter((p) => p.layer === 'lid' && p.name === 'ヘリ固定 M5 · ' + token).length,
          framed ? 0 : 4,
        );
      if (!framed) {
        assert.deepEqual(guides.map((p) => Math.sign(p.profile.mid)).sort(), [-1, 1]);
        assert.ok(tops[0].profile.outer.length > 4);
        for (const g of guides) {
          assert.equal(g.profile.axis, 1);
          assert.equal(g.layer, 'lid');
          assert.equal(g.profile.holes.length, 2);
          close(Math.abs(g.profile.mid), c.y - 8.1);
          close(g.bounds[0][2], c.z - 5.5);
          close(g.bounds[1][2], c.z + 22);
        }
      }
      const digest = (a) => sha(JSON.stringify(a.map((p) => [p.layer, p.tag, p.profile])));
      const bodyHash = digest(sheets.filter((p) => p.layer === 'body'));
      body ??= bodyHash;
      assert.equal(bodyHash, body);
      const b = Buffer.from(glb(k, 'glass'));
      const u = (o) => b.readUInt32LE(o);
      assert.equal(u(0), 0x46546c67);
      assert.equal(u(4), 2);
      assert.equal(u(8), b.length);
      assert.equal(u(16), 0x4e4f534a);
      const j = JSON.parse(b.subarray(20, 20 + u(12)).toString());
      assert.equal(u(24 + u(12)), 0x004e4942);
      assert.equal(28 + u(12) + u(20 + u(12)), b.length);
      assert.equal(j.buffers[0].byteLength, u(20 + u(12)));
      assert.equal(j.scenes[0].name, id + ' / ' + depth + ' mm');
      assert.equal(j.meshes.length, parts.length);
      assert.deepEqual(j.extras, {
        units: 'm',
        reference: rev,
        physical_validation: false,
        production_approved: false,
      });
      assert.equal(j.materials.find((m) => m.name === 'glass').alphaMode, 'BLEND');
      const model = study.models[id],
        baseline = model.checks[depth];
      assert.equal(model.reference, rev);
      assert.deepEqual(model.footprint_mm, [width, length]);
      assert.equal(model.sheets, num);
      assert.equal(model.parts, parts.length);
      assert.equal(digest(sheets), baseline.profiles_sha256);
      assert.equal(sha(b), baseline.glb_sha256);
      if (!framed) {
        verifyLip(k);
        // Restoring just the four pairs of R01 bores must recover every original outline.
        const original = sheets.map(({ profile, ...rest }) => {
          const holes = profile.holes.map((hole) => {
            if (rest.layer !== 'lid' || profile.axis !== 1) return hole;
            const x = Math.sign(hole[0][0]) * c.x * 0.395;
            if (Math.abs(hole[0][0] - x - 2.75) > 0.0001) return hole;
            return hole.map((_, i) => {
              const angle = (2 * Math.PI * i) / 32;
              return [x + 2.25 * Math.cos(angle), c.z + 16 + 2.25 * Math.sin(angle)];
            });
          });
          return { ...rest, profile: { ...profile, holes } };
        });
        assert.equal(digest(original), baseline.original_profiles_sha256);
        assert.notEqual(sha(b), baseline.original_glb_sha256);
        const lid = j.nodes.find((n) => n.name === 'lid');
        const bolts = lid.children.map((i) => j.nodes[i]).filter((n) => n.name === 'ヘリ固定 M5 · 軸');
        assert.equal(bolts.length, 4);
        for (const bolt of bolts) {
          const primitive = j.meshes[bolt.mesh].primitives[0];
          assert.equal(j.materials[primitive.material].name, 'satin');
          const { min, max } = j.accessors[primitive.attributes.POSITION];
          [0.005, 0.005, 0.01646].forEach((v, i) => close(max[i] - min[i], v));
        }
      }
    });
}
