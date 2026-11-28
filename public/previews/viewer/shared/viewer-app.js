// Shared application shell for the current-assembly viewers: state, controls,
// selection, explode/lid poses, dimensions, one render-on-demand loop and the
// embed bridge. Scene conventions (up axis, lights, camera presets and the single
// model→scene conversion) live in each family's own scene.js adapter; this file
// never imports one. Display settings never modify the model data.
import * as THREE from './vendor/three.module.js';
import { fetchViewerModel, buildViewerModel, boxFromArray } from './model-data.js';
import { mountAppearanceControls, resolveBackdrop, resolvePanelAppearance, resolveRailAppearance } from './appearance.js';
import { formatMillimeters } from './dimension-guide.js';
import { createEmbedBridge } from './embed-bridge.js';
import { text } from './viewer-locale.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const ANIMATION_MS = 650;

function pressed(selector, key, value) {
  for (const button of $$(selector)) button.setAttribute('aria-pressed', String(button.dataset[key] === value));
}

function errorReason(error) {
  if (error?.reason) return error.reason;
  if (error?.code === 'WEBGL_CONTEXT_LOST') return 'context-lost';
  if (/webgl/i.test(String(error?.message || ''))) return 'webgl';
  return 'model-load';
}

const ERROR_TEXT = { 'model-load': 'modelLoadError', timeout: 'timeoutError', webgl: 'webglUnavailable', 'context-lost': 'webglContextLost' };

/**
 * adapter: { id, modelUrl, createScene(host, opts), kindFor(part), lidStates: [...], standCategory? }
 */
export function startCaseViewer(adapter) {
  const params = new URLSearchParams(location.search);
  const root = document.documentElement;
  const shell = $('.viewer-shell');
  const host = $('#stage');
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    background: resolveBackdrop(params.get('background')).id,
    panel: resolvePanelAppearance(params.get('panel')).id,
    rail: resolveRailAppearance(params.get('rail')).id,
    view: 'iso', explode: 0, lid: 'closed', dimensions: false, hidden: new Set(),
  };
  let view = null, model = null, selected = null, disposed = false, request = 0;
  let pose = { explode: 0, lidLift: 0 }, animation = null, raf = 0, frames = 0, references = null;
  let transition = { frames: 0, unpausedFrames: 0 };
  const pointerStart = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const bridge = createEmbedBridge({ viewer: adapter.id, measure: () => $('.viewer-page'), onDispose: () => teardown() });

  // ----- render on demand: one rAF at a time, only while something changes -----
  function requestRender() { if (!raf && !disposed && view) raf = requestAnimationFrame(frame); }
  function frame(time) {
    raf = 0;
    if (!view || disposed) return;
    let more = false;
    if (animation) {
      const progress = Math.min(1, (time - animation.start) / ANIMATION_MS);
      const ease = progress < .5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      if (progress >= 1) { pose = { ...animation.to }; animation = null; }
      else pose = { explode: THREE.MathUtils.lerp(animation.from.explode, animation.to.explode, ease), lidLift: THREE.MathUtils.lerp(animation.from.lidLift, animation.to.lidLift, ease) };
      applyPose();
      if (animation && view.dimensions.visible) { transition.frames++; if (!view.dimensions.snapshot().paused) transition.unpausedFrames++; }
      if (animation) more = true; else { view.fit(null, { preserveDirection: true, padding: padding() }); updateDimensions(); }
    }
    view.controls.update();
    view.render();
    frames++;
    if (more || view.controls.autoRotate) requestRender();
  }

  // ----- pose / visibility -----
  const lidLiftMm = () => model?.data.lid?.open_lift_mm || 0;
  function targetPose() {
    const lift = lidLiftMm();
    return { explode: state.explode, lidLift: state.lid === 'open' ? lift : state.explode * lift };
  }
  function applyPose() {
    model.applyPose(pose);
    view.placeFloor(visibleWorldBounds());
    updateDimensionPause();
  }
  function animateToPose() {
    const to = targetPose();
    if (prefersReducedMotion.matches) { animation = null; pose = to; applyPose(); view.fit(null, { preserveDirection: true, padding: padding() }); updateDimensions(); requestRender(); return; }
    animation = { from: { ...pose }, to, start: performance.now() };
    transition = { frames: 0, unpausedFrames: 0 };
    updateDimensionPause();
    requestRender();
  }
  const isShown = mesh => { for (let node = mesh; node; node = node.parent) if (!node.visible) return false; return true; };
  function visibleWorldBounds() {
    const box = new THREE.Box3();
    view.scene.updateMatrixWorld(true);
    for (const { mesh } of model.entries) if (isShown(mesh)) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    return box;
  }
  function applyVisibility() {
    for (const { mesh, part } of model.entries) mesh.visible = !state.hidden.has(part.cat);
    for (const input of $$('[data-category]')) input.checked = !state.hidden.has(input.dataset.category);
    if (adapter.standCategory) for (const input of $$('[data-stand-toggle]')) input.checked = !state.hidden.has(adapter.standCategory);
    if (selected && !isShown(selected)) clearSelection();
    view.placeFloor(visibleWorldBounds());
    updateStatus(); updateDimensions(); requestRender();
  }

  // ----- dimensions (from the model's own `dimensions` boxes, mm) -----
  function categoryGroupShown(group) {
    return model.entries.some(({ part }) => part.group === group && !state.hidden.has(part.cat));
  }
  function buildReferences() {
    const dims = model.data.dimensions || {};
    const labels = [text('width'), text('depth'), text('height')]; // model X, Y, Z
    const make = (key, title) => dims[key] ? { object: model.root, box: boxFromArray(dims[key]), title: text(title), labels } : null;
    references = { body: make('body', 'bodyDimensions'), lid: make('lid', 'lidDimensions'), closed: make('closed', 'closedDimensions'), stand: make('stand', 'standDimensions') };
  }
  function currentReference() {
    const body = categoryGroupShown('body'), lid = model.lidGroup && categoryGroupShown(model.data.lid.group), stand = categoryGroupShown('stand');
    if (body && lid && state.lid === 'closed' && references.closed) return references.closed;
    if (body) return references.body;
    if (lid) return references.lid;
    if (stand && references.stand) return references.stand;
    return references.body;
  }
  function updateDimensionPause() {
    if (!view || !model) return;
    const nothing = !model.entries.some(({ mesh }) => isShown(mesh));
    const moving = Boolean(animation) || pose.explode > 1e-6 || state.explode > 0;
    view.dimensions.setPaused(moving ? text('dimensionsPause') : nothing ? text('showGeometry') : '');
  }
  function updateDimensions() {
    if (!view || !model || !references) return;
    view.dimensions.setReference(currentReference());
    view.dimensions.setVisible(state.dimensions);
    updateDimensionPause();
    $('[data-action="dimensions"]')?.setAttribute('aria-pressed', String(state.dimensions));
    requestRender();
  }

  // ----- selection -----
  function clearSelection() {
    selected = null;
    model?.select(null);
    $('#selection-label').hidden = true;
    renderSelectionDetails(null);
    requestRender();
  }
  function select(mesh) {
    selected = mesh;
    model.select(mesh);
    const entry = model.entries.find(item => item.mesh === mesh);
    $('#selection-label').textContent = entry.part.name;
    $('#selection-label').hidden = false;
    renderSelectionDetails(entry.part);
    requestRender();
  }
  function renderSelectionDetails(part) {
    const box = $('#selection-details');
    if (!box) return;
    box.replaceChildren();
    if (!part) { const p = document.createElement('p'); p.className = 'selection-empty'; p.textContent = text('selectionEmpty'); box.append(p); $('#clear-selection').hidden = true; return; }
    const category = model.categories.find(item => item.id === part.cat);
    const dl = document.createElement('dl');
    for (const [key, value] of [['selectionName', part.name], ['selectionMaterial', part.material || '—'], ['selectionCategory', category?.label || part.cat], ['selectionId', part.id]]) {
      const dt = document.createElement('dt'); dt.textContent = text(key);
      const dd = document.createElement('dd'); dd.textContent = value; if (key === 'selectionId') dd.className = 'mono';
      dl.append(dt, dd);
    }
    box.append(dl);
    $('#clear-selection').hidden = false;
  }
  function pick(event) {
    const rect = view.renderer.domElement.getBoundingClientRect();
    ndc.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(ndc, view.camera);
    const hits = raycaster.intersectObjects(model.entries.map(entry => entry.mesh).filter(isShown), false);
    if (hits[0]) select(hits[0].object); else clearSelection();
  }

  // ----- status / UI -----
  function padding() { return state.dimensions ? 1.28 : 1.12; }
  function updateStatus() {
    const status = $('#stage-status');
    if (!model) return;
    if (!model.entries.some(({ mesh }) => isShown(mesh))) { status.textContent = text('noVisibleParts'); return; }
    if (state.explode > 0) status.textContent = `${text('exploded')} ${Math.round(state.explode * 100)}%`;
    else status.textContent = state.lid === 'open' ? text('lidStateOpen') : text('assembled');
    $('#explode').value = String(Math.round(state.explode * 100));
    $('#explode-output').textContent = `${Math.round(state.explode * 100)}%`;
    pressed('[data-lid]', 'lid', state.lid);
    pressed('[data-view]', 'view', state.view);
  }
  function mountCategories() {
    const container = $('#category-controls');
    container.replaceChildren();
    const order = [];
    for (const category of model.categories) if (!order.includes(category.group)) order.push(category.group);
    for (const group of order) {
      const block = document.createElement('div'); block.className = 'category-group';
      const heading = document.createElement('p'); heading.className = 'category-heading';
      heading.textContent = model.data.groups?.[group] || (group === 'hardware' ? text('hardwareGroup') : group);
      block.append(heading);
      for (const category of model.categories.filter(item => item.group === group)) {
        const label = document.createElement('label'); label.className = 'toggle-row';
        const name = document.createElement('span'); name.textContent = category.label;
        const count = document.createElement('span'); count.className = 'category-count'; count.textContent = `${category.count}`;
        const input = document.createElement('input'); input.type = 'checkbox'; input.checked = true; input.dataset.category = category.id;
        input.addEventListener('change', () => { if (input.checked) state.hidden.delete(category.id); else state.hidden.add(category.id); applyVisibility(); });
        name.append(' ', count);
        label.append(name, input);
        block.append(label);
      }
      container.append(block);
    }
  }
  function fillModelInfo() {
    const data = model.data;
    $('#spec-revision').textContent = data.revision;
    $('#spec-parts').textContent = String(data.parts.length);
    const closed = data.dimensions?.closed || data.bounds;
    const size = [closed[3] - closed[0], closed[4] - closed[1], closed[5] - closed[2]];
    $('#dimensions').textContent = `${text('width')} ${formatMillimeters(size[0])} × ${text('depth')} ${formatMillimeters(size[1])} × ${text('height')} ${formatMillimeters(size[2])} mm / ${text('closedDimensions')}`;
  }
  let controlsBound = false;
  function bindControls() {
    if (controlsBound) return;
    controlsBound = true;
    for (const button of $$('[data-view]')) button.addEventListener('click', () => { if (!view) return; state.view = button.dataset.view; view.fit(state.view, { padding: padding() }); updateStatus(); requestRender(); });
    for (const button of $$('[data-lid]')) button.addEventListener('click', () => {
      if (!model) return;
      const next = button.dataset.lid;
      state.lid = next;
      state.explode = next === 'exploded' ? 1 : adapter.lidStates.includes('exploded') ? 0 : state.explode;
      if (model.lidGroup) for (const category of model.categories.filter(item => item.group === model.data.lid.group)) state.hidden.delete(category.id);
      applyVisibility(); updateStatus(); animateToPose();
    });
    $('#explode').addEventListener('input', event => {
      if (!model) return;
      state.explode = Number(event.target.value) / 100;
      if (adapter.lidStates.includes('exploded')) state.lid = state.explode > 0 ? 'exploded' : 'closed';
      animation = null; pose = targetPose(); applyPose(); updateStatus(); updateDimensions(); requestRender();
    });
    for (const input of $$('[data-stand-toggle]')) input.addEventListener('change', () => {
      if (!model) return;
      if (input.checked) state.hidden.delete(adapter.standCategory); else state.hidden.add(adapter.standCategory);
      applyVisibility(); view.fit(null, { preserveDirection: true, padding: padding() }); requestRender();
    });
    $('#show-all')?.addEventListener('click', () => { if (!model) return; state.hidden.clear(); applyVisibility(); });
    $('#clear-selection')?.addEventListener('click', clearSelection);
    for (const button of $$('[data-action]')) button.addEventListener('click', async () => {
      if (!view) return;
      switch (button.dataset.action) {
        case 'dimensions': state.dimensions = !state.dimensions; updateDimensions(); view.fit(null, { preserveDirection: true, padding: padding() }); requestRender(); break;
        case 'zoom-in': view.zoom(.82); requestRender(); break;
        case 'zoom-out': view.zoom(1.22); requestRender(); break;
        case 'reset': reset(); break;
        case 'fullscreen':
          try { if (document.fullscreenElement) await document.exitFullscreen(); else await shell.requestFullscreen(); }
          catch { $('#stage-status').textContent = text('fullscreenError'); }
          break;
      }
    });
    document.addEventListener('fullscreenchange', () => { setTimeout(() => { view?.resize(); requestRender(); bridge.resize(); }, 60); });
  }
  function bindCanvas() {
    const canvas = view.renderer.domElement;
    canvas.tabIndex = 0;
    canvas.addEventListener('pointerdown', event => pointerStart.set(event.clientX, event.clientY));
    canvas.addEventListener('pointerup', event => { if (pointerStart.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) <= 5) pick(event); });
    canvas.addEventListener('keydown', event => {
      if (['+', '=', '-', '0', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
      if (event.key === '+' || event.key === '=') view.zoom(.86);
      else if (event.key === '-') view.zoom(1.16);
      else if (event.key === '0') reset();
      else if (event.key === 'Escape') clearSelection();
      else if (event.key.startsWith('Arrow')) view.orbitBy(event.key);
      requestRender();
    });
  }
  function reset() {
    clearSelection();
    state.view = 'iso';
    view.fit('iso', { padding: padding() });
    updateStatus(); requestRender();
  }

  // ----- lifecycle -----
  const appearance = mountAppearanceControls($('[data-appearance-controls]'), {
    background: state.background, panel: state.panel, rail: state.rail, rails: adapter.railColors !== false,
    onBackground(id) { state.background = id; view?.appearance.setBackdrop(id); requestRender(); },
    onPanel(id) { state.panel = id; model?.setColors({ panel: resolvePanelAppearance(id).color }); requestRender(); },
    onRail(id) { state.rail = id; model?.setColors({ rail: resolveRailAppearance(id).color }); requestRender(); },
  });
  bindControls();

  function setControlsEnabled(enabled) {
    for (const control of $$('.viewer-panel button:not(.appearance-swatch), .viewer-panel input, .viewer-actions button')) control.disabled = !enabled;
  }
  function showError(error) {
    if (disposed) return;
    const reason = errorReason(error);
    console.warn('[zudo-case viewer]', reason, error?.message || error);
    $('#loading').hidden = true;
    $('#error-message').textContent = text(ERROR_TEXT[reason] || 'modelLoadError');
    $('#error').hidden = false;
    $('#stage-status').textContent = text('viewerUnavailable');
    root.dataset.viewerState = 'error';
    root.dataset.viewerError = reason;
    setControlsEnabled(false);
    bridge.error(reason);
  }
  function releaseScene() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0; animation = null;
    model?.dispose(); model = null; selected = null;
    view?.dispose(); view = null;
  }
  async function load() {
    const current = ++request;
    releaseScene();
    root.dataset.viewerState = 'loading';
    delete root.dataset.viewerError;
    $('#loading').hidden = false; $('#error').hidden = true;
    $('#stage-status').textContent = text('loading');
    setControlsEnabled(false);
    try {
      const data = await fetchViewerModel(adapter.modelUrl);
      if (current !== request || disposed) return;
      try {
        view = adapter.createScene(host, { background: state.background, onFrameNeeded: requestRender, onError: error => { releaseScene(); showError(error); } });
      } catch (error) { const failure = new Error(`WebGL renderer unavailable: ${error?.message || error}`); failure.reason = 'webgl'; throw failure; }
      model = buildViewerModel(data, { kindFor: adapter.kindFor });
      model.setColors({ panel: resolvePanelAppearance(state.panel).color, rail: resolveRailAppearance(state.rail).color });
      view.setModel(model.root);
      buildReferences();
      mountCategories();
      fillModelInfo();
      bindCanvas();
      view.controls.addEventListener('change', requestRender);
      state.explode = 0; state.lid = 'closed'; pose = targetPose();
      applyPose();
      applyVisibility();
      view.resize();
      view.fit('iso', { padding: padding() });
      view.render();
      frames++;
      setControlsEnabled(true);
      $('#loading').hidden = true;
      updateStatus(); updateDimensions();
      // Ready only after the model is in the scene and a real frame has been drawn.
      requestAnimationFrame(() => {
        if (current !== request || disposed || !view) return;
        root.dataset.viewerState = 'ready';
        bridge.ready();
      });
    } catch (error) {
      if (current !== request || disposed) return;
      releaseScene();
      showError(error);
    }
  }
  function teardown() {
    if (disposed) return;
    request++;
    releaseScene();
    disposed = true;
    root.dataset.viewerState = 'disposed';
    bridge.dispose();
  }
  $('#retry').addEventListener('click', () => { if (!disposed) load(); });
  window.addEventListener('pagehide', teardown);

  window.caseViewer = {
    get ready() { return root.dataset.viewerState === 'ready'; },
    frames: () => frames,
    snapshot() {
      if (!model || !view) return { state: root.dataset.viewerState, error: root.dataset.viewerError || null };
      view.scene.updateMatrixWorld(true);
      const world = visibleWorldBounds();
      const allWorld = new THREE.Box3();
      for (const { mesh } of model.entries) allWorld.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      return {
        state: root.dataset.viewerState, id: adapter.id, displayName: model.data.display_name,
        partCount: model.entries.length, meshCount: model.entries.filter(entry => entry.mesh.isMesh).length,
        modelBounds: [...model.geometryBounds().min.toArray(), ...model.geometryBounds().max.toArray()],
        sceneBounds: [...allWorld.min.toArray(), ...allWorld.max.toArray()],
        visibleSceneBounds: world.isEmpty() ? null : [...world.min.toArray(), ...world.max.toArray()],
        up: view.upAxis, floor: view.floorLevel(),
        background: view.appearance.snapshot().background, stageBackdrop: $('.viewer-stage').dataset.backdrop,
        panel: state.panel, rail: state.rail,
        panelColor: `#${model.materials.printed.color.getHexString()}`, railColor: `#${model.materials.rail.color.getHexString()}`,
        visibleParts: model.entries.filter(entry => isShown(entry.mesh)).length,
        hidden: [...state.hidden], lid: state.lid, explode: state.explode, pose: { ...pose }, animating: Boolean(animation),
        selected: selected ? selected.userData.partId : null,
        dimensions: view.dimensions.snapshot(),
        camera: view.camera.position.toArray(), target: view.controls.target.toArray(),
        offsets: model.entries.map(entry => { const p = new THREE.Vector3().setFromMatrixPosition(entry.mesh.matrixWorld); return [entry.part.id, entry.part.group, p.x, p.y, p.z]; }),
        checksum: model.geometryChecksum(), frames, bridgeActive: bridge.active, transition: { ...transition },
      };
    },
    /** Screen position of a part's bounding-box centre (for pointer tests). */
    screenPoint(partId) {
      const entry = model?.entries.find(item => item.part.id === partId);
      if (!entry) return null;
      const center = entry.mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(entry.mesh.matrixWorld).project(view.camera);
      const rect = view.renderer.domElement.getBoundingClientRect();
      return { x: rect.left + (center.x + 1) / 2 * rect.width, y: rect.top + (1 - center.y) / 2 * rect.height };
    },
    loseContext() { view?.renderer.forceContextLoss(); },
  };
  root.dataset.viewerState = 'loading';
  load();
  return { appearance };
}
