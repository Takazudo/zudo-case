import { h } from '@takazudo/zfb/zudo-react';
import { previewUrl, previewSourceLabel, PRODUCTION_PREVIEW_ORIGIN } from '../../scripts/lib/preview-origin.mjs';

const origin = typeof __ZUDO_CASE_PREVIEW_ORIGIN__ === 'undefined'
  ? PRODUCTION_PREVIEW_ORIGIN : __ZUDO_CASE_PREVIEW_ORIGIN__;

// A viewer directory URL is served by the production preview host itself
// (Workers assets); the dev server and local overrides need its index.html.
const entry = path => (origin === PRODUCTION_PREVIEW_ORIGIN || !path.endsWith('/') ? path : `${path}index.html`);

export function PreviewLink({ path, children }) {
  return h('a', { href: previewUrl(entry(path), origin) }, children);
}

export function PreviewFrame({ path, title, height = 720 }) {
  return h('div', null,
    h('iframe', { src: previewUrl(path, origin), title, width: '100%', height, loading: 'lazy', style: { border: '1px solid #6b7280', 'border-radius': '8px' } }),
    h('p', null, `表示元: ${previewSourceLabel(origin)}`));
}

export function PreviewSource() {
  return h('p', null, `表示元: ${previewSourceLabel(origin)}`);
}
