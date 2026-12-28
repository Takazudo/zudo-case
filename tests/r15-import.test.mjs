import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, mkdirSync, symlinkSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readZip, sha256} from '../scripts/lib/r11-contract.mjs';
import {checkR15Contract, deriveR15Facts, R15_DIR, R15_PREVIEW} from '../scripts/lib/r15-contract.mjs';
import {deriveR14Facts} from '../scripts/lib/r14-contract.mjs';
import {runSync, verifyPackages, verifyPreview, POINTER_KEY, ROLES, PRIVATE_DETAIL} from '../scripts/sync-r15.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => readFileSync(path.join(root, p));
const json = p => JSON.parse(read(p));

test('accepted R15-01 contract holds for the committed outputs', () => {
  assert.deepEqual(checkR15Contract(root), []);
});

test('package roles and member counts', async () => {
  const m = json(R15_DIR + '/packages-manifest.json');
  assert.deepEqual(m.packages.map(p => p.role), ROLES);
  const count = (names, ext) => names.filter(n => n.endsWith(ext)).length;
  const names = async role => (await readZip(read(`public/downloads/candidate/R15-NO-CORNER-BRACKETS-01-${role}.zip`))).map(e => e.name);
  const pa12 = await names('pa12');
  assert.deepEqual([count(pa12, '.step'), count(pa12, '.stl'), pa12.length], [24, 24, 49]);
  const alu = await names('aluminum');
  assert.deepEqual([count(alu, '.step'), count(alu, '.stl'), count(alu, '.dxf')], [6, 6, 6]);
  assert.ok(alu.includes('START-HERE.md') && alu.includes('panel-hole-map.csv'));
  assert.deepEqual(await names('home-print'), ['START-HERE.md',
    'home-print/round-washer.step', 'home-print/round-washer.stl']);
});

test('body-only pack contains exactly the eight representative models, each for two positions', async () => {
  const order = json(R15_DIR + '/out/pa12-body-order.json');
  const manifest = json(R15_DIR + '/out/parts-manifest.json');
  const body = new Map(manifest.parts.filter(p => p.category === 'pa12' && p.id.startsWith('body-')).map(p => [p.id, p]));
  const entries = new Map((await readZip(read(
    'public/downloads/candidate/R15-NO-CORNER-BRACKETS-01-pa12-body.zip',
  ))).map(e => [e.name, e.data]));
  const guide = entries.get('START-HERE.md').toString('utf8');
  assert.equal(order.revision, manifest.revision);
  assert.equal(order.rotation_degrees_about_z, 180);
  assert.equal(order.groups.length, 8);
  const seen = [];
  const expected = ['START-HERE.md'];
  for (const {model, positions, quantity, step_sha256} of order.groups) {
    assert.equal(quantity, 2);
    assert.equal(positions.length, 2);
    assert.equal(positions[0], model);
    seen.push(...positions);
    assert.deepEqual(step_sha256, Object.fromEntries(positions.map(p => [p, body.get(p).files.step.sha256])));
    for (const ext of ['step', 'stl']) {
      const name = `R15-01-${model}.${ext}`;
      expected.push(name);
      assert.equal(sha256(entries.get(name)), body.get(model).files[ext].sha256, name);
    }
    assert.ok(guide.includes(positions.map(p => `R15-01-${p}.step`).join(' / ')));
  }
  assert.deepEqual(seen.sort(), [...body.keys()].sort());
  assert.deepEqual([...entries.keys()].sort(), expected.sort());
  assert.match(guide, /蓋・アルミ板・家庭印刷部品は含みません/);
});

test('public packages equal the generated ones and carry no private detail', async () => {
  const m = json(R15_DIR + '/packages-manifest.json');
  for (const pkg of m.packages) {
    const blob = read(pkg.public_path);
    assert.equal(sha256(blob), pkg.sha256, pkg.role);
    if (pkg.path) assert.ok(blob.equals(read(`${R15_DIR}/${pkg.path}`)), pkg.role);
    for (const e of await readZip(blob)) assert.doesNotMatch(e.data.toString('latin1'), PRIVATE_DETAIL, e.name);
  }
  const source = await readZip(read('public/downloads/candidate/R15-NO-CORNER-BRACKETS-01-source.zip'));
  assert.ok(source.every(e => e.name.startsWith('zudo-case-r15-01/')));
  assert.ok(!source.some(e => e.name.includes('/packages/') || e.name.includes('__pycache__')));
  for (const need of ['README.md', 'build.py', 'parameters.json', 'out/parts-manifest.json', 'out/validation.json'])
    assert.ok(source.some(e => e.name === 'zudo-case-r15-01/' + need), need);
});

test('the preview and the installation guide agree on which nuts face out', () => {
  const html = read(R15_PREVIEW).toString('utf8');
  const model = JSON.parse(html.split('<script id="model-data" type="application/json">')[1].split('</script>')[0]);
  const sites = model.body_metadata.hardware_stacks;
  assert.equal(sites.length, 26);
  for (const s of sites) {
    assert.equal(s.nut_side, 'inside', s.id);
    assert.notEqual(s.kind, 'corner', s.id);
  }
  assert.doesNotMatch(html, /縦角とレール枠は外側/);
  assert.match(html, /レール枠は外側、ほかは内側/);
  const guide = read('src/content/docs/archive/metal-case/design/fasteners-feet.mdx').toString('utf8');
  assert.match(guide, /レール枠のナットだけを外側に置きます/);
});

test('the published preview is the build recorded in the preview manifest', () => {
  assert.deepEqual(verifyPreview(root, deriveR15Facts(root)), []);
  const facts = deriveR15Facts(root);
  facts.previewManifest.preview_html.sha256 = '0'.repeat(64);
  assert.equal(verifyPreview(root, facts).length, 1);
  assert.equal(R15_PREVIEW, 'public/previews/r15-no-corner-brackets-01.html');
});

test('retained 7U40 selection is R15 while the legacy R10 pointers and current-spec stay untouched', () => {
  const release = json('project/release-state.json');
  assert.equal(release[POINTER_KEY].revision, 'R15-NO-CORNER-BRACKETS-01');
  assert.equal(release.current_fullset_candidate.revision, 'R10-FULLSET-01');
  const spec = json('project/current-spec.json');
  assert.equal(spec.current_fullset_candidate.revision, 'R10-FULLSET-01');
  assert.equal(spec[POINTER_KEY], undefined);
  const selection = json('project/current-selection.json').retained_metal_selections.find(s => s.project === 'metal-case' && s.model === '7u40');
  assert.equal(selection.revision, release[POINTER_KEY].revision);
  assert.equal(selection.current_doc, release[POINTER_KEY].current_doc);
  assert.equal(selection.preview.path, release[POINTER_KEY].preview);
  assert.equal(selection.production_approved, false);
  assert.deepEqual(selection.registry, {file: 'project/release-state.json', key: POINTER_KEY});
});

test('sync verifies the current packages and file ledger', async () => {
  assert.deepEqual(await runSync({root, check: true}), {errors: [], changed: []});
});

test('a corner slot left in one wall fails the count, corner and displacement checks', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'r15-slot-'));
  try {
    const dest = path.join(tmp, R15_DIR);
    mkdirSync(path.join(dest, 'out'), {recursive: true});
    const link = f => symlinkSync(path.join(root, R15_DIR, f), path.join(dest, f));
    link('parameters.json');
    for (const f of ['aluminum', 'pa12', 'home-print', 'parts-manifest.json', 'reference-clearance.json',
      'preview-manifest.json', 'validation.json', 'assembly-path-check.json']) link('out/' + f);
    const previous = 'engineering/r14-bracket-01';
    symlinkSync(path.join(root, previous), path.join(tmp, previous));
    const csv = 'out/panel-hole-map.csv';
    const holes = read(R15_DIR + '/' + csv).toString();
    const write = data => writeFileSync(path.join(dest, csv), data);
    write(holes);
    assert.deepEqual(checkR15Contract(tmp), []);
    const slot = read(previous + '/' + csv).toString().split('\n').find(l => l.startsWith('panel-front,slot,12.200,34.000'));
    write(holes.trimEnd() + '\n' + slot + '\n');
    const errors = checkR15Contract(tmp);
    for (const expected of ['sheet cutouts', 'no corner slot in the walls', 'R14-BRACKET-01 panel-front 12.200,34.000'])
      assert.ok(errors.some(e => e.includes(expected)), expected + '\n' + errors.join('\n'));
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
});

test('archived corner-bracket revisions keep their own counts', () => {
  assert.equal(deriveR14Facts(root).l_brackets, 16);
  assert.equal(deriveR15Facts(root).l_brackets, 8);
});
