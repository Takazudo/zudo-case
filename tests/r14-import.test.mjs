import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, mkdirSync, symlinkSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readZip, sha256} from '../scripts/lib/r11-contract.mjs';
import {checkR14Contract, deriveR14Facts, R14_DIR, R14_PREVIEW} from '../scripts/lib/r14-contract.mjs';
import {runSync, verifyPackages, verifyPreview, POINTER_KEY, ROLES, PRIVATE_DETAIL} from '../scripts/sync-r14.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => readFileSync(path.join(root, p));
const json = p => JSON.parse(read(p));

test('accepted R14-01 contract holds for the committed outputs', () => {
  assert.deepEqual(checkR14Contract(root), []);
});

test('package roles and member counts', async () => {
  const m = json(R14_DIR + '/packages-manifest.json');
  assert.deepEqual(m.packages.map(p => p.role), ROLES);
  const count = (names, ext) => names.filter(n => n.endsWith(ext)).length;
  const names = async role => (await readZip(read(`public/downloads/candidate/R14-BRACKET-01-${role}.zip`))).map(e => e.name);
  const pa12 = await names('pa12');
  assert.deepEqual([count(pa12, '.step'), count(pa12, '.stl'), pa12.length], [24, 24, 49]);
  const alu = await names('aluminum');
  assert.deepEqual([count(alu, '.step'), count(alu, '.stl'), count(alu, '.dxf')], [6, 6, 6]);
  assert.ok(alu.includes('START-HERE.md') && alu.includes('panel-hole-map.csv'));
  assert.deepEqual(await names('home-print'), ['START-HERE.md',
    'home-print/round-washer.step', 'home-print/round-washer.stl']);
});

test('body-only pack contains exactly the eight representative models, each for two positions', async () => {
  const order = json(R14_DIR + '/out/pa12-body-order.json');
  const manifest = json(R14_DIR + '/out/parts-manifest.json');
  const body = new Map(manifest.parts.filter(p => p.category === 'pa12' && p.id.startsWith('body-')).map(p => [p.id, p]));
  const entries = new Map((await readZip(read(
    'public/downloads/candidate/R14-BRACKET-01-pa12-body.zip',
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
      const name = `R14-01-${model}.${ext}`;
      expected.push(name);
      assert.equal(sha256(entries.get(name)), body.get(model).files[ext].sha256, name);
    }
    assert.ok(guide.includes(positions.map(p => `R14-01-${p}.step`).join(' / ')));
  }
  assert.deepEqual(seen.sort(), [...body.keys()].sort());
  assert.deepEqual([...entries.keys()].sort(), expected.sort());
  assert.match(guide, /蓋・アルミ板・家庭印刷部品は含みません/);
});

test('public packages equal the generated ones and carry no private detail', async () => {
  const m = json(R14_DIR + '/packages-manifest.json');
  for (const pkg of m.packages) {
    const blob = read(pkg.public_path);
    assert.equal(sha256(blob), pkg.sha256, pkg.role);
    if (pkg.path) assert.ok(blob.equals(read(`${R14_DIR}/${pkg.path}`)), pkg.role);
    for (const e of await readZip(blob)) assert.doesNotMatch(e.data.toString('latin1'), PRIVATE_DETAIL, e.name);
  }
  const source = await readZip(read('public/downloads/candidate/R14-BRACKET-01-source.zip'));
  assert.ok(source.every(e => e.name.startsWith('zudo-case-r14-01/')));
  assert.ok(!source.some(e => e.name.includes('/packages/') || e.name.includes('__pycache__')));
  for (const need of ['README.md', 'build.py', 'parameters.json', 'out/parts-manifest.json', 'out/validation.json'])
    assert.ok(source.some(e => e.name === 'zudo-case-r14-01/' + need), need);
});

test('the preview and the installation guide agree on which nuts face out', () => {
  const html = read(R14_PREVIEW).toString('utf8');
  const model = JSON.parse(html.split('<script id="model-data" type="application/json">')[1].split('</script>')[0]);
  const sites = model.body_metadata.hardware_stacks;
  assert.equal(sites.length, 42);
  assert.equal(sites.filter(s => s.nut_side === 'outside').length, 16);
  for (const s of sites) assert.equal(s.nut_side, s.kind === 'corner' ? 'outside' : 'inside', s.id);
  assert.match(html, /縦角とレール枠は外側、ほかは内側/);
  const guide = read('src/content/docs/metal-case/design/fasteners-feet.mdx').toString('utf8');
  assert.match(guide, /縦角とレール枠のナットを外側に置きます/);
});

test('the published preview is the build recorded in the preview manifest', () => {
  assert.deepEqual(verifyPreview(root, deriveR14Facts(root)), []);
  const facts = deriveR14Facts(root);
  facts.previewManifest.preview_html.sha256 = '0'.repeat(64);
  assert.equal(verifyPreview(root, facts).length, 1);
  assert.equal(R14_PREVIEW, 'public/previews/r14-bracket-01.html');
});

test('active 7U40 selection is R14 while the legacy R10 pointers and current-spec stay untouched', () => {
  const release = json('project/release-state.json');
  assert.equal(release[POINTER_KEY].revision, 'R14-BRACKET-01');
  assert.equal(release.current_fullset_candidate.revision, 'R10-FULLSET-01');
  const spec = json('project/current-spec.json');
  assert.equal(spec.current_fullset_candidate.revision, 'R10-FULLSET-01');
  assert.equal(spec[POINTER_KEY], undefined);
  const selection = json('project/current-selection.json').selections.find(s => s.project === 'metal-case' && s.model === '7u40');
  assert.equal(selection.revision, release[POINTER_KEY].revision);
  assert.equal(selection.current_doc, release[POINTER_KEY].current_doc);
  assert.equal(selection.preview.path, release[POINTER_KEY].preview);
  assert.equal(selection.production_approved, false);
  assert.deepEqual(selection.registry, {file: 'project/release-state.json', key: POINTER_KEY});
});


test('sync verifies the current packages and file ledger', async () => {
  assert.deepEqual(await runSync({root, check: true}), {errors: [], changed: []});
});

test('a single slot back at its previous location fails both the datum and displacement checks', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'r14-slot-'));
  try {
    const dest = path.join(tmp, R14_DIR);
    mkdirSync(path.join(dest, 'out'), {recursive: true});
    const link = f => symlinkSync(path.join(root, R14_DIR, f), path.join(dest, f));
    link('parameters.json');
    for (const f of ['aluminum', 'pa12', 'home-print', 'parts-manifest.json', 'reference-clearance.json',
      'preview-manifest.json', 'validation.json', 'assembly-path-check.json']) link('out/' + f);
    const previous = 'engineering/r13-build-feedback-01';
    symlinkSync(path.join(root, previous), path.join(tmp, previous));
    const csv = 'out/panel-hole-map.csv';
    const holes = read(R14_DIR + '/' + csv).toString();
    const write = data => writeFileSync(path.join(dest, csv), data);
    write(holes);
    assert.deepEqual(checkR14Contract(tmp), []);
    write(holes.replace('panel-front,slot,52.700,12.200', 'panel-front,slot,52.700,15.000'));
    const errors = checkR14Contract(tmp);
    assert.ok(errors.some(e => e.includes('panel-front 52.700,15.000 inset')), errors.join('\n'));
    assert.ok(errors.some(e => e.includes('R13-BUILD-FEEDBACK-01 panel-front')), errors.join('\n'));
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
});
