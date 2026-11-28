import * as THREE from './vendor/three.module.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { text } from './viewer-locale.js';

// Adapted from zzmod static/zudo-viewers/case/appearance.js (see PROVENANCE.md).
// The backdrop palette is unchanged from the donor. Panel colours keep only the
// opaque 3D-print swatches (the current cases have no acrylic variant) and a
// rail-colour pair is added. These are display choices only: they never change
// geometry, quantities or the downloadable CAD.
export const BACKDROPS = Object.freeze([
  { id: 'cool-slate', label: 'クールスレート', top: '#d3d9e0', bottom: '#8e99a7', tone: 'light', shadow: .3 },
  { id: 'dark-studio', label: 'ダークスタジオ', top: '#48484d', bottom: '#232124', tone: 'dark', shadow: .5 },
  { id: 'warm-neutral', label: 'ウォームグレー', color: '#c4c1bb', tone: 'light', shadow: .32 },
  { id: 'paper-white', label: 'ペーパーホワイト', color: '#e7e4de', tone: 'light', shadow: .24 },
  { id: 'warm-horizon', label: 'ウォームホライズン', top: '#e2d3bc', bottom: '#a9977c', tone: 'light', shadow: .3 },
  { id: 'dot-grid', label: 'ドットグリッド', color: '#c9c6bf', dots: '#a9a69e', tone: 'light', shadow: .32 },
  { id: 'brand-orange', label: 'ブランドオレンジ', top: '#ddab72', bottom: '#b96e24', tone: 'light', shadow: .28 },
]);
export const DEFAULT_BACKDROP = BACKDROPS[0].id;

export const PANEL_APPEARANCES = Object.freeze([
  { id: 'black', label: '黒', color: '#212121' },
  { id: 'white', label: '白', color: '#dfe0dd' },
  { id: 'red', label: '赤', color: '#b71c1c' },
  { id: 'orange', label: 'オレンジ', color: '#e65100' },
  { id: 'yellow', label: '黄', color: '#d4a017' },
  { id: 'blue', label: '青', color: '#172854' },
  { id: 'green', label: '緑', color: '#2d5d2d' },
]);
export const DEFAULT_PANEL = PANEL_APPEARANCES[0].id;

export const RAIL_APPEARANCES = Object.freeze([
  { id: 'black', label: '黒', color: '#2a2d31' },
  { id: 'white', label: '白', color: '#ece9e0' },
]);
export const DEFAULT_RAIL = RAIL_APPEARANCES[0].id;

const find = (list, id) => list.find(item => item.id === id) || list[0];
export const resolveBackdrop = id => find(BACKDROPS, id);
export const resolvePanelAppearance = id => find(PANEL_APPEARANCES, id);
export const resolveRailAppearance = id => find(RAIL_APPEARANCES, id);

export function backdropCSS(backdrop) {
  if (backdrop.dots) return `radial-gradient(circle, ${backdrop.dots} 1px, transparent 1.4px) 0 0 / 10px 10px ${backdrop.color}`;
  return backdrop.top ? `linear-gradient(180deg, ${backdrop.top}, ${backdrop.bottom})` : backdrop.color;
}

function applyBackdropSurface(stage, id) {
  if (!stage) return;
  const backdrop = resolveBackdrop(id);
  stage.dataset.backdrop = backdrop.id;
  stage.dataset.backdropTone = backdrop.tone;
  stage.style.background = backdropCSS(backdrop);
}

function paintBackdrop(backdrop, aspect) {
  const canvas = document.createElement('canvas');
  const ratio = Math.max(.25, Math.min(4, aspect));
  canvas.width = backdrop.dots ? Math.round(1024 * Math.min(1, ratio)) : 2;
  canvas.height = backdrop.dots ? Math.round(1024 / Math.max(1, ratio)) : 512;
  let context;
  try { context = canvas.getContext('2d'); } catch { return null; }
  if (!context) return null;
  if (backdrop.top) {
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, backdrop.top);
    gradient.addColorStop(1, backdrop.bottom);
    context.fillStyle = gradient;
  } else context.fillStyle = backdrop.color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (backdrop.dots) {
    context.fillStyle = backdrop.dots;
    const scale = canvas.width / 1024, spacing = 40 * scale;
    for (let x = spacing / 2; x < canvas.width; x += spacing) for (let y = spacing / 2; y < canvas.height; y += spacing) {
      context.beginPath(); context.arc(x, y, 1.8 * scale, 0, Math.PI * 2); context.fill();
    }
  }
  return canvas;
}

/** Shared scene backdrop + RoomEnvironment/PMREM studio environment. No camera API.
 * `onChange` lets a render-on-demand viewer schedule one frame after a change. */
export function createStageAppearance({ scene, renderer, host, shadow, backdrop = DEFAULT_BACKDROP, onChange }) {
  const stage = host.closest('.viewer-stage');
  const room = new RoomEnvironment();
  let generator, environmentTarget;
  try {
    generator = new THREE.PMREMGenerator(renderer);
    environmentTarget = generator.fromScene(room, .04);
  } finally {
    room.dispose();
    generator?.dispose();
  }
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = .55;
  let current, texture = null, previousAspect = 0, disposed = false;

  function paint() {
    if (disposed) return;
    const bounds = host.getBoundingClientRect();
    const aspect = bounds.width / (bounds.height || 1) || 1;
    previousAspect = aspect;
    const oldTexture = texture;
    texture = null;
    if (current.top || current.dots) {
      const canvas = paintBackdrop(current, aspect);
      if (canvas) {
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        scene.background = texture;
      } else scene.background = new THREE.Color(current.color || current.top);
    } else scene.background = new THREE.Color(current.color);
    oldTexture?.dispose();
    onChange?.();
  }

  function setBackdrop(id) {
    if (disposed) return;
    const next = resolveBackdrop(id);
    if (next === current) return;
    current = next;
    applyBackdropSurface(stage, current.id);
    if (shadow?.material) shadow.material.opacity = current.shadow;
    paint();
  }
  function dispose() {
    if (disposed) return;
    disposed = true; texture?.dispose(); environmentTarget.dispose();
    scene.background = null; scene.environment = null;
  }
  try { setBackdrop(backdrop); } catch (error) { dispose(); throw error; }
  return {
    setBackdrop,
    resize() {
      if (disposed || !current?.dots) return;
      const bounds = host.getBoundingClientRect();
      if (Math.abs(bounds.width / (bounds.height || 1) - previousAspect) > .01) paint();
    },
    snapshot() { return { background: current.id, environment: 'room-studio', environmentIntensity: scene.environmentIntensity }; },
    dispose,
  };
}

/** Compact accessible swatches (native buttons with aria-pressed), shared by both viewers. */
export function mountAppearanceControls(host, { background = DEFAULT_BACKDROP, panel = DEFAULT_PANEL, rail = DEFAULT_RAIL, rails = true, onBackground, onPanel, onRail } = {}) {
  if (!host) return null;
  const stage = host.closest('.viewer-shell')?.querySelector('.viewer-stage');
  applyBackdropSurface(stage, background);
  const heading = document.createElement('h3');
  heading.textContent = text('appearance');
  const badge = document.createElement('span');
  badge.className = 'section-en';
  badge.textContent = 'APPEARANCE';
  heading.append(badge);
  host.append(heading);

  function group(label, items, selected, kind, onChange) {
    const field = document.createElement('div'); field.className = 'appearance-field';
    const caption = document.createElement('div'); caption.className = 'appearance-caption';
    const title = document.createElement('span'); title.textContent = label;
    const value = document.createElement('span'); value.className = 'appearance-value'; value.setAttribute('aria-live', 'polite');
    caption.append(title, value);
    const buttons = document.createElement('div'); buttons.className = 'appearance-swatches'; buttons.setAttribute('role', 'group'); buttons.setAttribute('aria-label', label);
    function select(id) {
      for (const button of buttons.children) button.setAttribute('aria-pressed', String(button.dataset[kind] === id));
      const item = items.find(entry => entry.id === id);
      value.textContent = item ? item.label : '';
    }
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'appearance-swatch';
      button.dataset[kind] = item.id; button.setAttribute('aria-label', `${label}：${item.label}`); button.title = item.label;
      const chip = document.createElement('span'); chip.className = 'appearance-chip'; chip.setAttribute('aria-hidden', 'true');
      chip.style.background = kind === 'background' ? backdropCSS(item) : item.color;
      button.append(chip);
      button.addEventListener('click', () => { select(item.id); onChange?.(item.id); });
      buttons.append(button);
    }
    field.append(caption, buttons); host.append(field); select(selected);
    return { select };
  }

  const backdropGroup = group(text('backdrop'), BACKDROPS, resolveBackdrop(background).id, 'background', id => {
    applyBackdropSurface(stage, id); onBackground?.(id);
  });
  const panelGroup = group(text('panelColors'), PANEL_APPEARANCES, resolvePanelAppearance(panel).id, 'panel', id => onPanel?.(id));
  const railGroup = rails ? group(text('railColors'), RAIL_APPEARANCES, resolveRailAppearance(rail).id, 'rail', id => onRail?.(id)) : null;
  const note = document.createElement('p'); note.className = 'appearance-note';
  note.textContent = text('colorReference');
  host.append(note);
  return { setBackground: backdropGroup.select, setPanel: panelGroup.select, setRail: id => railGroup?.select(id) };
}
