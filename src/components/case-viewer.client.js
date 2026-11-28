// Client behaviour for <CaseViewer> (bundled by zfb as a `*.client.js` entry and
// referenced with clientScript('case-viewer')). Click-to-start lifecycle:
// idle → loading → ready | error, one active viewer per page, 25 s timeout,
// strict origin + source checks on every message, cleanup on close/pagehide/swap.
import {
  MESSAGE_TYPES, LABELS, LOAD_TIMEOUT_MS,
  acceptViewerEvent, buildFrameSrc, frameOrigin, initialFrameHeight,
} from './case-viewer-core.js';

const ROOT_SELECTOR = '[data-case-viewer]';
const controllers = new Set();
let active = null;

function hasWebgl() {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch { return false; }
}

function timeoutFor(root) {
  const value = Number(root.dataset.timeoutMs);
  return Number.isFinite(value) && value >= 1000 && value <= 60000 ? value : LOAD_TIMEOUT_MS;
}

function createController(root) {
  const q = name => root.querySelector(`[data-cv-${name}]`);
  const poster = q('poster'), launch = q('launch'), launchLabel = q('launch-label'), error = q('error');
  const errorClose = q('error-close'), live = q('live'), status = q('status'), closeButton = q('close'), slot = q('slot');
  const title = root.dataset.title || '3D';
  let state = 'idle', frame = null, expectedOrigin = null, timer = 0, height = 0;

  const setState = next => { state = next; root.dataset.state = next; live.setAttribute('aria-busy', String(next === 'loading')); };

  function onMessage(event) {
    if (!frame) return;
    const message = acceptViewerEvent(event, frame, location.href);
    if (!message) return; // wrong origin, wrong window, unknown type or bad numbers
    if (message.type === 'resize') {
      if (message.height !== height) { height = message.height; frame.style.height = `${height}px`; }
    } else if (message.type === 'ready') {
      if (state !== 'loading') return;
      clearTimeout(timer); timer = 0;
      setState('ready');
      status.textContent = LABELS.ready(title);
    } else if (message.type === 'error') {
      if (state === 'loading' || state === 'ready') fail(message.reason);
    }
  }

  function teardownFrame() {
    clearTimeout(timer); timer = 0;
    window.removeEventListener('message', onMessage);
    if (frame) {
      try { if (expectedOrigin) frame.contentWindow?.postMessage({ type: MESSAGE_TYPES.dispose }, expectedOrigin); } catch { /* frame gone */ }
      frame.remove();
    }
    frame = null; expectedOrigin = null; height = 0;
    slot.replaceChildren();
    live.hidden = true;
    poster.hidden = false;
    if (active === controller) active = null;
  }

  function start() {
    if (state === 'loading' || state === 'ready') return;
    if (active && active !== controller) active.close({ restoreFocus: false });
    error.hidden = true; errorClose.hidden = true;
    if (!hasWebgl()) { fail('webgl'); return; }
    active = controller;
    setState('loading');
    status.textContent = LABELS.loading(title);
    frame = document.createElement('iframe');
    frame.className = 'cv-frame';
    frame.title = LABELS.frameTitle(title);
    frame.setAttribute('allow', 'fullscreen');
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.style.height = `${initialFrameHeight(root.dataset.height)}px`;
    frame.src = buildFrameSrc(root.dataset.src, location.origin, location.href);
    expectedOrigin = frameOrigin(frame.src, location.href);
    window.addEventListener('message', onMessage);
    frame.addEventListener('error', () => { if (state === 'loading') fail('model-load'); });
    slot.append(frame);
    poster.hidden = true;
    live.hidden = false;
    timer = setTimeout(() => { if (state === 'loading') fail('timeout'); }, timeoutFor(root));
    live.focus();
  }

  function fail(reason) {
    const hadFocus = root.contains(document.activeElement);
    teardownFrame();
    setState('error');
    error.textContent = LABELS.errors[reason] || LABELS.errors['model-load'];
    error.hidden = false; errorClose.hidden = false;
    launchLabel.textContent = LABELS.retry;
    root.dataset.error = reason;
    if (hadFocus) launch.focus();
  }

  function close({ restoreFocus = true } = {}) {
    teardownFrame();
    setState('idle');
    error.hidden = true; errorClose.hidden = true;
    launchLabel.textContent = LABELS.start;
    delete root.dataset.error;
    if (restoreFocus) launch.focus();
  }

  const onLaunch = () => start();
  const onClose = () => close();
  launch.addEventListener('click', onLaunch);
  closeButton.addEventListener('click', onClose);
  errorClose.addEventListener('click', onClose);
  launch.disabled = false;
  root.dataset.enhanced = 'true';

  const controller = {
    root, start, close, fail,
    get state() { return state; },
    destroy() {
      close({ restoreFocus: false });
      launch.removeEventListener('click', onLaunch);
      closeButton.removeEventListener('click', onClose);
      errorClose.removeEventListener('click', onClose);
      delete root.dataset.enhanced;
      controllers.delete(controller);
    },
  };
  return controller;
}

function scan() {
  for (const root of document.querySelectorAll(ROOT_SELECTOR)) {
    if (root.dataset.enhanced === 'true') continue;
    controllers.add(createController(root));
  }
}

function closeAll() { for (const controller of [...controllers]) controller.close({ restoreFocus: false }); }
function destroyDetached() { for (const controller of [...controllers]) if (!controller.root.isConnected) controller.destroy(); }

if (!window.__zudoCaseViewerHost) {
  window.__zudoCaseViewerHost = { scan, closeAll, get controllers() { return controllers.size; }, get active() { return active?.root.id || null; } };
  window.addEventListener('pagehide', closeAll);
  // dynamicPageTransition is off in zfb.config.ts; these keep a future swap safe.
  document.addEventListener('zfb:before-swap', closeAll);
  document.addEventListener('zfb:after-swap', () => { destroyDetached(); scan(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, { once: true });
  else scan();
}
