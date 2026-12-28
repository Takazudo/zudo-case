#!/usr/bin/env node
// Real-browser verification for the current-assembly viewers and the <CaseViewer> host.
//
//   node scripts/verify-case-viewer.mjs [--out <dir>] [--built] [--gl=swiftshader]
//
// Serves public/ on one port (the "preview origin") and a parent test page on
// another port (cross-origin "docs origin"). The parent markup is the real SSR
// output of src/components/case-viewer.jsx; its client script is either the source
// module (default) or, with --built, the zfb bundle from dist/assets/client/.
// Screenshots go to --out (default: an OS temp dir), never into the repository.
import { createRequire, registerHooks } from 'node:module';
import { mkdtemp, mkdir, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startStaticServer } from './lib/static-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const outDir = resolve(option('--out') || await mkdtemp(join(tmpdir(), 'case-viewer-verify-')));
await mkdir(outDir, { recursive: true });
const useBuilt = args.includes('--built');
const launchArgs = args.includes('--gl=swiftshader') ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const VIEWERS = {
  'zudo-block-v2-7u40hp': { name: 'zudo-block-v2-7U40HP', parts: 230, upAxis: 'z', lidStates: ['closed', 'open'], lift: 60 },
  'tenbox-v2': { name: '10BOX-v2', parts: 202, upAxis: 'y', lidStates: ['closed', 'open', 'exploded'], lift: 90 },
};
const BACKDROPS = ['cool-slate', 'dark-studio', 'warm-neutral', 'paper-white', 'warm-horizon', 'dot-grid', 'brand-orange'];

let passed = 0, failed = 0;
const failures = [];
function check(condition, label, detail) {
  if (condition) { passed++; console.log(`  ok   ${label}`); }
  else { failed++; failures.push(label); console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); }
}
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const boxNear = (a, b, eps = 1e-3) => Array.isArray(a) && a.length === 6 && a.every((v, i) => near(v, b[i], eps));

// ---------- servers ----------
const evilPage = '<!doctype html><meta charset="utf-8"><title>evil</title><p>third-party frame</p>';
const preview = await startStaticServer({ root: join(root, 'public'), routes: { '/__verify/evil.html': { body: evilPage } } });
const third = await startStaticServer({ root: join(root, 'scripts', 'lib'), routes: { '/__verify/evil.html': { body: evilPage } } });

// Render the real component markup against the preview test origin.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) { const result = nextLoad(url, { ...context, format: 'module' }); return { ...result, format: 'module' }; }
    return nextLoad(url, context);
  },
});
globalThis.__ZUDO_CASE_PREVIEW_ORIGIN__ = preview.origin;
const { h } = await import('@takazudo/zfb/zudo-react');
const { renderToString } = await import('@takazudo/zfb/zudo-react/server');
const { CaseViewer } = await import(pathToFileURL(join(root, 'src/components/case-viewer.jsx')).href);
const markup = [
  renderToString(h(CaseViewer, { path: '/previews/viewer/zudo-block-v2-7u40hp/', title: 'zudo-block-v2-7U40HP' })),
  renderToString(h(CaseViewer, { path: '/previews/viewer/tenbox-v2/', title: '10BOX-v2', description: '現行の10BOX-v2一式', height: 700 })),
  renderToString(h(CaseViewer, { path: '/previews/viewer/models/', title: 'timeout probe', poster: '/previews/viewer/posters/tenbox-v2.png' }))
    .replace('data-case-viewer', 'data-case-viewer data-timeout-ms="1500"').replace('id=case-viewer-models', 'id=case-viewer-timeout-probe').replace('id="case-viewer-models"', 'id="case-viewer-timeout-probe"'),
].join('\n');
let clientSource = await readFile(join(root, 'src/components/case-viewer.client.js'), 'utf8');
const coreSource = await readFile(join(root, 'src/components/case-viewer-core.js'), 'utf8');
if (useBuilt) {
  const dir = join(root, 'dist/assets/client');
  const bundle = (await readdir(dir)).find(name => /^case-viewer-[0-9a-f]+\.js$/.test(name));
  if (!bundle) throw new Error('No built case-viewer bundle in dist/assets/client; run pnpm build first');
  clientSource = await readFile(join(dir, bundle), 'utf8');
}
const parentHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CaseViewer host test</title>
<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:0 auto;padding:16px;color:#111;background:#fff}</style></head>
<body><h1>CaseViewer host test (cross-origin)</h1>${markup}<p><button id="after">after</button></p></body></html>`;
const parent = await startStaticServer({
  root: join(root, 'scripts', 'lib'),
  routes: {
    '/parent.html': { body: parentHtml },
    '/assets/client/case-viewer.js': { body: clientSource, type: 'text/javascript; charset=utf-8' },
    '/assets/client/case-viewer-core.js': { body: coreSource, type: 'text/javascript; charset=utf-8' },
  },
});
console.log(`preview origin ${preview.origin}\nparent origin  ${parent.origin}\nthird origin   ${third.origin}\nscreenshots    ${outDir}\nclient         ${useBuilt ? 'built bundle' : 'source module'}`);

const browser = await chromium.launch({ args: launchArgs, executablePath: process.env.CHROMIUM });

function watch(page, label, { allowFailures = [], allowAborted = false } = {}) {
  const issues = [];
  const allowed = url => allowFailures.some(pattern => pattern.test(url || ''));
  page.on('console', message => { if (message.type() === 'error' && !allowed(message.location()?.url)) issues.push(`console.error: ${message.text()} @ ${message.location()?.url}`); });
  page.on('pageerror', error => issues.push(`pageerror: ${error.message}`));
  // Requests cut off because the host deliberately removed a loading iframe are expected when allowAborted.
  page.on('requestfailed', request => { if (!allowed(request.url()) && !(allowAborted && request.failure()?.errorText === 'net::ERR_ABORTED')) issues.push(`requestfailed: ${request.url()} ${request.failure()?.errorText}`); });
  page.on('response', response => { if (response.status() >= 400 && !allowFailures.some(pattern => pattern.test(response.url()))) issues.push(`HTTP ${response.status()}: ${response.url()}`); });
  return issues;
}

const rafCounter = () => {
  window.__rafCallbacks = 0;
  const original = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => original(time => { window.__rafCallbacks++; callback(time); });
};

async function waitReady(page) {
  await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.dataset.viewerState), null, { timeout: 90000 });
  return page.evaluate(() => document.documentElement.dataset.viewerState);
}
const snapshot = page => page.evaluate(() => window.caseViewer.snapshot());
async function settle(page) { await page.waitForFunction(() => !window.caseViewer.snapshot().animating, null, { timeout: 10000 }); await page.waitForTimeout(50); }

async function standalone(id, spec, viewport, shotName) {
  console.log(`\n# standalone ${id} @ ${viewport.width}×${viewport.height}`);
  const model = JSON.parse(await readFile(join(root, `public/previews/viewer/models/${id}.json`), 'utf8'));
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript(rafCounter);
  const page = await context.newPage();
  const issues = watch(page, id);
  const started = Date.now();
  await page.goto(`${preview.origin}/previews/viewer/${id}/`);
  check(await waitReady(page) === 'ready', `${id}: viewer reaches ready`, `${Date.now() - started} ms`);
  let s = await snapshot(page);
  check(s.partCount === spec.parts && s.meshCount === spec.parts && model.parts.length === spec.parts, `${id}: ${spec.parts} parts / meshes loaded`, s.partCount);
  check(await page.locator('.viewer-heading h2').textContent() === spec.name && s.displayName === spec.name, `${id}: visible product name is exactly ${spec.name}`);
  check(boxNear(s.modelBounds, model.bounds), `${id}: geometry bounds equal model bounds`, { got: s.modelBounds, want: model.bounds });
  const b = model.bounds;
  const expectedScene = spec.upAxis === 'z' ? b : [b[0], b[2], -b[4], b[3], b[5], -b[1]];
  check(s.up === spec.upAxis && boxNear(s.sceneBounds, expectedScene), `${id}: one explicit model→scene conversion (${spec.upAxis === 'z' ? 'identity, +Z up' : 'Rx(-90°), +Y up, front -Y → +Z'})`, { got: s.sceneBounds, want: expectedScene });
  const floorExpected = spec.upAxis === 'z' ? b[2] - .6 : b[2] - .8;
  check(near(s.floor, floorExpected), `${id}: shadow floor sits just below the lowest part`, { floor: s.floor, want: floorExpected });
  const checksum = s.checksum;
  const home = new Map(s.offsets.map(([part, , x, y, z]) => [part, [x, y, z]]));
  check([...home.values()].every(p => p.every(v => v === 0)), `${id}: assembled meshes are at their placed coordinates (no extra transform)`);

  // single render loop: idle frames must stop
  await page.waitForTimeout(400);
  const idle0 = await page.evaluate(() => ({ raf: window.__rafCallbacks, frames: window.caseViewer.frames() }));
  await page.waitForTimeout(1500);
  const idle1 = await page.evaluate(() => ({ raf: window.__rafCallbacks, frames: window.caseViewer.frames() }));
  check(idle1.frames - idle0.frames <= 1 && idle1.raf - idle0.raf <= 2, `${id}: render-on-demand is idle (no continuous loop)`, { frames: idle1.frames - idle0.frames, raf: idle1.raf - idle0.raf });

  // background presets
  const ids = await page.$$eval('[data-background]', nodes => nodes.map(node => node.dataset.background));
  check(JSON.stringify(ids) === JSON.stringify(BACKDROPS), `${id}: background presets are exactly the donor set`, ids);
  for (const backdrop of [...BACKDROPS.slice(1), BACKDROPS[0]]) {
    await page.click(`[data-background="${backdrop}"]`);
    s = await snapshot(page);
    if (s.background !== backdrop || s.stageBackdrop !== backdrop) { check(false, `${id}: background ${backdrop}`, s.background); break; }
  }
  check(s.background === 'cool-slate', `${id}: all 7 background presets switch (scene + stage)`);
  await page.click('[data-panel="red"]');
  await page.click('[data-rail="white"]');
  s = await snapshot(page);
  check(s.panelColor === '#b71c1c' && s.railColor === '#ece9e0', `${id}: panel / rail colour controls change materials`, { panel: s.panelColor, rail: s.railColor });
  await page.click('[data-panel="black"]'); await page.click('[data-rail="black"]');

  // category visibility
  const category = model.categories[0];
  const count = model.parts.filter(part => part.cat === category.id).length;
  await page.click(`[data-category="${category.id}"]`);
  s = await snapshot(page);
  check(s.visibleParts === spec.parts - count && s.hidden.includes(category.id), `${id}: hiding category "${category.label}" hides ${count} parts`, s.visibleParts);
  await page.click(`[data-category="${category.id}"]`);
  s = await snapshot(page);
  check(s.visibleParts === spec.parts, `${id}: category shown again`);

  // part selection by clicking the canvas
  await page.click('[data-view="front"]');
  await page.evaluate(() => document.querySelector('.viewer-stage').scrollIntoView({ block: 'center' }));
  // The view preset updates the camera matrix on the next rendered frame.
  // A fixed sleep can project the part with the previous camera on software GL.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const target = model.parts.find(part => part.group === 'body' && /front/.test(part.id)) || model.parts[0];
  const point = await page.evaluate(part => window.caseViewer.screenPoint(part), target.id);
  const hitElement = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [point.x, point.y]);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(100);
  s = await snapshot(page);
  const details = await page.locator('#selection-details').textContent();
  const selectedPart = model.parts.find(part => part.id === s.selected);
  check(Boolean(selectedPart) && details.includes(selectedPart.id) && details.includes(selectedPart.name) && !(await page.locator('#selection-label').isHidden()),
    `${id}: clicking a part selects it and shows name / material / id`, { selected: s.selected, point, hitElement });
  if (s.selected) await page.click('#clear-selection');
  check((await snapshot(page)).selected === null, `${id}: selection clears`);

  // dimensions toggle
  await page.click('[data-view="iso"]');
  await page.click('[data-action="dimensions"]');
  s = await snapshot(page);
  const closed = model.dimensions.closed;
  const want = [closed[3] - closed[0], closed[4] - closed[1], closed[5] - closed[2]];
  check(s.dimensions.visible && s.dimensions.paused === '' && s.dimensions.reference.size.every((v, i) => near(v, want[i])) && await page.locator('.dimension-guide').isVisible(),
    `${id}: dimensions show current closed size ${want.map(v => +v.toFixed(1)).join(' × ')} mm`, s.dimensions);
  await page.screenshot({ path: join(outDir, `${shotName}-dimensions.png`) }).catch(() => {});

  // lid motion: only lid-group meshes move, and return exactly
  for (const lid of spec.lidStates.filter(state => state !== 'closed')) {
    await page.click(`[data-lid="${lid}"]`);
    await settle(page);
    s = await snapshot(page);
    check(s.transition.frames > 0 && s.transition.unpausedFrames === 0, `${id}: dimensions paused on every animated frame of the lid "${lid}" transition`, s.transition);
    const moved = s.offsets.filter(([part, , x, y, z]) => { const p = home.get(part); return p[0] !== x || p[1] !== y || p[2] !== z; });
    if (lid === 'open') {
      const axis = spec.upAxis === 'z' ? 4 : 3;
      check(moved.length > 0 && moved.every(([, group]) => group === model.lid.group) && moved.length === model.parts.filter(part => part.group === model.lid.group).length
        && moved.every(entry => near(entry[axis], spec.lift)), `${id}: lid "open" lifts only the ${moved.length} lid-group meshes by ${spec.lift} mm along scene +${spec.upAxis.toUpperCase()}`, moved.slice(0, 2));
      check(s.dimensions.paused === '' && near(s.dimensions.reference.size[2], model.dimensions.body[5] - model.dimensions.body[2]), `${id}: with the lid off, dimensions resume and show the body`, s.dimensions.reference?.title);
    } else {
      check(s.explode === 1 && moved.length > 0 && s.dimensions.paused !== '', `${id}: lid "${lid}" explodes parts and pauses dimensions`, { explode: s.explode, moved: moved.length });
    }
    await page.click('[data-lid="closed"]');
    await settle(page);
    s = await snapshot(page);
    const back = s.offsets.every(([part, , x, y, z]) => { const p = home.get(part); return p[0] === x && p[1] === y && p[2] === z; });
    check(back && s.pose.lidLift === 0 && s.pose.explode === 0, `${id}: lid "closed" returns every mesh exactly`);
  }

  // exploded view via slider and back
  await page.$eval('#explode', input => { input.value = '100'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  s = await snapshot(page);
  const explodedMoved = s.offsets.filter(([part, , x, y, z]) => { const p = home.get(part); return p[0] !== x || p[1] !== y || p[2] !== z; }).length;
  check(s.explode === 1 && explodedMoved > 0 && s.dimensions.paused !== '', `${id}: exploded view moves ${explodedMoved} parts, dimensions paused`);
  // On narrow screens the lid controls are below the fold. Bring the model
  // back into view for the screenshot and the following canvas controls.
  await page.evaluate(() => document.querySelector('.viewer-stage').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: join(outDir, `${shotName}-exploded.png`) });
  await page.$eval('#explode', input => { input.value = '0'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  s = await snapshot(page);
  check(s.offsets.every(([part, , x, y, z]) => { const p = home.get(part); return p[0] === x && p[1] === y && p[2] === z; }) && s.dimensions.paused === '', `${id}: back to assembled exactly, dimensions resume`);
  await page.click('[data-action="dimensions"]');

  if (id === 'tenbox-v2') {
    const roof = model.parts.find(part => part.id === '50-lid-top-single');
    const bolts = model.parts.filter(part => part.id.startsWith('50-roof-bolt-bracket-lid-'));
    check(await page.locator('#spec-revision').textContent() === 'EXPOSED-RAIL-01'
      && roof && near(roof.box[2], 140.131) && near(roof.box[5], 145.131), 'tenbox-v2: current revision and both roof surfaces');
    check(near(model.dimensions.closed[5], 147.531) && bolts.length === 8
      && bolts.every(part => near(part.box[5], model.dimensions.closed[5])), 'tenbox-v2: closed envelope includes the eight bolt heads');
    for (const suffix of ['', '-full-set']) {
      const url = '/downloads/current/10box-v2-feedback-r02' + suffix + '.zip';
      const response = await page.request.get(preview.origin + url, { maxRedirects: 0 });
      check(response.status() === 404, url + ' retired without redirect', response.status());
    }
    await page.uncheck('[data-stand-toggle]');
    s = await snapshot(page);
    const standCount = model.parts.filter(part => part.group === 'stand').length;
    check(s.visibleParts === spec.parts - standCount && near(s.floor, model.dimensions.body[2] - .8, .05), `${id}: stand toggle hides ${standCount} stand parts and lowers the floor to the body`, { visible: s.visibleParts, floor: s.floor });
    await page.check('[data-stand-toggle]');
    check((await snapshot(page)).visibleParts === spec.parts, `${id}: stand shown again`);
  }

  // reset after orbiting with the keyboard and zooming
  await page.click('[data-action="reset"]');
  const initial = (await snapshot(page)).camera;
  await page.focus('#stage canvas');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.click('[data-action="zoom-in"]');
  const moved = (await snapshot(page)).camera;
  await page.click('[data-action="reset"]');
  const reset = (await snapshot(page)).camera;
  check(!moved.every((v, i) => near(v, initial[i], .5)) && reset.every((v, i) => near(v, initial[i], .01)), `${id}: orbit/zoom then reset restores the iso view`);

  // fullscreen must not throw
  const before = issues.length;
  await page.click('[data-action="fullscreen"]');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.fullscreenElement ? document.exitFullscreen() : null).catch(() => {});
  await page.waitForTimeout(200);
  check(issues.length === before, `${id}: fullscreen request does not throw`, issues.slice(before));

  if (viewport.width < 760) {
    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.viewer-stage').getBoundingClientRect();
      const panel = document.querySelector('.viewer-panel').getBoundingClientRect();
      return { stacked: panel.top >= stage.bottom - 1, overflow: document.documentElement.scrollWidth - window.innerWidth, stageWidth: stage.width };
    });
    check(layout.stacked && layout.overflow <= 0, `${id}: stacked layout below 760 px, no horizontal overflow`, layout);
  } else {
    const panelWidth = await page.evaluate(() => document.querySelector('.viewer-panel').getBoundingClientRect().width);
    check(panelWidth >= 290 && panelWidth <= 340, `${id}: desktop control panel ≈300 px`, panelWidth);
  }

  s = await snapshot(page);
  check(s.checksum === checksum, `${id}: display settings never modified the geometry data`);
  await page.click('[data-action="reset"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(outDir, `${shotName}.png`) });
  check(issues.length === 0, `${id}: no console errors, page errors or failed requests`, issues);
  await context.close();
}

async function embedded() {
  console.log('\n# embedded (cross-origin parent)');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const issues = watch(page, 'parent', { allowAborted: true, allowFailures: [/\/models\/tenbox-v2\.json$/, /\/previews\/viewer\/models\/(?:index\.html)?\?embed=1/] });
  await page.goto(`${parent.origin}/parent.html`);
  await page.waitForFunction(() => document.querySelectorAll('[data-case-viewer][data-enhanced="true"]').length === 3);
  check(true, 'host: client script enhanced 3 roots');
  const block = '#case-viewer-zudo-block-v2-7u40hp', tenbox = '#case-viewer-tenbox-v2', probe = '#case-viewer-timeout-probe';
  check(await page.locator(`${block} img`).getAttribute('src') === `${preview.origin}/previews/viewer/posters/zudo-block-v2-7u40hp.png`, 'host: idle poster comes from the preview origin');
  check(await page.locator(`${block} [data-cv-launch]`).getAttribute('aria-describedby') !== null && await page.locator(`${block} .cv-open`).first().getAttribute('href') === `${preview.origin}/previews/viewer/zudo-block-v2-7u40hp/index.html`, 'host: accessible start button + 別タブで開く link');
  await page.screenshot({ path: join(outDir, 'embed-idle.png') });

  // idle → loading → ready
  await page.click(`${block} [data-cv-launch]`);
  check(await page.getAttribute(block, 'data-state') === 'loading', 'host: start → loading');
  check(await page.evaluate(sel => document.activeElement === document.querySelector(`${sel} [data-cv-live]`), block), 'host: focus moves into the viewer region on start');
  const frameSrc = await page.locator(`${block} iframe`).getAttribute('src');
  const srcUrl = new URL(frameSrc);
  check(srcUrl.origin === preview.origin && srcUrl.searchParams.get('embed') === '1' && srcUrl.searchParams.get('parentOrigin') === parent.origin, 'host: iframe URL carries embed=1 + exact parentOrigin', frameSrc);
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'ready', block, { timeout: 90000 });
  check(true, 'host: loading → ready after the child model load + first render');
  const child = page.frames().find(frame => frame.url().startsWith(`${preview.origin}/previews/viewer/zudo-block-v2-7u40hp/`));
  check(await child.evaluate(() => window.caseViewer.snapshot().bridgeActive && document.documentElement.classList.contains('is-embedded')), 'child: bridge active in embed mode (validated parentOrigin + referrer)');
  await page.waitForTimeout(500);
  const frameHeight = () => page.evaluate(sel => document.querySelector(`${sel} iframe`).getBoundingClientRect().height, block);
  const contentHeight = await child.evaluate(() => Math.ceil(document.querySelector('.viewer-page').getBoundingClientRect().height));
  const h0 = await frameHeight();
  check(near(h0, Math.min(2600, Math.max(200, contentHeight)), 1), 'host: iframe height follows the child content height', { frame: h0, content: contentHeight });

  // resize clamp via the real child window / origin
  const post = (frame, payload, origin) => frame.evaluate(([data, target]) => parent.postMessage(data, target), [payload, origin]);
  await post(child, { type: 'zudo-case-viewer:resize', height: 99999 }, parent.origin);
  await page.waitForTimeout(100);
  check(near(await frameHeight(), 2600, 1), 'host: resize clamps to 2600 px');
  await post(child, { type: 'zudo-case-viewer:resize', height: 12 }, parent.origin);
  await page.waitForTimeout(100);
  check(near(await frameHeight(), 200, 1), 'host: resize clamps to 200 px');
  for (const bad of [Number.NaN, -5, 1e9, '700', null]) await post(child, { type: 'zudo-case-viewer:resize', height: bad }, parent.origin);
  await post(child, { type: 'zudo-case-viewer:unknown' }, parent.origin);
  await page.waitForTimeout(100);
  check(near(await frameHeight(), 200, 1) && await page.getAttribute(block, 'data-state') === 'ready', 'host: non-finite / out-of-range heights and unknown types ignored');
  await post(child, { type: 'zudo-case-viewer:resize', height: contentHeight }, parent.origin);
  await page.waitForTimeout(100);
  check(near(await frameHeight(), contentHeight, 1), 'host: restored content height');

  // wrong source (same preview origin, other window) and wrong origin (third origin)
  await page.evaluate(([previewOrigin, thirdOrigin]) => {
    for (const [id, src] of [['evil-same-origin', `${previewOrigin}/__verify/evil.html`], ['evil-third', `${thirdOrigin}/__verify/evil.html`]]) {
      const frame = document.createElement('iframe'); frame.id = id; frame.src = src; frame.style.cssText = 'width:10px;height:10px;border:0'; document.body.append(frame);
    }
  }, [preview.origin, third.origin]);
  await page.waitForFunction(() => document.querySelectorAll('#evil-same-origin, #evil-third').length === 2);
  await page.waitForTimeout(400);
  const evilSame = page.frames().find(frame => frame.url() === `${preview.origin}/__verify/evil.html`);
  const evilThird = page.frames().find(frame => frame.url() === `${third.origin}/__verify/evil.html`);
  for (const frame of [evilSame, evilThird]) {
    await post(frame, { type: 'zudo-case-viewer:resize', height: 333 }, '*');
    await post(frame, { type: 'zudo-case-viewer:error', reason: 'model-load' }, '*');
  }
  await page.evaluate(() => window.postMessage({ type: 'zudo-case-viewer:error', reason: 'webgl' }, '*'));
  await page.waitForTimeout(200);
  check(near(await frameHeight(), contentHeight, 1) && await page.getAttribute(block, 'data-state') === 'ready', 'host: messages from wrong source / wrong origin / the parent itself are rejected');
  // the child ignores a dispose from the wrong origin
  await evilThird.evaluate(previewOrigin => { const target = parent.frames; for (let i = 0; i < target.length; i++) try { target[i].postMessage({ type: 'zudo-case-viewer:dispose' }, '*'); } catch {} }, preview.origin);
  await page.waitForTimeout(200);
  check(await child.evaluate(() => document.documentElement.dataset.viewerState) === 'ready', 'child: dispose from a wrong origin is ignored');
  await page.screenshot({ path: join(outDir, 'embed-ready.png') });

  // one active viewer: starting another closes the first
  await page.click(`${tenbox} [data-cv-launch]`);
  check(await page.getAttribute(block, 'data-state') === 'idle' && await page.locator(`${block} iframe`).count() === 0 && await page.locator('[data-case-viewer] iframe').count() === 1, 'host: starting a second viewer closes and disposes the first');
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'ready', tenbox, { timeout: 90000 });
  check(true, 'host: second viewer ready');
  const tenboxChild = page.frames().find(frame => frame.url().startsWith(`${preview.origin}/previews/viewer/tenbox-v2/`));
  // context loss reports an error to the host
  await tenboxChild.evaluate(() => window.caseViewer.loseContext());
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'error', tenbox, { timeout: 10000 });
  check(await page.getAttribute(tenbox, 'data-error') === 'context-lost' && await page.locator(`${tenbox} iframe`).count() === 0, 'host: WebGL context loss → error state, iframe disposed');

  // broken model URL → error → retry
  await page.route('**/previews/viewer/models/tenbox-v2.json', route => route.abort('failed'));
  await page.click(`${tenbox} [data-cv-launch]`);
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'error', tenbox, { timeout: 30000 });
  const errorText = await page.locator(`${tenbox} [data-cv-error]`).textContent();
  check(await page.getAttribute(tenbox, 'data-error') === 'model-load' && errorText.length > 0 && (await page.locator(`${tenbox} [data-cv-launch-label]`).textContent()) === 'もう一度読み込む', 'host: broken model URL → error state with retry', errorText);
  await page.screenshot({ path: join(outDir, 'embed-error.png') });
  await page.unroute('**/previews/viewer/models/tenbox-v2.json');
  await page.click(`${tenbox} [data-cv-launch]`);
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'ready', tenbox, { timeout: 90000 });
  check(true, 'host: retry after error reaches ready');

  // close disposes the iframe and returns focus
  await page.click(`${tenbox} [data-cv-close]`);
  check(await page.getAttribute(tenbox, 'data-state') === 'idle' && await page.locator('[data-case-viewer] iframe').count() === 0
    && await page.evaluate(sel => document.activeElement === document.querySelector(`${sel} [data-cv-launch]`), tenbox), 'host: close removes the iframe and focus returns to the start button');

  // child disposes on a dispose message from the validated parent
  await page.click(`${block} [data-cv-launch]`);
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'ready', block, { timeout: 90000 });
  const blockChild = page.frames().find(frame => frame.url().startsWith(`${preview.origin}/previews/viewer/zudo-block-v2-7u40hp/`));
  await page.evaluate(([sel, origin]) => document.querySelector(`${sel} iframe`).contentWindow.postMessage({ type: 'zudo-case-viewer:dispose' }, origin), [block, preview.origin]);
  await page.waitForTimeout(200);
  check(await blockChild.evaluate(() => document.documentElement.dataset.viewerState) === 'disposed', 'child: dispose from the validated parent releases the scene');

  // pagehide / zfb swap events dispose active viewers
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  check(await page.locator('[data-case-viewer] iframe').count() === 0 && await page.getAttribute(block, 'data-state') === 'idle', 'host: pagehide disposes the active viewer');
  await page.click(`${block} [data-cv-launch]`);
  await page.evaluate(() => document.dispatchEvent(new Event('zfb:before-swap')));
  check(await page.locator('[data-case-viewer] iframe').count() === 0, 'host: zfb:before-swap disposes the active viewer');

  // 25 s timeout path (probe root uses data-timeout-ms=1500 and a page that never reports ready)
  await page.click(`${probe} [data-cv-launch]`);
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'error', probe, { timeout: 10000 });
  check(await page.getAttribute(probe, 'data-error') === 'timeout' && await page.locator(`${probe} iframe`).count() === 0, 'host: loading timeout → error state, iframe disposed');
  await page.click(`${probe} [data-cv-error-close]`);
  check(await page.getAttribute(probe, 'data-state') === 'idle', 'host: close from the error state returns to idle');

  check(issues.length === 0, 'host: no console errors / page errors / unexpected failed requests', issues);
  await context.close();
}

try {
  for (const [id, spec] of Object.entries(VIEWERS)) {
    await standalone(id, spec, { width: 1440, height: 900 }, `${id}-desktop-1440`);
    await standalone(id, spec, { width: 390, height: 844 }, `${id}-mobile-390`);
  }
  await embedded();
} catch (error) {
  failed++; failures.push(`uncaught: ${error.message}`);
  console.error(error);
} finally {
  await browser.close();
  await Promise.all([preview.close(), parent.close(), third.close()]);
}
console.log(`\n${passed} passed, ${failed} failed${failures.length ? `\n- ${failures.join('\n- ')}` : ''}\nscreenshots: ${outDir}`);
process.exit(failed ? 1 : 0);
