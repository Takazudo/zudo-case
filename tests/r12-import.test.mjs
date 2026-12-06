import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, mkdirSync, symlinkSync, copyFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readZip, sha256} from '../scripts/lib/r11-contract.mjs';
import {checkR12Contract, deriveR12Facts, R12_DIR, R12_PREVIEW} from '../scripts/lib/r12-contract.mjs';
import {runSync, verifyPackages, verifyPreview, POINTER_FILES, POINTER_KEY, ARTIFACT_LEDGER, ROLES, PRIVATE_DETAIL} from '../scripts/sync-r12.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => readFileSync(path.join(root, p));
const json = p => JSON.parse(read(p));

test('accepted R12-01 contract holds for the committed outputs', () => {
  assert.deepEqual(checkR12Contract(root), []);
});

test('package roles and member counts', async () => {
  const m = json(R12_DIR + '/packages-manifest.json');
  assert.deepEqual(m.packages.map(p => p.role), ROLES);
  const count = (names, ext) => names.filter(n => n.endsWith(ext)).length;
  const names = async role => (await readZip(read(`public/downloads/candidate/R12-BUILD-FEEDBACK-01-${role}.zip`))).map(e => e.name);
  const pa12 = await names('pa12');
  assert.deepEqual([count(pa12, '.step'), count(pa12, '.stl'), pa12.length], [20, 20, 41]);
  const alu = await names('aluminum');
  assert.deepEqual([count(alu, '.step'), count(alu, '.stl'), count(alu, '.dxf')], [6, 6, 6]);
  assert.ok(alu.includes('START-HERE.md') && alu.includes('panel-hole-map.csv'));
  assert.deepEqual(await names('home-print'), ['START-HERE.md',
    'home-print/liner-corner.step', 'home-print/liner-corner.stl', 'home-print/liner-station.step', 'home-print/liner-station.stl',
    'home-print/round-washer.step', 'home-print/round-washer.stl']);
});

test('body-only pack contains exactly the six representative models, each for two positions', async () => {
  const order = json(R12_DIR + '/pa12-body-order.json');
  const manifest = json(R12_DIR + '/out/parts-manifest.json');
  const body = new Map(manifest.parts.filter(p => p.category === 'pa12' && p.id.startsWith('body-')).map(p => [p.id, p]));
  const entries = new Map((await readZip(read(
    'public/downloads/candidate/R12-BUILD-FEEDBACK-01-pa12-body.zip',
  ))).map(e => [e.name, e.data]));
  const guide = entries.get('START-HERE.md').toString('utf8');
  assert.equal(order.revision, manifest.revision);
  assert.equal(order.rotation_degrees_about_z, 180);
  assert.equal(order.groups.length, 6);
  const seen = [];
  const expected = ['START-HERE.md'];
  for (const {model, positions, quantity, step_sha256} of order.groups) {
    assert.equal(quantity, 2);
    assert.equal(positions.length, 2);
    assert.equal(positions[0], model);
    seen.push(...positions);
    assert.deepEqual(step_sha256, Object.fromEntries(positions.map(p => [p, body.get(p).files.step.sha256])));
    for (const ext of ['step', 'stl']) {
      const name = `R12-01-${model}.${ext}`;
      expected.push(name);
      assert.equal(sha256(entries.get(name)), body.get(model).files[ext].sha256, name);
    }
    assert.ok(guide.includes(positions.map(p => `R12-01-${p}.step`).join(' / ')));
  }
  assert.deepEqual(seen.sort(), [...body.keys()].sort());
  assert.deepEqual([...entries.keys()].sort(), expected.sort());
  assert.match(guide, /蓋・アルミ板・家庭印刷部品は含みません/);
});

test('public packages equal the generated ones and carry no private detail', async () => {
  const m = json(R12_DIR + '/packages-manifest.json');
  for (const pkg of m.packages) {
    const blob = read(pkg.public_path);
    assert.equal(sha256(blob), pkg.sha256, pkg.role);
    if (pkg.path) assert.ok(blob.equals(read(`${R12_DIR}/${pkg.path}`)), pkg.role);
    for (const e of await readZip(blob)) assert.doesNotMatch(e.data.toString('latin1'), PRIVATE_DETAIL, e.name);
  }
  const source = await readZip(read('public/downloads/candidate/R12-BUILD-FEEDBACK-01-source.zip'));
  assert.ok(source.every(e => e.name.startsWith('zudo-case-r12-01/')));
  assert.ok(!source.some(e => e.name.includes('/packages/') || e.name.includes('__pycache__')));
  for (const need of ['README.md', 'build.py', 'parameters.json', 'out/parts-manifest.json', 'out/validation.json'])
    assert.ok(source.some(e => e.name === 'zudo-case-r12-01/' + need), need);
});

test('the published preview is the build recorded in the preview manifest', () => {
  assert.deepEqual(verifyPreview(root, deriveR12Facts(root)), []);
  const facts = deriveR12Facts(root);
  facts.previewManifest.preview_html.sha256 = '0'.repeat(64);
  assert.equal(verifyPreview(root, facts).length, 1);
  assert.equal(R12_PREVIEW, 'public/previews/r12-build-feedback-01.html');
});

test('sync is idempotent and writes only the active 7U40 selection and its own artifact entries', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'r12-sync-'));
  const files = [...POINTER_FILES, ARTIFACT_LEDGER];
  try {
    symlinkSync(path.join(root, 'engineering'), path.join(tmp, 'engineering'));
    symlinkSync(path.join(root, 'public'), path.join(tmp, 'public'));
    mkdirSync(path.join(tmp, 'project'));
    for (const p of files) copyFileSync(path.join(root, p), path.join(tmp, p));
    const mine = e => e.path.includes('r12-build-feedback-01') || e.path.includes('R12-BUILD-FEEDBACK-01');
    // Start from ledgers without the R12 data.
    const before = {};
    for (const p of POINTER_FILES) { const d = JSON.parse(readFileSync(path.join(tmp, p))); delete d[POINTER_KEY]; before[p] = d; writeFileSync(path.join(tmp, p), JSON.stringify(d, null, 2) + '\n'); }
    const ledger = JSON.parse(readFileSync(path.join(tmp, ARTIFACT_LEDGER)));
    const others = ledger.files.filter(e => !mine(e));
    writeFileSync(path.join(tmp, ARTIFACT_LEDGER), JSON.stringify({...ledger, files: others}, null, 2) + '\n');
    const first = await runSync({root: tmp, check: false});
    assert.deepEqual(first.errors, []);
    assert.deepEqual(first.changed.sort(), files.slice().sort());
    const snapshot = files.map(p => readFileSync(path.join(tmp, p)));
    assert.deepEqual(await runSync({root: tmp, check: false}), {errors: [], changed: []});
    files.forEach((p, i) => assert.ok(readFileSync(path.join(tmp, p)).equals(snapshot[i]), p));
    assert.deepEqual((await runSync({root: tmp, check: true})).errors, []);
    for (const p of POINTER_FILES) {
      const doc = JSON.parse(readFileSync(path.join(tmp, p)));
      for (const k of Object.keys(doc)) if (k !== POINTER_KEY) assert.deepEqual(doc[k], before[p][k], `${p}:${k}`);
      assert.equal(doc.current_fullset_candidate.revision, 'R10-FULLSET-01', 'legacy R10 pointer untouched');
      const c = doc[POINTER_KEY];
      assert.equal(c.revision, 'R12-BUILD-FEEDBACK-01');
      assert.equal(c.production_approved, false);
      assert.equal(c.packages['pa12-body'], '/downloads/candidate/R12-BUILD-FEEDBACK-01-pa12-body.zip');
      assert.deepEqual(c.quantities, {aluminum: 6, pa12: 20, pa12_body: 12, pa12_lid: 8, liner_models: 2, liner_instances: 16, washer_models: 1, washer_instances: 64, l_brackets: 16});
      assert.deepEqual(c.sheet_cutouts, {body_slots: 32, body_upper_round_holes: 8, rail_round_holes: 10, lid_round_holes: 8, total: 58});
      assert.deepEqual(c.body_screws, {positions: 40, by_length_mm: {12: 40}, nuts_by_height_mm: {'2.7': 32, 4: 8}});
      assert.deepEqual(c.pa12_volume_cm3, {body: 152.9813, lid: 120.055, total: 273.0363});
      assert.deepEqual(c.prices, {current_total_jpy: null, status: 'unquoted'});
    }
    const after = JSON.parse(readFileSync(path.join(tmp, ARTIFACT_LEDGER)));
    assert.deepEqual(after.files.filter(e => !mine(e)), others, 'entries of other revisions untouched');
    const added = after.files.filter(mine);
    assert.ok(added.length > 80 && added.every(e => e.status === 'candidate-not-approved'));
    for (const e of added) assert.equal(sha256(read(e.path)), e.sha256, e.path);
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
});

test('active 7U40 selection is R12 while the legacy R10 pointers and current-spec stay untouched', () => {
  const release = json('project/release-state.json');
  assert.equal(release[POINTER_KEY].revision, 'R12-BUILD-FEEDBACK-01');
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

test('a tampered package member hash is reported', async () => {
  const m = json(R12_DIR + '/packages-manifest.json');
  assert.deepEqual(await verifyPackages(root, m), []);
  m.packages.find(p => p.role === 'aluminum').members[1].sha256 = 'f'.repeat(64);
  const errors = await verifyPackages(root, m);
  assert.ok(errors.some(e => e.includes('R12-BUILD-FEEDBACK-01-aluminum.zip')), errors.join('\n'));
});

test('a source file that is missing from the source package is reported', async () => {
  const m = json(R12_DIR + '/packages-manifest.json');
  m.packages.find(p => p.role === 'source').members.pop();
  const errors = await verifyPackages(root, m);
  assert.ok(errors.some(e => /member list differs/.test(e)), errors.join('\n'));
});
