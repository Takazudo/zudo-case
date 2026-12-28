import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { resolvePreviewOrigin, previewUrl, previewSourceLabel, PRODUCTION_PREVIEW_ORIGIN } from '../scripts/lib/preview-origin.mjs';
import { missingPreviewTargets } from '../scripts/lib/preview-links-check.mjs';
import { renderReferencePages, loadCurrent7u40Inputs, ARCHIVE_7U40 } from '../scripts/sync-reference-tables.mjs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

test('production, dev, and override origins', () => {
  assert.equal(resolvePreviewOrigin(), PRODUCTION_PREVIEW_ORIGIN);
  assert.equal(resolvePreviewOrigin({ dev: true }), '');
  assert.equal(resolvePreviewOrigin({ dev: true, override: 'http://localhost:8787/' }), 'http://localhost:8787');
  assert.equal(previewUrl('/previews/r8-simple-lid.html', ''), '/previews/r8-simple-lid.html');
  assert.equal(previewUrl('/previews/r8-simple-lid.html', PRODUCTION_PREVIEW_ORIGIN), `${PRODUCTION_PREVIEW_ORIGIN}/previews/r8-simple-lid.html`);
  assert.equal(previewSourceLabel(''), 'ローカル (public/)');
  assert.equal(previewSourceLabel(PRODUCTION_PREVIEW_ORIGIN), 'zudo-case-preview.zudolab.dev');
  assert.throws(() => resolvePreviewOrigin({ override: 'http://localhost:8787/path' }));
});

test('named HTML views keep the selected preview origin and cannot add another path', () => {
  const view = '/previews/r15-no-corner-brackets-01.html#bracket';
  for (const origin of ['', PRODUCTION_PREVIEW_ORIGIN]) assert.equal(previewUrl(view, origin), origin + view);
  for (const bad of ['/downloads/x.zip#top','/previews/x.html#../test','/previews/../x.html#bracket','/previews/x.html#bracket?a=1'])
    assert.throws(() => previewUrl(bad, ''), /Invalid preview asset path/);
});

test('missing markdown, frame/component, and generated preview targets fail', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zudo-preview-links-'));
  try {
    await mkdir(path.join(dir, 'downloads/reference'), { recursive: true });
    await mkdir(path.join(dir, 'previews/ok'), { recursive: true });
    await writeFile(path.join(dir, 'previews/ok/index.html'), '<!doctype html>');
    await mkdir(path.join(dir, 'previews/no-index'), { recursive: true });
    assert.deepEqual(await missingPreviewTargets('<CaseViewer path="/previews/ok/" title="x" />', dir), []);
    assert.deepEqual(await missingPreviewTargets('<CaseViewer path="/previews/no-index/" title="x" />', dir), ['/previews/no-index/']);
    const forms = [
      '[file](/downloads/reference/missing.zip)',
      '<iframe src="/previews/missing.html" />',
      '<PreviewFrame path="/previews/missing.html" />',
      '<PreviewLink path="/downloads/reference/missing.zip">file</PreviewLink>',
      '<CaseViewer path="/previews/missing-viewer/" title="x" />',
      '<CaseViewer path="/previews/ok/" title="x" poster="/previews/missing.png" />',
    ];
    for (const form of forms) assert.equal((await missingPreviewTargets(form, dir)).length, 1, form);
    const spec = JSON.parse(await readFile(new URL('../project/current-spec.json', import.meta.url), 'utf8'));
    const pages = renderReferencePages(spec, await loadCurrent7u40Inputs(fileURLToPath(new URL('../', import.meta.url))));
    const active = pages.find(page => page.rel === 'src/content/docs/metal-case/models/7u40.mdx').text;
    assert.ok(active.includes('EXPOSED-RAIL-02') && !active.includes('R15-NO-CORNER'));
    const generated = pages.find(page => page.rel.endsWith('archive/metal-case/models/7u40.mdx')).text;
    assert.deepEqual((await missingPreviewTargets(generated, dir)).sort(), ['/downloads/candidate/R15-NO-CORNER-BRACKETS-01-source.zip', '/previews/r15-no-corner-brackets-01.html']);
    const archived = pages.find(page => page.rel === ARCHIVE_7U40).text;
    assert.ok((await missingPreviewTargets(archived, dir)).length >= 3);
    await writeFile(path.join(dir, 'previews/r8-simple-lid.html'), 'ok');
    assert.deepEqual(await missingPreviewTargets('<PreviewFrame path="/previews/r8-simple-lid.html" />', dir), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('per-run config preserves definitions and resolves the canonical build output', async () => {
  const { previewRunConfig } = await import('../scripts/lib/preview-origin.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zudo-preview-config-'));
  try {
    for (const [index, outDir] of [undefined, 'custom-output', '/tmp/absolute-output'].entries()) {
      const caseRoot = path.join(dir, String(index));
      await mkdir(caseRoot);
      await writeFile(path.join(caseRoot, 'zfb.config.mjs'), `export default ${JSON.stringify({ outDir, bundle: { define: { KEPT: '42' } } })};\n`);
      for (const command of ['dev', 'build', 'check', 'preview']) {
        const file = path.join(caseRoot, `run-${index}-${command}.mjs`);
        await writeFile(file, previewRunConfig({ root: caseRoot, command, origin: 'https://preview.example.test' }).replace('/zfb.config.ts', '/zfb.config.mjs'));
        // A data import exercises the emitted config expression without launching zfb.
        const { default: config } = await import(`${file}?config=${index}`);
        assert.equal(config.bundle.define.KEPT, '42');
        assert.equal(JSON.parse(config.bundle.define.__ZUDO_CASE_PREVIEW_ORIGIN__), 'https://preview.example.test');
        assert.equal(config.outDir, command === 'dev' ? 'dist' : path.resolve(caseRoot, outDir || 'dist'));
      }
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
