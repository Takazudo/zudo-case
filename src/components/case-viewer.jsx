import { h } from '@takazudo/zfb/zudo-react';
import { clientScript } from '@takazudo/zfb';
import { previewUrl, PRODUCTION_PREVIEW_ORIGIN } from '../../scripts/lib/preview-origin.mjs';
import { LABELS, defaultPosterPath, initialFrameHeight } from './case-viewer-core.js';

// Same origin resolution as preview-links.jsx: '' in dev (same-origin public/),
// ZUDO_CASE_PREVIEW_ORIGIN override, else https://zudo-case-preview.zudolab.dev.
const origin = typeof __ZUDO_CASE_PREVIEW_ORIGIN__ === 'undefined'
  ? PRODUCTION_PREVIEW_ORIGIN : __ZUDO_CASE_PREVIEW_ORIGIN__;

const STYLE = `
.cv{margin-block:1.5rem;min-width:0}
.cv-poster{display:grid;grid-template-columns:minmax(0,1fr);border:1px solid #6b7280;border-radius:8px;overflow:hidden}
.cv-art{display:flex;align-items:center;justify-content:center;min-height:200px;background:linear-gradient(180deg,#d3d9e0,#8e99a7)}
.cv-art img{display:block;width:100%;height:auto;max-height:420px;object-fit:contain}
.cv-start{display:flex;flex-direction:column;justify-content:center;gap:.6rem;padding:1rem 1.1rem}
.cv-title{margin:0;font-weight:700;font-size:1.05rem}
.cv-desc,.cv-hint{margin:0;font-size:.85rem;line-height:1.7}
.cv-hint{opacity:.75}
.cv-error{margin:0;font-size:.85rem;line-height:1.7;padding:.5rem .7rem;border-left:3px solid #d8b76d;background:rgba(216,183,109,.12)}
.cv-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem}
.cv-launch{display:inline-flex;align-items:center;gap:.45rem;padding:.5rem .9rem;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:.9rem;cursor:pointer}
.cv-launch:hover,.cv-launch:focus-visible{background:#d8b76d;color:#141619;border-color:#d8b76d}
.cv-launch:disabled{opacity:.55;cursor:default}
.cv-launch svg{width:1.3em;height:1.3em;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:round}
.cv-text-button{padding:.2rem .1rem;border:0;background:none;color:inherit;font:inherit;font-size:.85rem;text-decoration:underline;cursor:pointer}
.cv-open{font-size:.85rem}
.cv-live{border:1px solid #6b7280;border-radius:8px;overflow:hidden}
.cv-live:focus{outline:2px solid #d8b76d;outline-offset:2px}
.cv-live:focus:not(:focus-visible){outline:none}
.cv-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.3rem 1rem;padding:.45rem .8rem;font-size:.85rem}
.cv-head-actions{display:flex;gap:1rem;align-items:center}
.cv-frame{display:block;width:100%;border:0;background:#141619}
.cv:not([data-enhanced]) .cv-launch{display:none}
@media (min-width:760px){.cv-poster{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}}
`;

/**
 * Click-to-start embed of a standalone viewer on the preview origin.
 * @param {{ path: string, title: string, poster?: string, height?: number, description?: string }} props
 *   path   — '/previews/viewer/<slug>/' (validated by previewUrl())
 *   poster — '/previews/...png'; defaults to '/previews/viewer/posters/<slug>.png'
 *   height — initial iframe height before the viewer reports its own (clamped 200–2600)
 */
export function CaseViewer({ path, title, poster, height, description }) {
  // The production preview host (Workers assets, auto-trailing-slash) serves a
  // viewer directory URL itself; the zfb dev server and local overrides only
  // serve files, so they get the directory's index.html explicitly.
  const entry = origin === PRODUCTION_PREVIEW_ORIGIN || !path.endsWith('/') ? path : `${path}index.html`;
  const src = previewUrl(entry, origin);
  const posterPath = poster || defaultPosterPath(path);
  const posterSrc = posterPath ? previewUrl(posterPath, origin) : null;
  const slug = (/\/previews\/viewer\/([a-z0-9-]+)\//.exec(path) || [])[1] || 'viewer';
  const regionId = `case-viewer-${slug}`;
  return h('section', {
    class: 'cv', id: regionId, 'data-case-viewer': '', 'data-src': src, 'data-title': title,
    'data-height': String(initialFrameHeight(height)), 'data-state': 'idle',
  },
  h('style', { rawHtml: STYLE }),
  h('div', { class: 'cv-poster', 'data-cv-poster': '' },
    h('div', { class: 'cv-art' },
      posterSrc ? h('img', { src: posterSrc, alt: LABELS.posterAlt(title), loading: 'lazy', decoding: 'async', width: 1200, height: 750 }) : null),
    h('div', { class: 'cv-start' },
      h('p', { class: 'cv-title' }, title),
      description ? h('p', { class: 'cv-desc' }, description) : null,
      h('p', { class: 'cv-error', role: 'alert', 'data-cv-error': '', hidden: true }),
      h('div', { class: 'cv-actions' },
        h('button', { type: 'button', class: 'cv-launch', 'data-cv-launch': '', disabled: true, 'aria-describedby': `${regionId}-hint` },
          h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, h('path', { d: 'm12 2 9 5v10l-9 5-9-5V7Zm0 0v10m9-5-9 5-9-5m9 5v10' })),
          h('span', { 'data-cv-launch-label': '' }, LABELS.start)),
        h('button', { type: 'button', class: 'cv-text-button', 'data-cv-error-close': '', hidden: true }, LABELS.close),
        h('a', { class: 'cv-open', href: src, target: '_blank', rel: 'noopener' }, LABELS.openTab)),
      h('p', { class: 'cv-hint', id: `${regionId}-hint` }, LABELS.hint))),
  h('div', { class: 'cv-live', 'data-cv-live': '', role: 'region', 'aria-label': LABELS.region(title), tabindex: '-1', 'aria-busy': 'false', hidden: true },
    h('div', { class: 'cv-head' },
      h('span', { role: 'status', 'data-cv-status': '' }),
      h('span', { class: 'cv-head-actions' },
        h('a', { class: 'cv-open', href: src, target: '_blank', rel: 'noopener' }, LABELS.openTab),
        h('button', { type: 'button', class: 'cv-text-button', 'data-cv-close': '' }, LABELS.close))),
    h('div', { 'data-cv-slot': '' })),
  h('script', { type: 'module', src: clientScript('case-viewer') }));
}
