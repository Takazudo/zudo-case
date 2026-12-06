// Verify R12-BUILD-FEEDBACK-01 (the current 7U40 design candidate), synchronize the public
// copies of its packages, the active 7U40 selection `current_metal_7u40_candidate` in
// project/release-state.json and its entries in project/artifact-manifest.json.
// `--check` verifies without writing and fails on any drift.
// The legacy `current_fullset_candidate` (R10-FULLSET-01) and project/current-spec.json are
// left untouched; the superseded R11-BUILD-FEEDBACK-04 files are verified by sync-r11.mjs.
import {readFileSync, writeFileSync, readdirSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readZip, sha256} from './lib/r11-contract.mjs';
import {checkR12Contract, deriveR12Facts, R12_DIR, R12_REVISION, R12_PREVIEW} from './lib/r12-contract.mjs';

export const POINTER_FILES = ['project/release-state.json'];
export const POINTER_KEY = 'current_metal_7u40_candidate';
export const ARTIFACT_LEDGER = 'project/artifact-manifest.json';
const FIT_TEST_ORDER_PACKET = 'public/downloads/candidate/fit-test-order-pack-DRAFT.zip';
export const ROLES = ['source', 'pa12', 'pa12-body', 'aluminum', 'home-print'];
// Private account details that a published copy must not carry (mailbox links, a private storage path).
export const PRIVATE_DETAIL = /mail\.google\.com\/mail|codex-artifacts\//;
const PUBLIC_DIR = 'public/downloads/candidate';
// Rendered from the preview for the design page; recorded in the file-identity ledger only.
export const IMAGE_DIR = 'public/images/metal-case/r12-build-feedback-01';
const SOURCE_SKIP = ['packages/', 'packages-manifest.json'];

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, {withFileTypes: true})) {
    if (e.name === '__pycache__') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base)); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

export async function verifyPackages(root, pkgManifest) {
  const errors = [];
  const rev = p => path.join(root, R12_DIR, p);
  const roles = pkgManifest.packages.map(p => p.role);
  if (JSON.stringify(roles) !== JSON.stringify(ROLES)) errors.push('package roles: ' + roles);
  if (pkgManifest.revision !== R12_REVISION || pkgManifest.production_approved !== false) errors.push('packages-manifest revision/approval');
  for (const pkg of pkgManifest.packages) {
    const expectedPublic = `${PUBLIC_DIR}/${R12_REVISION}-${pkg.role}.zip`;
    if (pkg.public_path !== expectedPublic || pkg.url !== expectedPublic.replace(/^public/, '')) errors.push(`${pkg.role}: unexpected public path`);
    const where = pkg.role === 'source' ? path.join(root, pkg.public_path) : rev(pkg.path);
    const label = pkg.role === 'source' ? pkg.public_path : pkg.path;
    let blob;
    try { blob = readFileSync(where); } catch { errors.push(`${label}: missing; run package.py`); continue; }
    if (blob.length !== pkg.bytes || sha256(blob) !== pkg.sha256) { errors.push(`${label}: bytes/sha256 differ from packages-manifest; rerun package.py`); continue; }
    const entries = await readZip(blob);
    if (JSON.stringify(entries.map(e => e.name)) !== JSON.stringify(pkg.members.map(m => m.name))) errors.push(`${label}: member list differs from packages-manifest`);
    for (const m of pkg.members) {
      const e = entries.find(x => x.name === m.name);
      if (!e || sha256(e.data) !== m.sha256) { errors.push(`${label}:${m.name}: content differs from manifest`); continue; }
      if (PRIVATE_DETAIL.test(e.data.toString('latin1'))) errors.push(`${label}:${m.name}: carries a private mailbox link or storage path`);
      if (m.name === 'START-HERE.md' && pkg.role !== 'source') continue;
      if (pkg.role !== 'source' && !m.source.startsWith('out/')) { errors.push(`${label}:${m.name}: member not sourced from out/`); continue; }
      try { if (sha256(readFileSync(rev(m.source))) !== m.sha256) errors.push(`${label}:${m.name}: differs from ${m.source}; rerun package.py`); }
      catch { errors.push(`${label}:${m.name}: source ${m.source} missing`); }
    }
    if (pkg.role === 'source') {
      // The source package is the whole revision folder except the generated packages.
      const expected = listFiles(rev('')).filter(f => !SOURCE_SKIP.some(s => f === s || f.startsWith(s)));
      if (JSON.stringify(expected) !== JSON.stringify(pkg.members.map(m => m.source).sort())) errors.push('source package member list differs from the revision folder; rerun package.py');
    }
  }
  return errors;
}

export function verifyPreview(root, facts) {
  const record = facts.previewManifest.preview_html;
  let blob;
  try { blob = readFileSync(path.join(root, R12_PREVIEW)); } catch { return [`${R12_PREVIEW}: missing`]; }
  return record && blob.length === record.bytes && sha256(blob) === record.sha256 ? [] : [`${R12_PREVIEW}: differs from the build recorded in out/preview-manifest.json`];
}

export function buildPointer(root, pkgManifest) {
  const f = deriveR12Facts(root);
  const url = role => pkgManifest.packages.find(p => p.role === role).url;
  return {
    revision: f.revision,
    model: f.model,
    base_revision: f.base_revision,
    previous_revision: f.previous_revision,
    status: f.status,
    production_approved: f.production_approved,
    source: R12_DIR + '/',
    manifest_path: R12_DIR + '/out/parts-manifest.json',
    manifest_sha256: sha256(f.manifestBytes),
    preview: R12_PREVIEW.replace(/^public/, ''),
    packages: Object.fromEntries(ROLES.map(r => [r, url(r)])),
    quantities: {
      aluminum: f.counts.aluminum, pa12: f.counts.pa12, pa12_body: f.counts.pa12_body, pa12_lid: f.counts.pa12_lid,
      liner_models: f.counts.liner_models, liner_instances: f.liner_instances,
      washer_models: f.counts.washer_models, washer_instances: f.washer_instances, l_brackets: f.l_brackets,
    },
    sheet_cutouts: f.sheet_cutouts,
    body_slot_mm: f.body_slot_mm,
    upper_round_hole_mm: f.upper_round_hole_mm,
    body_screws: {positions: f.screws.positions, by_length_mm: f.screws.by_length_mm, nuts_by_height_mm: f.screws.nuts_by_height_mm},
    pa12_volume_cm3: f.pa12_volume_cm3,
    prices: {current_total_jpy: null, status: 'unquoted'},
    current_doc: 'metal-case/design/r12-build-feedback-01.mdx',
  };
}

const encode = x => JSON.stringify(x, null, 2) + '\n';

// Returns {errors, changed}. In check mode nothing is written.
export async function runSync({root, check}) {
  const errors = [];
  const changed = [];
  const read = p => readFileSync(path.join(root, p));
  let pkgManifest;
  try { pkgManifest = JSON.parse(read(R12_DIR + '/packages-manifest.json')); } catch { return {errors: ['packages-manifest.json missing; run package.py'], changed}; }
  errors.push(...checkR12Contract(root));
  if (errors.length) return {errors, changed};
  errors.push(...await verifyPackages(root, pkgManifest));
  errors.push(...verifyPreview(root, deriveR12Facts(root)));
  if (errors.length) return {errors, changed};

  const put = (target, bytes) => {
    let current = null;
    try { current = read(target); } catch {}
    if (current && current.equals(bytes)) return;
    if (check) { errors.push(`drift: ${target}`); return; }
    mkdirSync(path.dirname(path.join(root, target)), {recursive: true});
    writeFileSync(path.join(root, target), bytes);
    changed.push(target);
  };
  const roleCopies = pkgManifest.packages.filter(p => p.role !== 'source');
  for (const p of roleCopies) put(p.public_path, read(R12_DIR + '/' + p.path));

  const pointer = buildPointer(root, pkgManifest);
  for (const p of POINTER_FILES) {
    const doc = JSON.parse(read(p));
    let next = doc;
    if (Object.hasOwn(doc, POINTER_KEY)) next[POINTER_KEY] = pointer;
    else {
      next = {};
      for (const [k, v] of Object.entries(doc)) { next[k] = v; if (k === 'current_fullset_candidate') next[POINTER_KEY] = pointer; }
      if (!Object.hasOwn(next, POINTER_KEY)) next[POINTER_KEY] = pointer;
    }
    put(p, Buffer.from(encode(next)));
  }

  // File-identity ledger: every file of the revision folder and its public copies.
  const owned = [...listFiles(path.join(root, R12_DIR)).map(f => `${R12_DIR}/${f}`), R12_PREVIEW, ...pkgManifest.packages.map(p => p.public_path),
    ...listFiles(path.join(root, IMAGE_DIR)).map(f => `${IMAGE_DIR}/${f}`)];
  const ledger = JSON.parse(read(ARTIFACT_LEDGER));
  const mine = p => p.startsWith(R12_DIR + '/') || p === R12_PREVIEW || p.startsWith(`${PUBLIC_DIR}/${R12_REVISION}-`) || p.startsWith(IMAGE_DIR + '/');
  const entries = owned.map(p => {
    // Public role packages are written above; in check mode they are read as they are.
    let b; try { b = read(p); } catch { b = null; }
    return b ? {path: p, bytes: b.length, sha256: sha256(b), status: 'candidate-not-approved'} : null;
  });
  if (entries.includes(null)) errors.push('an R12 file listed for the artifact ledger is missing');
  else {
    const first = ledger.files.findIndex(e => mine(e.path));
    const rest = ledger.files.filter(e => !mine(e.path));
    // prepare-fit-test-order.py requires its own record to stay the last entry, so new entries go in front of it.
    const tail = rest.length && rest.at(-1).path === FIT_TEST_ORDER_PACKET ? rest.length - 1 : rest.length;
    const at = first < 0 ? tail : ledger.files.slice(0, first).filter(e => !mine(e.path)).length;
    rest.splice(at, 0, ...entries);
    put(ARTIFACT_LEDGER, Buffer.from(encode({...ledger, files: rest})));
  }
  return {errors, changed};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const {errors, changed} = await runSync({root, check});
  if (errors.length) {
    console.error(errors.join('\n'));
    console.error(`${R12_REVISION} ${check ? 'check' : 'sync'} failed (${errors.length} problem(s)).`);
    process.exitCode = 1;
  } else {
    console.log(`${R12_REVISION} ${check ? 'verified' : 'synchronized'}${changed.length ? ': updated ' + changed.join(', ') : ''}. Nominal data/hash check only; not physical validation or manufacturing approval.`);
  }
}
