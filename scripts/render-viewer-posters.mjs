#!/usr/bin/env node
// Render the <CaseViewer> idle posters from the real current-assembly viewers.
//
//   node scripts/render-viewer-posters.mjs [--gl=swiftshader]
//
// Serves public/ locally, opens each standalone viewer in poster-capture mode
// (?capture=1: stage only, default cool-slate backdrop, assembled iso view) at
// 1200×750 CSS px / deviceScaleFactor 1 in headless Chromium and writes
// public/previews/viewer/posters/<slug>.png. Posters depict only the adopted current
// assemblies (models/<slug>.json); no comparison images or donor assets are used.
import { createRequire } from 'node:module';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './lib/static-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const SLUGS = ['zudo-block-v2-7u40hp', 'tenbox-v2'];
const SIZE = { width: 1200, height: 750 };
const MAX_BYTES = 400 * 1024;
const launchArgs = process.argv.includes('--gl=swiftshader') ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const { chromium } = createRequire(import.meta.url)('playwright');

const outDir = join(root, 'public/previews/viewer/posters');
await mkdir(outDir, { recursive: true });
const server = await startStaticServer({ root: join(root, 'public') });
const browser = await chromium.launch({ args: launchArgs, executablePath: process.env.CHROMIUM });
let failed = false;
try {
  for (const slug of SLUGS) {
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${server.origin}/previews/viewer/${slug}/?capture=1`);
    await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.dataset.viewerState), null, { timeout: 120000 });
    if (await page.evaluate(() => document.documentElement.dataset.viewerState) !== 'ready') throw new Error(`${slug}: viewer failed to load`);
    // Let the resize observer and backdrop settle, then wait for two painted frames.
    await page.waitForTimeout(600);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const file = join(outDir, `${slug}.png`);
    await page.locator('.viewer-stage').screenshot({ path: file, animations: 'disabled' });
    const { size } = await stat(file);
    const ok = size <= MAX_BYTES && errors.length === 0;
    failed ||= !ok;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} ${SIZE.width}×${SIZE.height} ${(size / 1024).toFixed(0)} KiB${errors.length ? ` errors: ${errors.join('; ')}` : ''}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
