// Pure host-side logic for <CaseViewer> embeds (docs origin → preview-origin iframe).
// No DOM access here so `node --test` can cover it; case-viewer.client.js wires it up.

export const MESSAGE_TYPES = Object.freeze({
  ready: 'zudo-case-viewer:ready',
  error: 'zudo-case-viewer:error',
  resize: 'zudo-case-viewer:resize',
  dispose: 'zudo-case-viewer:dispose',
});
export const ERROR_REASONS = Object.freeze(['timeout', 'model-load', 'webgl', 'context-lost']);
export const MIN_FRAME_HEIGHT = 200;
export const MAX_FRAME_HEIGHT = 2600;
export const DEFAULT_FRAME_HEIGHT = 900;
/** Reported heights outside (0, MAX_REPORTED_HEIGHT] are treated as hostile/broken and ignored. */
export const MAX_REPORTED_HEIGHT = 100000;
export const LOAD_TIMEOUT_MS = 25000;

/** Clamp a frame height into [MIN, MAX]; null for anything that is not a sane finite number. */
export function clampFrameHeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_REPORTED_HEIGHT) return null;
  return Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.ceil(value)));
}

/** Validate a message payload from the child. Returns a normalized message or null. */
export function parseViewerMessage(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  switch (data.type) {
    case MESSAGE_TYPES.ready: return { type: 'ready' };
    case MESSAGE_TYPES.error: return ERROR_REASONS.includes(data.reason) ? { type: 'error', reason: data.reason } : null;
    case MESSAGE_TYPES.resize: {
      const height = clampFrameHeight(data.height);
      return height === null ? null : { type: 'resize', height };
    }
    default: return null;
  }
}

/** Origin of the iframe's actual resolved URL (works for same-origin relative dev URLs). */
export function frameOrigin(src, baseHref) {
  try {
    const url = new URL(src, baseHref);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch { return null; }
}

/**
 * Accept a MessageEvent only from the live iframe's window AND its resolved origin.
 * `frame` is { src, contentWindow }; `baseHref` is the parent's location.href.
 */
export function acceptViewerEvent(event, frame, baseHref) {
  if (!event || !frame || !frame.contentWindow) return null;
  const expected = frameOrigin(frame.src, baseHref);
  if (!expected || event.origin !== expected) return null;
  if (event.source !== frame.contentWindow) return null;
  return parseViewerMessage(event.data);
}

/** Build the iframe URL: the preview viewer URL plus embed=1 and the parent's origin. */
export function buildFrameSrc(viewerUrl, parentOrigin, baseHref) {
  const url = new URL(viewerUrl, baseHref);
  url.searchParams.set('embed', '1');
  url.searchParams.set('parentOrigin', parentOrigin);
  return url.href;
}

/** Initial (pre-resize) frame height from the component prop. */
export function initialFrameHeight(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return clampFrameHeight(number) ?? DEFAULT_FRAME_HEIGHT;
}

/** `/previews/viewer/<slug>/` → `/previews/viewer/posters/<slug>.png` (null when not a viewer path). */
export function defaultPosterPath(path) {
  const match = /^\/previews\/viewer\/([a-z0-9-]+)\/(?:index\.html)?$/.exec(path || '');
  return match ? `/previews/viewer/posters/${match[1]}.png` : null;
}

/** Status/notice copy (Japanese). */
export const LABELS = Object.freeze({
  start: '3Dビューアーを開始',
  retry: 'もう一度読み込む',
  close: 'ビューアーを閉じる',
  openTab: '別タブで開く',
  hint: 'クリックで読み込みます（約8MBのモデルデータ）。ドラッグで回転・スクロールで拡大。',
  loading: title => `${title} / 読み込み中…`,
  ready: title => `${title} / 3Dビューアー`,
  region: title => `${title}の3Dビューアー`,
  frameTitle: title => `${title}の3Dビューアー（操作できる立体モデル）`,
  posterAlt: title => `${title}の組み立てモデル（静止画）`,
  errors: {
    timeout: '3Dビューアーの読み込みが時間内に終わりませんでした。もう一度読み込むか、別タブで開いてください。',
    'model-load': '現行モデルのデータを読み込めませんでした。もう一度読み込むか、別タブで開いてください。',
    webgl: 'この環境では3Dを表示できません。WebGLが有効なブラウザーでお試しください。',
    'context-lost': '3D表示が中断されました。もう一度読み込んでください。',
  },
});
