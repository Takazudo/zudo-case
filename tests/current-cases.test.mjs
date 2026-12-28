// Latest-only families (zudo-block-v2-7U40HP = printed-5mm, 10BOX-v2 = tenbox-v2):
// the registries, published bytes, reader pages and the absence of every retired
// publication. Run after `python3 scripts/build-current-cases.py --check`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = rel => readFileSync(path.join(root, rel));
const json = rel => JSON.parse(read(rel).toString('utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const FAMILIES = {
  'printed-5mm': { registry: 'project/printed-5mm/current.json', revision: 'EXPOSED-RAIL-01', name: 'zudo-block-v2-7U40HP', parts: 230, viewer: '/previews/viewer/zudo-block-v2-7u40hp/' },
  'tenbox-v2': { registry: 'project/tenbox-v2/current.json', revision: 'EXPOSED-RAIL-01', name: '10BOX-v2', parts: 202, viewer: '/previews/viewer/tenbox-v2/' },
};

// Minimal ZIP reader (central directory; stored or deflated members).
export function zipMembers(bytes) {
  let eocd = bytes.length - 22;
  while (eocd >= 0 && bytes.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, 'ZIP end of central directory');
  const count = bytes.readUInt16LE(eocd + 10);
  let offset = bytes.readUInt32LE(eocd + 16);
  const members = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extra = bytes.readUInt16LE(offset + 30);
    const comment = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(start, start + compressed);
    members.set(name, () => (method === 0 ? raw : inflateRawSync(raw)));
    offset += 46 + nameLength + extra + comment;
  }
  return members;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}

test('both registries are the selected current revisions and stay unapproved', () => {
  const selection = json('project/current-selection.json');
  const release = json('project/release-state.json');
  assert.deepEqual(selection.lifecycle.latest_only_projects, Object.keys(FAMILIES));
  for (const [project, family] of Object.entries(FAMILIES)) {
    const registry = json(family.registry);
    const entry = selection.selections.find(s => s.project === project);
    assert.equal(registry.current_revision, family.revision, project);
    assert.equal(registry.display_name, family.name, project);
    assert.equal(registry.production_approved, false, project);
    assert.equal(entry.revision, family.revision, project);
    assert.equal(entry.label, family.name, project);
    assert.equal(entry.publication, 'latest-only', project);
    assert.equal(entry.production_approved, false, project);
    assert.deepEqual(entry.registry, { file: family.registry, key: 'current_revision' });
    assert.equal(entry.preview.path, family.viewer, project);
    assert.equal(registry.preview.path, family.viewer, project);
    assert.equal(entry.archive_doc, undefined, project);
    assert.equal(entry.superseded, undefined, project);
  }
  assert.equal(release.current_printed_5mm_candidate.revision, FAMILIES['printed-5mm'].revision);
  assert.equal(release.current_printed_5mm_candidate.registry, FAMILIES['printed-5mm'].registry);
  assert.equal(release.current_tenbox_v2_candidate.revision, FAMILIES['tenbox-v2'].revision);
  assert.equal(release.current_tenbox_v2_candidate.registry, FAMILIES['tenbox-v2'].registry);
  for (const key of ['current_printed_5mm_candidate', 'current_tenbox_v2_candidate']) assert.equal(release[key].production_approved, false);
});

test('published downloads, full-set members and assembly models match the registries byte for byte', () => {
  for (const [project, family] of Object.entries(FAMILIES)) {
    const registry = json(family.registry);
    for (const [kind, download] of Object.entries(registry.downloads)) {
      const bytes = read(`public${download.path}`);
      assert.equal(bytes.length, download.bytes, `${project} ${kind} bytes`);
      assert.equal(sha256(bytes), download.sha256, `${project} ${kind} sha256`);
      assert.ok(!download.path.endsWith('.3mf'), `${project} publishes no 3MF`);
    }
    const members = zipMembers(read(`public${registry.downloads.full_set.path}`));
    assert.equal(members.size, registry.downloads.full_set.members, `${project} full-set member count`);
    assert.ok(![...members.keys()].some(name => /\.3mf$/i.test(name)), `${project} full set has no 3MF`);
    for (const part of registry.print_catalogue) {
      const member = members.get(part.stl.member);
      assert.ok(member, `${project} full set contains ${part.stl.member}`);
      const data = member();
      assert.equal(data.length, part.stl.bytes, part.stl.member);
      assert.equal(sha256(data), part.stl.sha256, part.stl.member);
      assert.ok(Number.isInteger(part.print_quantity) && part.print_quantity > 0, part.id);
    }
    const csv = members.get('print-parts.csv')().toString('utf8');
    for (const part of registry.print_catalogue) assert.match(csv, new RegExp(part.stl.member.replace(/[.]/g, '\\.')), `${project} print-parts.csv lists ${part.stl.member}`);
    const model = read(`public${registry.preview.model}`);
    assert.equal(model.length, registry.preview.model_bytes, `${project} model bytes`);
    assert.equal(sha256(model), registry.preview.model_sha256, `${project} model sha256`);
    const parsed = JSON.parse(model.toString('utf8'));
    assert.equal(parsed.revision, family.revision);
    assert.equal(parsed.production_approved, false);
    assert.equal(parsed.part_count, family.parts);
    assert.equal(parsed.parts.length, family.parts);
    assert.equal(registry.assembly.records ?? registry.assembly.parts, family.parts);
  }
});

test('reader pages name the current revision and list every printed STL with its quantity', () => {
  const docs = 'src/content/docs';
  for (const [project, family] of Object.entries(FAMILIES)) {
    const registry = json(family.registry);
    const index = read(`${docs}/${project}/index.mdx`).toString('utf8');
    assert.match(index, new RegExp(family.revision), `${project}/index.mdx names ${family.revision}`);
    const files = read(`${docs}/${project}/print-files.mdx`).toString('utf8');
    assert.ok(files.includes(registry.downloads.full_set.path), `${project} print-files links the full set`);
    for (const part of registry.print_catalogue) {
      const depth = part.lid_mm ? part.lid_mm + ' mm' : '本体';
      const row = files.split('\n').find(line => line.startsWith('| ' + depth + ' |') && line.includes(`\`${part.stl.member}\``));
      assert.ok(row, `${project}/print-files.mdx lists ${part.stl.member}`);
      assert.match(row, new RegExp(`\\|\\s*${part.print_quantity}\\s*\\|`), `${project} ${part.stl.member} quantity ${part.print_quantity}`);
    }
    const preview = read(`${docs}/${project}/preview.mdx`).toString('utf8');
    assert.ok(preview.includes(`path="${family.viewer}"`), `${project} preview embeds ${family.viewer}`);
  }
});

// Rebuild the preserved inputs outside public/ to continue guarding their reference geometry.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const retained = mkdtempSync(path.join(tmpdir(), 'case-inputs-'));
test.after(()=>rmSync(retained,{recursive:true,force:true}));
execFileSync('python3', ['scripts/build-current-cases.py','--baseline-evidence',retained]);
const baseRead = rel => readFileSync(path.join(rel.startsWith('engineering/')?root:retained,rel));
const baseJson = rel => JSON.parse(baseRead(rel));

test('retained input · zudo-block-v2-7U40HP has no vertical-corner bracket, fastener, pad or hole', () => {
  const registry = baseJson('project/printed-5mm/current.json');
  const model = baseJson(`public${registry.preview.model}`);
  const ids = model.parts.map(p => p.id);
  assert.deepEqual(ids.filter(id => /corner/.test(id) || /^(?:inner|outer|bolt|nut)-(?:front|back)-/.test(id) || /^(?:inner|outer|bolt|nut)-(?:left|right)-[4-7]$/.test(id)), []);
  assert.deepEqual(registry.assembly.brackets, { body: 8, lid: 8 });
  const quantity = name => registry.hardware_and_retained_parts.filter(row => row.name === name).reduce((sum, row) => sum + row.quantity, 0);
  assert.equal(quantity('M5 body bolt — length to be selected'), 8);
  assert.equal(quantity('M5 lock nut AF8 x h5'), 8);
  const printed = Object.fromEntries(registry.print_catalogue.map(part => [part.id, part.print_quantity]));
  assert.deepEqual([printed['pad-horizontal'], printed['pad-vertical'], printed['washer-round']], [16, 32, 24]);
  const evidence = JSON.parse(zipMembers(baseRead(`public${registry.downloads.full_set.path}`)).get('evidence/p8-verification.json')().toString('utf8'));
  assert.equal(evidence.passed, true);
  assert.deepEqual(Object.fromEntries(evidence.parts.map(part => [part.id, part.openings])),
    { 'wall-front': 16, 'wall-back': 16, 'floor-1': 6, 'floor-2': 6, 'wall-left': 42, 'wall-right': 42 });
  assert.equal(evidence.checks.filter(c => /^corner slot filled /.test(c.check) && c.passed).length, 16);
});

test('retained input · 10BOX-v2 extends four straight walls and keeps every slot, window and fastening aligned', () => {
  const registry = baseJson(FAMILIES['tenbox-v2'].registry);
  const input = baseRead(registry.parent_package.path);
  assert.equal(sha256(input), '51ae0cc7614e609bd3f829bb94da8ba5e1484ce8bdd673798b2c43db39aabbae');
  const old = JSON.parse(zipMembers(input).get('evidence/assembly-model.json')());
  const viewer = baseJson(`public${registry.preview.model}`);
  assert.deepEqual(viewer.dimensions.closed, [-168.7, -154, -3.5, 168.7, 154, 143]);
  assert.deepEqual(registry.assembly.brackets, { body: 8, lid: 8 });
  assert.equal(registry.assembly.wall_main_height_mm, 71);
  assert.deepEqual(viewer.lidClearance, registry.assembly.lid_clearance);
  const c = viewer.lidClearance;
  assert.equal(c.roof_underside_z_mm, 138);
  assert.equal(c.rail_plane_z_mm, 88.131103);
  assert.ok(Math.abs(c.available_height_mm - 49.868897) < 1e-6);
  assert.equal(c.height_above_panel_mm, 47.868897);
  assert.ok(Math.abs(c.nominal_clearance_mm - 22.868897) < 1e-6);
  const parts = new Map(viewer.parts.map(p => [p.id, p]));
  assert.equal(parts.size, 202);
  assert.equal(Object.keys(viewer.meshes).length, 202);
  for (const p of old.parts) {
    const current = parts.get(p.id);
    assert.ok(current && !('source_matrix_z_up' in current), p.id);
    const before = old.meshes[p.mesh], after = viewer.meshes[current.mesh];
    // There are no vertices within the inserted straight span. Compare every
    // feature point, including slot edges, without relying on triangulation order.
    if (p.cat === 'lidEdges') {
      const features = (mesh, rise) => {
        const points = [];
        for (let i = 0; i < mesh.p.length; i += 3) {
          const [x, y, z] = mesh.p.slice(i, i + 3);
          points.push([x, y, z > 82 ? z + rise : z].map(v => Math.round(v * 1e5)).join(','));
        }
        return points.sort();
      };
      assert.deepEqual(features(after, 0), features(before, 10), p.id);
    } else {
      assert.deepEqual(after.i, before.i, p.id);
      const dz = p.group === 'lid' ? 10 : 0;
      assert.equal(before.p.length, after.p.length);
      assert.ok(before.p.every((v, i) => Math.abs(after.p[i] - v - (i % 3 === 2 ? dz : 0)) < 1e-6), p.id);
    }
  }
});

test('retained input · 10BOX-v2 full set accounts for 23 printed and 179 other assembly parts', () => {
  const registry = baseJson(FAMILIES['tenbox-v2'].registry);
  const files = zipMembers(baseRead(`public${registry.downloads.full_set.path}`));
  const names = [...files.keys()];
  assert.equal(names.filter(n => n.endsWith('.stl')).length, 11);
  assert.equal(names.filter(n => n.endsWith('.step')).length, 12);
  const report = JSON.parse(files.get('evidence/r03-verification.json')());
  for (const row of report.parts) assert.equal(sha256(files.get(row.step)()), row.sha256);
  const printed = registry.print_catalogue;
  assert.deepEqual(printed.filter(p => p.changed_in_current).map(p => p.id), ['lid-front-back', 'lid-sides']);
  assert.equal(printed.reduce((sum, p) => sum + p.print_quantity, 0), 23);
  assert.equal(new Set(printed.flatMap(p => p.assembly_part_ids)).size, 23);
  const others = registry.hardware_and_retained_parts;
  assert.equal(others.reduce((sum, p) => sum + p.quantity, 0), 179);
  const rows = file => files.get(file)().toString().trimEnd().split('\n').slice(1);
  assert.deepEqual(rows('print-parts.csv'), printed.map(p =>
    [p.id, p.name, p.print_quantity, p.stl.member, p.stl.sha256, p.revision].join(',')));
  assert.deepEqual(rows('hardware-and-retained-parts.csv'), others.map(p =>
    [p.category, p.group, p.name, p.quantity].join(',')));
});

test('10BOX-v2 reader pages give current heights and unverified clearance estimates', () => {
  const dir = 'src/content/docs/tenbox-v2';
  const pages = readdirSync(path.join(root, dir)).filter(n => n.endsWith('.mdx'));
  assert.equal(pages.length, 6);
  for (const page of pages) {
    const body = read(`${dir}/${page}`).toString();
    assert.ok(body.includes(FAMILIES['tenbox-v2'].revision), page);
    assert.doesNotMatch(body, /r02|Z\s*(?:128|133)|(?:39|12)\.868897|\b61mm|\b20mm|279\.943|255\.265/i, page);
  }
  const design = read(`${dir}/design-and-validation.mdx`).toString();
  for (const term of ['Z80','120.131 / 140.131','3.583 mm','8 mm','5.09213','未実施'])
    assert.ok(design.includes(term), term);
});

// Retired publication for the two latest-only families.
const RETIRED_PUBLIC = [
  /^downloads\/current\/(?:10box-v2-feedback-r03|7u40-5mm-no-corner|zudo-block-v2-7u40hp-p8-)/,
  /^downloads\/current\/10box-v2-feedback-r02/i,
  /^previews\/printed-5mm-p\d/, /^previews\/tenbox-v2-r\d/,
  /^downloads\/candidate\/printed-5mm-/, /^downloads\/candidate\/tenbox-v2-/, /^downloads\/candidate\/10box-v2-/,
  /^downloads\/current\/7u40-5mm-bottom-tabs-/, /^downloads\/current\/zudo-block-v2-7u40hp-p7-/,
];
const RETIRED_TEXT = /(?:P8-PRINTED-5MM|10BOX-V2-FEEDBACK-R03|10box-v2-feedback-r03|7u40-5mm-no-corner-brackets-r01|7u40hp-p8-|10BOX-V2-FEEDBACK-R02|10box-v2-feedback-r02|printed-5mm-p[3-6][-.]|tenbox-v2-r[5-8][-.]|10box-v2-lid-frontback-connected|archive\/printed-5mm|archive\/tenbox-v2|R8-LID-LEDGE-01|P7-PRINTED-5MM|7u40-5mm-bottom-tabs|7u40hp-p7-|P6-PRINTED-5MM|P5-PRINTED-5MM|P4-PRINTED-5MM|P3-PRINTED-5MM)/;

function retiredPublicFiles(base) {
  return walk(base).map(file => path.relative(base, file).split(path.sep).join('/')).filter(rel => RETIRED_PUBLIC.some(re => re.test(rel)));
}

test('retired previews, models and downloads are absent from public/', () => {
  assert.deepEqual(retiredPublicFiles(path.join(root, 'public')), []);
  for (const dir of ['engineering/printed-5mm', 'engineering/tenbox-v2']) {
    const entries = readdirSync(path.join(root, dir)).filter(name => statSync(path.join(root, dir, name)).isDirectory());
    assert.deepEqual(entries.sort(), ['current'], `${dir} keeps only current/`);
  }
  for (const family of Object.keys(FAMILIES)) assert.ok(!existsSync(path.join(root, `src/content/docs/archive/${family}`)), family);
});

test('current documentation and the preview-host index never point at retired revisions', () => {
  const docs = path.join(root, 'src/content/docs');
  for (const file of walk(docs).filter(f => f.endsWith('.mdx'))) {
    const rel = path.relative(docs, file);
    if (rel === 'development/doc-structure.mdx') continue; // generated URL-history table
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, RETIRED_TEXT, rel);
  }
  for (const rel of ['project/current-selection.json', 'src/navigation/printed-tree.js', 'zfb.config.ts']) assert.doesNotMatch(read(rel).toString('utf8'), RETIRED_TEXT, rel);
});

test('built output (when present) has no retired family pages, previews or downloads', { skip: !existsSync(path.join(root, 'dist')) && 'dist/ not built' }, () => {
  const dist = path.join(root, 'dist');
  assert.deepEqual(retiredPublicFiles(dist), []);
  for (const family of Object.keys(FAMILIES)) assert.ok(!existsSync(path.join(dist, `docs/archive/${family}`)), `dist/docs/archive/${family}`);
  for (const file of walk(dist).filter(f => /sitemap.*\.xml$|search-index\.json$/.test(f))) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /docs\/archive\/(?:printed-5mm|tenbox-v2)|previews\/(?:printed-5mm-p\d|tenbox-v2-r\d)|downloads\/candidate\/(?:printed-5mm|tenbox-v2|10box-v2)/, path.relative(root, file));
  }
});

test('each selected lid reconciles with body quantities and family-specific printed fittings', () => {
  for (const [key, family] of Object.entries(FAMILIES)) {
    const registry = json(family.registry);
    const zip = zipMembers(read('public' + registry.downloads.full_set.path));
    const rows = name => zip.get(name)().toString('utf8').trimEnd().split('\n').slice(1).map(line => line.split(','));
    const quantities = rows('quantities.csv');
    const printed = rows('print-parts.csv');
    const small = key === 'printed-5mm';
    const frame = quantities.find(([, , step]) => step.endsWith('/spacer-8.step'));
    assert.deepEqual(frame.slice(3), small ? ['10', '0'] : ['8', '1']);
    for (const lid of ['30', '50']) {
      const include = ([depth]) => depth === '0' || depth === lid;
      const expected = quantities.filter(include).filter(r => r[4] === '1')
        .map(([depth, role, step, qty]) => [depth, role, step.replace(/\.step$/, '.stl'), qty]);
      const actual = printed.filter(include);
      assert.deepEqual(actual, expected, key + ' ' + lid);
      for (const depth of ['0', lid]) {
        const selected = actual.filter(r => r[0] === depth);
        const count = file => selected.reduce((n, r) => n + (r[2].endsWith('/' + file + '.stl') ? Number(r[3]) : 0), 0);
        assert.equal(count('spacer-8'), !small && depth === '0' ? 8 : 0);
        assert.equal(count('shim-20x12'), small ? (depth === '0' ? 16 : 8) : 0);
        assert.equal(count('inner-10-5.5'), small ? 8 : 0);
        assert.equal(selected.reduce((n, r) => n + Number(r[3]), 0),
          small ? (depth === '0' ? 56 : 38) : (depth === '0' ? 42 : 21));
      }
    }
  }
});
