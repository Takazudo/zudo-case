import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MESSAGE_TYPES, MIN_FRAME_HEIGHT, MAX_FRAME_HEIGHT, DEFAULT_FRAME_HEIGHT, LOAD_TIMEOUT_MS,
  clampFrameHeight, parseViewerMessage, frameOrigin, acceptViewerEvent, buildFrameSrc, defaultPosterPath, initialFrameHeight,
} from '../src/components/case-viewer-core.js';
import {
  MESSAGE_TYPES as CHILD_TYPES, parseOrigin, resolveParentOrigin, normalizeHeight, normalizeErrorReason, parseParentMessage,
} from '../public/previews/viewer/shared/embed-bridge.js';

const DOCS = 'https://zudo-case.zudolab.dev';
const PREVIEW = 'https://zudo-case-preview.zudolab.dev';
const PAGE = `${DOCS}/docs/tenbox-v2/preview/`;
const childWindow = { name: 'child' };
const otherWindow = { name: 'other' };
const frame = { src: `${PREVIEW}/previews/viewer/tenbox-v2/?embed=1&parentOrigin=${encodeURIComponent(DOCS)}`, contentWindow: childWindow };
const event = (data, overrides = {}) => ({ origin: PREVIEW, source: childWindow, data, ...overrides });

test('host and child agree on the message protocol', () => {
  assert.deepEqual({ ...MESSAGE_TYPES }, { ...CHILD_TYPES });
  assert.equal(LOAD_TIMEOUT_MS, 25000);
  assert.equal(MIN_FRAME_HEIGHT, 200);
  assert.equal(MAX_FRAME_HEIGHT, 2600);
});

test('valid messages from the live frame are accepted', () => {
  assert.deepEqual(acceptViewerEvent(event({ type: MESSAGE_TYPES.ready }), frame, PAGE), { type: 'ready' });
  assert.deepEqual(acceptViewerEvent(event({ type: MESSAGE_TYPES.resize, height: 1234.2 }), frame, PAGE), { type: 'resize', height: 1235 });
  for (const reason of ['timeout', 'model-load', 'webgl', 'context-lost'])
    assert.deepEqual(acceptViewerEvent(event({ type: MESSAGE_TYPES.error, reason }), frame, PAGE), { type: 'error', reason });
});

test('wrong origin, wrong source and missing frame are rejected', () => {
  const ready = { type: MESSAGE_TYPES.ready };
  assert.equal(acceptViewerEvent(event(ready, { origin: DOCS }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready, { origin: 'https://evil.example' }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready, { origin: 'null' }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready, { origin: `${PREVIEW}:443` }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready, { source: otherWindow }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready, { source: null }), frame, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready), { src: frame.src, contentWindow: null }, PAGE), null);
  assert.equal(acceptViewerEvent(event(ready), null, PAGE), null);
});

test('same-origin dev frames resolve against the page origin', () => {
  const dev = { src: '/previews/viewer/tenbox-v2/?embed=1', contentWindow: childWindow };
  assert.equal(frameOrigin(dev.src, 'http://localhost:4321/docs/x/'), 'http://localhost:4321');
  assert.deepEqual(acceptViewerEvent({ origin: 'http://localhost:4321', source: childWindow, data: { type: MESSAGE_TYPES.ready } }, dev, 'http://localhost:4321/docs/x/'), { type: 'ready' });
  assert.equal(acceptViewerEvent({ origin: PREVIEW, source: childWindow, data: { type: MESSAGE_TYPES.ready } }, dev, 'http://localhost:4321/docs/x/'), null);
  assert.equal(frameOrigin('javascript:alert(1)', PAGE), null);
  assert.equal(frameOrigin('about:blank', PAGE), null);
});

test('unknown types and malformed payloads are rejected', () => {
  for (const data of [null, undefined, 'zudo-case-viewer:ready', 42, [], [{ type: MESSAGE_TYPES.ready }], {}, { type: 'prototype-viewer-ready' },
    { type: 'zudo-case-viewer:unknown' }, { type: MESSAGE_TYPES.dispose }, { type: MESSAGE_TYPES.error }, { type: MESSAGE_TYPES.error, reason: 'oops' },
    { type: MESSAGE_TYPES.error, reason: ['timeout'] }])
    assert.equal(parseViewerMessage(data), null, JSON.stringify(data));
});

test('non-finite and out-of-range heights are rejected; valid heights clamp to 200–2600', () => {
  for (const height of [NaN, Infinity, -Infinity, 0, -1, -500, 100001, 1e12, '800', null, undefined, {}, true])
    assert.equal(parseViewerMessage({ type: MESSAGE_TYPES.resize, height }), null, String(height));
  assert.equal(clampFrameHeight(1), MIN_FRAME_HEIGHT);
  assert.equal(clampFrameHeight(199.5), MIN_FRAME_HEIGHT);
  assert.equal(clampFrameHeight(640), 640);
  assert.equal(clampFrameHeight(2600), MAX_FRAME_HEIGHT);
  assert.equal(clampFrameHeight(99999), MAX_FRAME_HEIGHT);
  assert.equal(initialFrameHeight(undefined), DEFAULT_FRAME_HEIGHT);
  assert.equal(initialFrameHeight('720'), 720);
  assert.equal(initialFrameHeight(5000), MAX_FRAME_HEIGHT);
  assert.equal(initialFrameHeight('abc'), DEFAULT_FRAME_HEIGHT);
});

test('frame URL carries embed=1 and the exact parent origin', () => {
  const src = buildFrameSrc(`${PREVIEW}/previews/viewer/tenbox-v2/`, DOCS, PAGE);
  const url = new URL(src);
  assert.equal(url.origin, PREVIEW);
  assert.equal(url.pathname, '/previews/viewer/tenbox-v2/');
  assert.equal(url.searchParams.get('embed'), '1');
  assert.equal(url.searchParams.get('parentOrigin'), DOCS);
  const dev = new URL(buildFrameSrc('/previews/viewer/tenbox-v2/', 'http://localhost:4321', 'http://localhost:4321/docs/a/'));
  assert.equal(dev.origin, 'http://localhost:4321');
  assert.equal(defaultPosterPath('/previews/viewer/tenbox-v2/'), '/previews/viewer/posters/tenbox-v2.png');
  assert.equal(defaultPosterPath('/previews/viewer/zudo-block-v2-7u40hp/index.html'), '/previews/viewer/posters/zudo-block-v2-7u40hp.png');
  assert.equal(defaultPosterPath('/previews/r8-simple-lid.html'), null);
});

test('child accepts only an explicit http(s) parent origin that matches the referrer', () => {
  assert.equal(parseOrigin(DOCS), DOCS);
  assert.equal(parseOrigin(`${DOCS}/`), DOCS);
  assert.equal(parseOrigin('http://localhost:4321'), 'http://localhost:4321');
  for (const bad of ['*', '', 'null', 'javascript:alert(1)', 'file:///etc/passwd', `${DOCS}/docs`, `${DOCS}?x=1`, `${DOCS}#x`, 'https://user:pw@zudo-case.zudolab.dev', 'data:text/html,x', 42, null])
    assert.equal(parseOrigin(bad), null, String(bad));
  const search = `?embed=1&parentOrigin=${encodeURIComponent(DOCS)}`;
  assert.equal(resolveParentOrigin({ framed: true, search, referrer: `${DOCS}/` }), DOCS);
  assert.equal(resolveParentOrigin({ framed: true, search, referrer: `${DOCS}/docs/tenbox-v2/preview/` }), DOCS);
  assert.equal(resolveParentOrigin({ framed: true, search, referrer: '' }), DOCS, 'no referrer available');
  assert.equal(resolveParentOrigin({ framed: false, search, referrer: `${DOCS}/` }), null, 'not framed');
  assert.equal(resolveParentOrigin({ framed: true, search: '?embed=1', referrer: `${DOCS}/` }), null, 'no parentOrigin');
  assert.equal(resolveParentOrigin({ framed: true, search: '?parentOrigin=*', referrer: '' }), null);
  assert.equal(resolveParentOrigin({ framed: true, search, referrer: 'https://evil.example/' }), null, 'referrer mismatch');
});

test('child validates parent control messages and its own outgoing values', () => {
  const parentWindow = { name: 'parent' };
  const ok = { origin: DOCS, source: parentWindow, data: { type: CHILD_TYPES.dispose } };
  assert.deepEqual(parseParentMessage(ok, { parentOrigin: DOCS, parentWindow }), { type: 'dispose' });
  assert.equal(parseParentMessage({ ...ok, origin: 'https://evil.example' }, { parentOrigin: DOCS, parentWindow }), null);
  assert.equal(parseParentMessage({ ...ok, source: otherWindow }, { parentOrigin: DOCS, parentWindow }), null);
  assert.equal(parseParentMessage({ ...ok, data: { type: 'zudo-case-viewer:ready' } }, { parentOrigin: DOCS, parentWindow }), null);
  assert.equal(parseParentMessage({ ...ok, data: 'zudo-case-viewer:dispose' }, { parentOrigin: DOCS, parentWindow }), null);
  assert.equal(parseParentMessage(ok, { parentOrigin: null, parentWindow }), null);
  assert.equal(normalizeHeight(812.3), 813);
  for (const bad of [NaN, Infinity, 0, -3, 100001, '5']) assert.equal(normalizeHeight(bad), null, String(bad));
  assert.equal(normalizeErrorReason('webgl'), 'webgl');
  assert.equal(normalizeErrorReason('something'), 'model-load');
});
