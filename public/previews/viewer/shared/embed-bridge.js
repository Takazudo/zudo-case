// Child side of the docs ↔ preview-origin viewer embed protocol.
//
// The docs site (e.g. https://zudo-case.zudolab.dev) embeds these viewers from
// the preview origin (https://zudo-case-preview.zudolab.dev). The host passes its
// own origin as `parentOrigin`; the child only talks when it is framed AND that
// value is a plain http(s) origin that also matches document.referrer's origin
// when a referrer is available. Every message uses that exact targetOrigin, never '*'.
//
// Pure helpers are exported for `node --test`; createEmbedBridge() touches the DOM.

export const MESSAGE_TYPES = Object.freeze({
  ready: 'zudo-case-viewer:ready',
  error: 'zudo-case-viewer:error',
  resize: 'zudo-case-viewer:resize',
  dispose: 'zudo-case-viewer:dispose',
});
export const ERROR_REASONS = Object.freeze(['timeout', 'model-load', 'webgl', 'context-lost']);
export const MAX_REPORTED_HEIGHT = 100000;

/** A bare http(s) origin string (scheme://host[:port]) or null. */
export function parseOrigin(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  // Exactly an origin: no path (beyond the implicit "/"), query or fragment.
  if (url.origin !== value && `${url.origin}/` !== value) return null;
  return url.origin;
}

/** The validated parent origin, or null when the bridge must stay silent. */
export function resolveParentOrigin({ framed, search = '', referrer = '' }) {
  if (!framed) return null;
  let params;
  try { params = new URLSearchParams(search); } catch { return null; }
  const origin = parseOrigin(params.get('parentOrigin'));
  if (!origin) return null;
  if (referrer) {
    let referrerOrigin;
    try { referrerOrigin = new URL(referrer).origin; } catch { return null; }
    if (referrerOrigin !== origin) return null;
  }
  return origin;
}

/** Content-driven height in whole CSS pixels, or null for unusable values. */
export function normalizeHeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_REPORTED_HEIGHT) return null;
  return Math.ceil(value);
}

export function normalizeErrorReason(reason) {
  return ERROR_REASONS.includes(reason) ? reason : 'model-load';
}

/** A control message from the validated parent window/origin, or null. */
export function parseParentMessage(event, { parentOrigin, parentWindow }) {
  if (!event || !parentOrigin || event.origin !== parentOrigin) return null;
  if (!parentWindow || event.source !== parentWindow) return null;
  const data = event.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.type === MESSAGE_TYPES.dispose) return { type: 'dispose' };
  return null;
}

/**
 * Wire the bridge. `measure()` returns the element whose height is reported.
 * Returns a no-op bridge (active: false) when not framed or no valid parent origin.
 */
export function createEmbedBridge({ viewer, measure, onDispose, win = window, doc = document }) {
  let framed = false;
  try { framed = win.parent !== win; } catch { framed = true; }
  const parentOrigin = resolveParentOrigin({ framed, search: win.location.search, referrer: doc.referrer });
  const noop = { active: false, parentOrigin: null, ready() {}, error() {}, resize() {}, dispose() {} };
  if (!parentOrigin) return noop;

  let disposed = false, readySent = false, lastHeight = 0, frame = 0;
  const post = payload => {
    if (disposed) return;
    try { win.parent.postMessage({ ...payload, viewer }, parentOrigin); } catch { /* parent went away */ }
  };
  const sendHeight = () => {
    frame = 0;
    const element = measure?.();
    if (!element) return;
    const height = normalizeHeight(element.getBoundingClientRect().height);
    if (height === null || height === lastHeight) return;
    lastHeight = height;
    post({ type: MESSAGE_TYPES.resize, height });
  };
  const schedule = () => { if (!disposed && !frame) frame = win.requestAnimationFrame(sendHeight); };
  const observer = new win.ResizeObserver(schedule);
  const target = measure?.();
  if (target) observer.observe(target);
  const onMessage = event => {
    const message = parseParentMessage(event, { parentOrigin, parentWindow: win.parent });
    if (message?.type === 'dispose') { onDispose?.(); bridge.dispose(); }
  };
  win.addEventListener('message', onMessage);

  const bridge = {
    active: true,
    parentOrigin,
    ready() { if (readySent || disposed) return; readySent = true; post({ type: MESSAGE_TYPES.ready }); schedule(); },
    error(reason) { post({ type: MESSAGE_TYPES.error, reason: normalizeErrorReason(reason) }); schedule(); },
    resize: schedule,
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      if (frame) win.cancelAnimationFrame(frame);
      win.removeEventListener('message', onMessage);
    },
  };
  schedule();
  return bridge;
}
