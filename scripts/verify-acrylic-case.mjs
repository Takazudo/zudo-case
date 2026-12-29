// Run after prepare:worker-assets. Map both production origins to local files only.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { startStaticServer } from './lib/static-server.mjs';
import { PRODUCTION_PREVIEW_ORIGIN as preview } from './lib/preview-origin.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const docs = 'https://zudo-case.zudolab.dev';
const path = '/previews/acrylic-case/glass-cyan.html';
const study = JSON.parse(readFileSync('project/acrylic-case/study-spec.json'));
const hosts = new Map([
  [docs, await startStaticServer({ root: 'dist' })],
  [preview, await startStaticServer({ root: 'dist-preview' })],
]);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const failures = [];

async function populated(frame, soft) {
  await frame.locator('#loading').waitFor({ state: 'hidden' });
  await frame.locator('#scale').getByText(/mm/).first().waitFor();
  await frame.waitForFunction((software) => {
    const canvas = document.querySelector('#view');
    const ctx = canvas.getContext(software ? '2d' : 'webgl2');
    if (!ctx || !canvas.width || !canvas.height) return false;
    const copy = document.createElement('canvas').getContext('2d');
    copy.drawImage(canvas, 0, 0, 128, 128);
    const pixels = copy.getImageData(0, 0, 128, 128).data;
    let dark = 0,
      cyan = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] && pixels[i] < 130) dark++;
      if (pixels[i + 1] - pixels[i] > 10) cyan++;
    }
    return dark > 40 && cyan > 40;
  }, soft);
}

async function checkExport(page, id) {
  const pending = page.waitForEvent('download');
  await page.click('#export');
  const file = await pending;
  assert.equal(file.suggestedFilename(), `glass-cyan-${id}-50mm-cover.glb`);
  const bytes = readFileSync(await file.path());
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const scene = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  assert.equal(scene.extras.units, 'm');
  assert.equal(scene.scenes[0].name, id + ' / 50 mm');
  assert.deepEqual(
    scene.scenes[0].nodes.map((i) => scene.nodes[i].name),
    ['lid'],
  );
  assert.equal(scene.nodes.filter((n) => n.name === 'ヘリ固定 M5 · 軸').length, id.endsWith('metal') ? 0 : 4);
}

async function checkQuoteDownloads(page) {
  const root = '/downloads/studies/acrylic-case/';
  const manifest = JSON.parse(readFileSync('dist-preview' + root + 'manifest.json'));
  await page.goto(docs + '/docs/acrylic-case/');
  await page.locator('main a[href="' + preview + root + 'quote.html"]').click();
  await page.waitForURL(preview + root + 'quote.html');
  await page.locator('#model:enabled').waitFor();
  assert.match(await page.locator('h1').innerText(), /仮分割案A/);
  assert.match(await page.locator('main').innerText(), /重なる体積を一度だけ/);
  const checked = new Set();
  // Chromium cancels native downloads on intercepted routes. Exercise real
  // download clicks on the same split build via its loopback HTTP server.
  const local = await browser.newPage({ locale: 'ja-JP' });
  await local.goto(hosts.get(preview).origin + root + 'quote.html');
  const downloaded = new Set();
  for (const [model, variants] of Object.entries(manifest.cases)) {
    await page.selectOption('#model', model);
    for (const [depth, kit] of Object.entries(variants)) {
      await page.setViewportSize(
        depth === '30' ? { width: 390, height: 844 } : { width: 1440, height: 1040 },
      );
      await page.selectOption('#depth', depth);
      assert.equal(
        await page.locator('#status').textContent(),
        model +
          ' / ' +
          depth +
          ' mm　仮分割案A・外注 ' +
          kit.totals.pa12 +
          '個・自宅 ' +
          kit.totals.home +
          '個',
      );
      const cards = page.locator('article');
      assert.equal(await cards.count(), Object.keys(kit.quantities).length);
      for (const [id, row] of Object.entries(kit.quantities)) {
        const part = manifest.parts[id];
        const link = cards.locator('a[download="' + part.file + '"]');
        assert.equal(await link.evaluate((a) => a.href), preview + root + part.file);
        assert.ok(
          (await link.evaluate((a) => a.closest('article').innerText)).includes('　' + row.qty + '個'),
        );
        if (!checked.has(id)) {
          const digest = await link.evaluate(async (a) => {
            const bytes = await (await fetch(a.href)).arrayBuffer();
            const hash = await crypto.subtle.digest('SHA-256', bytes);
            return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
          });
          assert.equal(digest, part.sha256);
          checked.add(id);
        }
        if (!downloaded.has(part.group)) {
          const waiting = local.waitForEvent('download');
          await local.locator('a[download="' + part.file + '"]').click();
          const file = await waiting;
          assert.equal(file.suggestedFilename(), part.file);
          assert.equal(
            createHash('sha256')
              .update(readFileSync(await file.path()))
              .digest('hex'),
            part.sha256,
          );
          downloaded.add(part.group);
        }
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  await local.close();
  assert.equal(checked.size, Object.keys(manifest.parts).length);
  assert.equal(downloaded.size, 2);
  console.log('16 quote lists and both STL download groups verified');
}

async function checkStatusTables(page) {
  await page.goto(docs + '/docs/overview/status/');
  for (const [heading, columns, revisionColumn] of [
    ['系列', 4, 2],
    ['版名', 3, 0],
  ]) {
    const table = page
      .locator('main table')
      .filter({ has: page.locator('thead th:first-child', { hasText: heading }) });
    const rows = await table
      .locator('tbody tr')
      .evaluateAll((rows) => rows.map((row) => Array.from(row.cells, (cell) => cell.textContent.trim())));
    assert.ok(rows.length > 0 && rows.every((row) => row.length === columns), heading);
    const acrylic = rows.filter((row) => row.includes(study.revision) || row.includes('アクリルケース試作'));
    assert.equal(acrylic.length, 1, heading);
    assert.equal(acrylic[0][revisionColumn], study.revision);
    assert.equal(acrylic[0][revisionColumn === 0 ? 1 : 0], 'アクリルケース試作');
    if (revisionColumn === 2) assert.equal(await table.locator('a[href*="/docs/acrylic-case"]').count(), 1);
  }
}

async function checkEmbeddedControls(page, frame) {
  await frame.click('#families [data-key="tenbox-v2"]');
  // Locator.click() could scroll a covered button back into view, hiding a regression.
  async function pressVisible(selector) {
    const button = frame.locator(selector);
    await button.waitFor();
    const box = await button.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const header = await page.locator('header').first().boundingBox();
    assert.ok(box.y >= header.y + header.height, selector + ' below docs header');
    assert.ok(
      await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y) === document.querySelector('main iframe'),
        [x, y],
      ),
      selector,
    );
    await page.mouse.click(x, y);
  }
  async function camera() {
    await pressVisible('#directions [data-key="front"]');
    await frame.locator('#directions [data-key="front"][aria-pressed="true"]').waitFor();
    await pressVisible('#reset');
    await frame.locator('#directions [data-key="iso"][aria-pressed="true"]').waitFor();
  }
  await frame.click('#section');
  await pressVisible('#closeSection');
  await frame.locator('#view').waitFor();
  await camera();
  for (const depth of [50, 30]) {
    await frame.click(`#height [data-key="${depth}"]`);
    await frame.locator(`#height [data-key="${depth}"][aria-pressed="true"]`).waitFor();
    await camera();
  }
  console.log('Unobstructed section and camera buttons', page.viewportSize());
}

try {
  const context = await browser.newContext({ locale: 'ja-JP', viewport: { width: 1440, height: 1040 } });
  context.setDefaultTimeout(90000);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const host = hosts.get(url.origin);
    if (!host) {
      failures.push(url.href);
      return route.abort();
    }
    const response = await route.fetch({ url: host.origin + url.pathname + url.search });
    if (!response.ok()) failures.push(url.href + ' ' + response.status());
    await route.fulfill({ response });
  });
  for (const soft of [true, false]) {
    const page = await context.newPage();
    page.on('pageerror', (e) => failures.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(m.text());
    });
    if (soft) {
      await checkQuoteDownloads(page);
      await checkStatusTables(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.startsWith('webgl') ? null : get.call(this, type, ...args);
        };
      });
    }
    await page.goto(docs + '/docs/acrylic-case/');
    await page.locator('main a[href*="/acrylic-case/preview"]').first().click();
    const iframe = page.locator('main iframe');
    assert.equal(await iframe.getAttribute('src'), preview + path);
    assert.equal(await iframe.getAttribute('loading'), 'lazy');
    await iframe.scrollIntoViewIfNeeded();
    const frame = await (await iframe.elementHandle()).contentFrame();
    await populated(frame, soft);
    if (soft) {
      await checkEmbeddedControls(page, frame);
      await page.setViewportSize({ width: 1440, height: 1040 });
      await frame.goto(preview + path);
      await populated(frame, soft);
      await checkEmbeddedControls(page, frame);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await page.locator(`main a[href="${preview + path}"]`).click();
    await page.waitForURL(preview + path);
    await populated(page, soft);
    console.log(soft ? 'software' : 'WebGL2', 'embed and standalone rendered');
    const choose = async (group, key) => {
      const button = page.locator(`#${group} [data-key="${key}"]`);
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
    };
    if (soft) {
      for (const [id, model] of Object.entries(study.models)) {
        await page.goto(preview + path + '#' + id);
        const group = id.endsWith('metal') ? 'sizes' : 'families';
        await page.locator(`#${group} [data-key="${id}"][aria-pressed="true"]`).waitFor();
        for (const depth of [30, 50]) {
          await choose('height', depth);
          assert.equal(Number(await page.textContent('#width')), model.footprint_mm[0]);
          assert.equal(Number(await page.textContent('#depth')), model.footprint_mm[1]);
          await populated(page, soft);
        }
        if (['7u40-metal', 'printed-5mm', 'tenbox-v2'].includes(id)) {
          await choose('modes', 'cover');
          await checkExport(page, id);
          await choose('modes', 'open');
        }
        console.log(id, '30/50');
      }
      await page.goto(preview + path + '#invalid');
      await page.waitForURL(preview + path + '#7u40-metal');
      await page.reload();
      await populated(page, soft);
    }
    await choose('families', 'printed-5mm');
    if (!soft) {
      await populated(page, soft);
      await page.close();
      continue;
    }
    await choose('modes', 'closed');
    await choose('modes', 'open');
    await page.press('#travel', 'ArrowRight');
    assert.equal(await page.inputValue('#travel'), '81');
    for (const mode of ['base', 'cover', 'explode', 'closed']) await choose('modes', mode);
    for (const style of ['solid', 'glass']) await choose('surfaceStyle', style);
    for (const id of ['rails', 'hardware', 'stand', 'detail']) {
      await page.uncheck('#' + id);
      await page.check('#' + id);
    }
    await page.click('#section');
    await page.press('#sep', 'End');
    assert.match(await page.textContent('#drawing'), /M5 六角ナット/);
    assert.equal(await page.textContent('#sepLabel'), '22 mm');
    await page.keyboard.press('Escape');
    await page.locator('#view').waitFor();
    await page.click('#about');
    assert.match(await page.innerText('#info'), /M5.*φ5.5/);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'about');
    await page.click('#reset');
    await populated(page, soft);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.close();
  }
  assert.deepEqual(failures, []);
  const broken = await context.newPage();
  await broken.route('**/panels.js', (r) => r.abort());
  await broken.goto(preview + path);
  await broken.getByText(/読み込みに失敗/).waitFor();
  console.log('Missing module surfaced to the reader');
} catch (error) {
  console.error(failures);
  throw error;
} finally {
  await browser.close();
  await Promise.all([...hosts.values()].map((server) => server.close()));
}
