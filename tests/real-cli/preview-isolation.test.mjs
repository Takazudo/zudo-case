import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, writeFile, readFile, readdir, readlink, access, symlink, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { PRODUCTION_PREVIEW_ORIGIN } from '../../scripts/lib/preview-origin.mjs';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
async function port() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'zudo-real-cli-'));
  const processes = [];
  t.after(async () => {
    for (const run of processes.reverse()) {
      if (run.child.exitCode === null && run.child.signalCode === null) {
        if (run.direct) process.kill(-run.child.pid, 'SIGTERM');
        else run.child.kill('SIGTERM');
      }
      await run.done;
    }
    await rm(root, { recursive: true, force: true });
  });
  for (const dir of ['pages', 'src/components', 'scripts/lib', 'public/previews', 'src/content/docs']) await mkdir(path.join(root, dir), { recursive: true });
  for (const rel of ['scripts/run-site.mjs', 'scripts/lib/preview-origin.mjs', 'src/components/preview-links.jsx']) await cp(path.join(checkout, rel), path.join(root, rel));
  await cp(path.join(checkout, 'src'), path.join(root, 'src'), { recursive: true });
  await cp(path.join(checkout, 'pages'), path.join(root, 'pages'), { recursive: true });
  await cp(path.join(checkout, 'public/assets'), path.join(root, 'public/assets'), { recursive: true });
  await symlink(path.join(checkout, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  await cp(path.join(checkout, 'package.json'), path.join(root, 'package.json'));
  await cp(path.join(checkout, 'pnpm-lock.yaml'), path.join(root, 'pnpm-lock.yaml'));
  await cp(path.join(checkout, 'pnpm-workspace.yaml'), path.join(root, 'pnpm-workspace.yaml'));
  await cp(path.join(checkout, 'tsconfig.json'), path.join(root, 'tsconfig.json'));
  await writeFile(path.join(root, 'pages/defines.d.ts'), 'declare const __KEPT__: string;');
  const authoredConfig = await readFile(path.join(checkout, 'zfb.config.ts'), 'utf8');
  const config = kept => authoredConfig.replace('siteName: \"ZUDO CASE\",', `siteName: \"Fixture\", bundle: { define: { __KEPT__: ${JSON.stringify(JSON.stringify(kept))} } },`);
  await writeFile(path.join(root, 'zfb.config.ts'), config('authored'));
  const page = text => `import { h } from '@takazudo/zfb/zudo-react';\nimport { PreviewFrame } from '../src/components/preview-links.jsx';\nexport default function Page() { return h('main', null, h('p', null, __KEPT__), h('p', null, ${JSON.stringify(text)}), h(PreviewFrame, { path: '/previews/local.html', title: 'Preview' })); }\n`;
  await writeFile(path.join(root, 'pages/index.tsx'), page('initial'));
  await writeFile(path.join(root, 'public/previews/local.html'), '<!doctype html><p>local public asset</p>');
  function launch(command, args = [], override, direct = false) {
    const env = { ...process.env };
    delete env.ZUDO_CASE_PREVIEW_ORIGIN;
    delete env.ZFB_SCRATCH_DIR;
    delete env.ZFB_DEV_BOOT_LAZY;
    delete env.ZUDO_CASE_TEST_ZFB_BINARY;
    if (override !== undefined) env.ZUDO_CASE_PREVIEW_ORIGIN = override;
    const child = direct
      ? spawn(path.join(checkout, 'node_modules/.bin/zfb'), [command, ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
      : spawn(process.execPath, [path.join(root, 'scripts/run-site.mjs'), command, ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const run = { child, direct, output: '' };
    child.stdout.on('data', chunk => { run.output += chunk; });
    child.stderr.on('data', chunk => { run.output += chunk; });
    run.done = once(child, 'close').then(([code, signal]) => ({ code, signal }));
    processes.push(run);
    return run;
  }
  async function servedResponse(run, address, status, matchBody) {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      assert.equal(run.child.exitCode, null, run.output);
      try {
        const response = await fetch(address, { signal: AbortSignal.timeout(2000) });
        const body = Buffer.from(await response.arrayBuffer());
        if (response.status === status && matchBody(body)) return { body, headers: response.headers };
      } catch (error) { if (error.name === 'AssertionError') throw error; }
      await delay(150);
    }
    throw new Error(`Timed out serving ${address}\n${run.output}`);
  }
  async function served(run, address, matches, status = 200) {
    const { body } = await servedResponse(run, address, status, bytes => {
      const text = bytes.toString();
      return matches.every(value => text.includes(value));
    });
    return body.toString();
  }
  async function servedPng(run, address, expected) {
    const { headers } = await servedResponse(run, address, 200, body => body.equals(expected));
    assert.equal(headers.get('content-type'), 'image/png', address);
  }
  async function completes(run) {
    const result = await run.done;
    assert.equal(result.code, 0, run.output);
    return run.output;
  }
  return { root, launch, served, servedPng, completes, config, page };
}

test('real CLI keeps live dev origins through build/check, reloads and distinct ports', { timeout: 180000 }, async t => {
  const f = await fixture(t);
  assert.ok(!(await readdir(f.root)).includes('dist'));
  const ports = await Promise.all([port(), port(), port()]);
  const urls = ports.map(p => `http://127.0.0.1:${p}`);
  const local = f.launch('dev', ['--host', '127.0.0.1', '--port', String(ports[0])]);
  const first = f.launch('dev', ['--host', '127.0.0.1', '--port', String(ports[1]), '--scratch-dir', '.zfb-build/selected'], 'http://localhost:8787');
  const second = f.launch('dev', ['--host', '127.0.0.1', '--port', String(ports[2])], 'https://preview.example.test');
  const origins = ['', 'http://localhost:8787', 'https://preview.example.test'];
  const runs = [local, first, second];
  async function verify(text = 'initial', kept = 'authored') {
    for (const [i, run] of runs.entries()) {
      const html = await f.served(run, urls[i], [`src="${origins[i]}/previews/local.html"`, text, kept]);
      assert.ok(html.includes('border-radius:8px') || html.includes('border-radius: 8px'), html);
      assert.match(html, /loading="lazy"/);
      assert.ok(html.includes(i === 0 ? 'ローカル (public/)' : new URL(origins[i]).host));
    }
  }
  await verify();
  assert.match(await (await fetch(urls[0] + '/previews/local.html')).text(), /local public asset/);
  const siteRuns = path.join(f.root, '.cache/site-runs');
  const runRoots = (await readdir(siteRuns)).map(runDir => path.join(siteRuns, runDir));
  const initialPath = '/assets/images/r6/7u-layout.png';
  const initialFile = path.join(f.root, 'public', initialPath);
  const initialBytes = await readFile(initialFile);
  const updatedBytes = await readFile(path.join(f.root, 'public/assets/images/r6/7u40-rail.png'));
  const livePath = '/assets/live.png';
  const liveFile = path.join(f.root, 'public', livePath);
  const verifyAssets = (asset, bytes) => Promise.all(runs.map((run, i) =>
    bytes ? f.servedPng(run, urls[i] + asset, bytes) : f.served(run, urls[i] + asset, [], 404)));
  await verifyAssets(initialPath, initialBytes);
  for (const runRoot of runRoots) {
    assert.equal(await readlink(path.join(runRoot, 'public')), path.join(f.root, 'public'));
    for (const scratch of ['.zfb-build', '.zfb-build/selected']) {
      const copy = path.join(runRoot, scratch, 'dev-assets', initialPath);
      await assert.rejects(access(copy), { code: 'ENOENT' }, copy);
    }
  }
  await verifyAssets(livePath);
  await writeFile(liveFile, initialBytes);
  await verifyAssets(livePath, initialBytes);
  await writeFile(liveFile, updatedBytes);
  await verifyAssets(livePath, updatedBytes);
  await rm(liveFile);
  await verifyAssets(livePath);
  await rm(initialFile);
  await verifyAssets(initialPath);
  await writeFile(initialFile, initialBytes);
  await verifyAssets(initialPath, initialBytes);
  const check = f.launch('check');
  const build = f.launch('build', ['--no-minify-html']);
  const started = Date.now();
  while (!build.output.includes('info package route')) {
    assert.equal(build.child.exitCode, null, build.output);
    assert.ok(Date.now() - started < 30000, build.output);
    await delay(25);
  }
  const competingBuild = f.launch('build');
  assert.notEqual((await competingBuild.done).code, 0);
  assert.match(competingBuild.output, /Another build owns/);
  await writeFile(path.join(f.root, 'pages/index.tsx'), f.page('edited during build'));
  await Promise.all([f.completes(build), f.completes(check)]);
  const built = await readFile(path.join(f.root, 'dist/index.html'), 'utf8');
  assert.ok(built.includes(`src="${PRODUCTION_PREVIEW_ORIGIN}/previews/local.html"`));
  assert.ok(built.includes('initial'));
  assert.ok(!built.includes('edited during build'));
  await verify('edited during build');
  await writeFile(path.join(f.root, 'pages/index.tsx'), f.page('edited source'));
  await verify('edited source');
  await writeFile(path.join(f.root, 'pages/added.tsx'), `import { h } from '@takazudo/zfb/zudo-react'; export default () => h('p', null, 'new route');`);
  await f.served(local, urls[0] + '/added/', ['new route']);
  await rm(path.join(f.root, 'pages/added.tsx'));
  await f.served(local, urls[0] + '/added/', [], 404);
  await writeFile(path.join(f.root, 'zfb.config.ts'), f.config('changed config'));
  await verify('edited source', 'changed config');
  await verifyAssets(initialPath, initialBytes);
  const previewPort = await port();
  const preview = f.launch('preview', ['--host', '127.0.0.1', '--port', String(previewPort)]);
  await f.served(preview, `http://127.0.0.1:${previewPort}`, [`src="${PRODUCTION_PREVIEW_ORIGIN}/previews/local.html"`, 'initial']);
  for (const run of [...runs, preview]) { run.child.kill('SIGTERM'); await run.done; }
  assert.deepEqual(await readdir(path.join(f.root, '.cache/site-runs')), []);
});

test('real direct CLI scratch/define isolation works but reads mutable checkout inputs', { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const firstPort = await port();
  const secondPort = await port();
  // Boot the two direct processes one after the other. Before zudo-doc 15, the routes plugin staged its
  // route sources into <project root>/.zudo-doc/routes-src on every start, so two direct CLIs cold-booting
  // at the same moment in one root could delete each other's staged files. zudo-doc 15 and later load
  // compiled route modules from the package and stage nothing; the sequential boot is kept as is.
  const first = f.launch('dev', ['--host', '127.0.0.1', '--port', String(firstPort), '--scratch-dir', '.zfb-build/direct-first', '--define', '__ZUDO_CASE_PREVIEW_ORIGIN__="http://localhost:8787"'], undefined, true);
  await f.served(first, `http://127.0.0.1:${firstPort}`, ['http://localhost:8787/previews/local.html']);
  const second = f.launch('dev', ['--host', '127.0.0.1', '--port', String(secondPort), '--scratch-dir', '.zfb-build/direct-second', '--define', '__ZUDO_CASE_PREVIEW_ORIGIN__="https://preview.example.test"'], undefined, true);
  await f.served(second, `http://127.0.0.1:${secondPort}`, ['https://preview.example.test/previews/local.html']);
  await f.served(first, `http://127.0.0.1:${firstPort}`, ['http://localhost:8787/previews/local.html']);
  await f.completes(f.launch('build', ['--scratch-dir', '.zfb-build/direct-build', '--define', `__ZUDO_CASE_PREVIEW_ORIGIN__=${JSON.stringify(PRODUCTION_PREVIEW_ORIGIN)}`], undefined, true));
  await f.served(first, `http://127.0.0.1:${firstPort}`, ['http://localhost:8787/previews/local.html']);
  await f.served(second, `http://127.0.0.1:${secondPort}`, ['https://preview.example.test/previews/local.html']);
  await writeFile(path.join(f.root, 'pages/index.tsx'), f.page('shared authored change'));
  await f.served(first, `http://127.0.0.1:${firstPort}`, ['shared authored change']);
  await f.served(second, `http://127.0.0.1:${secondPort}`, ['shared authored change']);
});
