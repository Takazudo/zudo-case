import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const read = rel => readFile(new URL(`../${rel}`, import.meta.url));
const missing = async rel => {
  try {
    await access(new URL(`../${rel}`, import.meta.url));
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
};

test('Graphite is explicit in the runtime config and the scaffold preset', async () => {
  const config = (await read('zfb.config.ts')).toString();
  const preset = JSON.parse(await read('setup.preset.json'));
  assert.match(config, /themePack: "graphite"/);
  assert.equal(preset.themePack, 'graphite');
});

test('sharing metadata points at the committed card and keeps noindex', async () => {
  const config = (await read('zfb.config.ts')).toString();
  assert.match(config, /siteUrl: "https:\/\/zudo-case\.zudolab\.dev"/);
  assert.match(config, /logo: "\/img\/zudo-case-logo\.svg"/);
  assert.match(config, /ogImage: "\/img\/social-card\.png"/);
  assert.match(config, /ogSiteName: true/);
  assert.match(config, /twitterCard: "summary_large_image"/);
  assert.match(config, /svg: "\/favicon\.svg"/);
  assert.match(config, /noindex: true/);
});

test('social-card.png is a 1200x630 opaque PNG (zudo-doc declares these og:image dimensions)', async () => {
  const png = await read('public/img/social-card.png');
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.subarray(12, 16).toString('latin1'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.equal(png[25], 2);
  assert.equal(await missing('public/img/ogp.png'), true);
});

test('approved social-card source is a path-only 1200x630 SVG', async () => {
  const svg = (await read('brand/source/social-card.svg')).toString();
  assert.match(svg, /viewBox="0 0 1200 630"/);
  assert.doesNotMatch(svg, /<text\b|<image\b/);
});

test('favicon.svg is the adaptive case mark, not the scaffold purple Z', async () => {
  const svg = (await read('public/favicon.svg')).toString();
  assert.match(svg, /prefers-color-scheme: dark/);
  assert.match(svg, /#111111/);
  assert.match(svg, /#ffffff/);
  assert.doesNotMatch(svg, /#7c3aed/);
  assert.doesNotMatch(svg, />Z</);
});

test('raster favicons keep the committed scaffold sizes', async () => {
  const png16 = await read('public/favicon-16x16.png');
  const png32 = await read('public/favicon-32x32.png');
  const apple = await read('public/apple-touch-icon.png');
  assert.equal(png16.readUInt32BE(16), 16);
  assert.equal(png16.readUInt32BE(20), 16);
  assert.equal(png32.readUInt32BE(16), 32);
  assert.equal(png32.readUInt32BE(20), 32);
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
});

test('logo SVG is a transparent mask source, not an opaque rectangle', async () => {
  const svg = (await read('public/img/zudo-case-logo.svg')).toString();
  assert.match(svg, /viewBox="0 0 1200 630"/);
  assert.doesNotMatch(svg, /<rect\b/);
  assert.doesNotMatch(svg, /<image\b|<text\b/);
});
