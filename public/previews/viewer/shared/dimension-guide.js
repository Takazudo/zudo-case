// Adapted from zzmod static/zudo-viewers/case/dimension-guide.js (see PROVENANCE.md):
// Japanese copy from viewer-locale.js and an onLayout hook for render-on-demand.
// The overlay adds no model vertices; reference boxes come from the current model.
import * as THREE from './vendor/three.module.js';
import { text as viewerText } from './viewer-locale.js';

const AXES = ['x', 'y', 'z'];
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Measure meshes in an explicit model coordinate system. Visibility is ignored:
 * dimensions describe an assembled reference, never the current explode pose.
 * Call once before moving parts. Hardware is deliberately excluded. */
export function measureModelBounds(object, include = () => true) {
  object.updateWorldMatrix(true, true);
  const inverse = object.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  object.traverse((mesh) => {
    if (!mesh.isMesh || !include(mesh)) return;
    for (let ancestor = mesh; ancestor; ancestor = ancestor.parent) {
      if (ancestor.userData.excludeFromDimensions || ancestor.userData.category === 'hardware') return;
      if (ancestor === object) break;
    }
    if (mesh.isInstancedMesh) mesh.computeBoundingBox();
    else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const localBounds = mesh.isInstancedMesh ? mesh.boundingBox : mesh.geometry.boundingBox;
    if (!localBounds || localBounds.isEmpty()) return;
    const relative = inverse.clone().multiply(mesh.matrixWorld);
    bounds.union(localBounds.clone().applyMatrix4(relative));
  });
  return bounds;
}

export function formatMillimeters(value) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function projectPoint(point, matrix, camera, width, height) {
  const world = point.clone().applyMatrix4(matrix);
  const projected = world.clone().project(camera);
  return { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2,
    depth: projected.z, cameraDistance: world.distanceToSquared(camera.position) };
}

/** Pure camera projection, shared by the SVG renderer and numerical checks.
 * The endpoints remain model-space extents; only leaders/labels use pixel gaps. */
export function projectDimensions(box, matrix, camera, width, height) {
  if (box.isEmpty() || width < 1 || height < 1) return [];
  const center = projectPoint(box.getCenter(new THREE.Vector3()), matrix, camera, width, height);
  const size = box.getSize(new THREE.Vector3());
  return AXES.map((axis, axisIndex) => {
    const others = AXES.filter((key) => key !== axis);
    let best;
    for (const sideA of ['min', 'max']) for (const sideB of ['min', 'max']) {
      const start = box.min.clone(), end = box.min.clone();
      for (const point of [start, end]) {
        point[others[0]] = box[sideA][others[0]];
        point[others[1]] = box[sideB][others[1]];
      }
      end[axis] = box.max[axis];
      const a = projectPoint(start, matrix, camera, width, height);
      const b = projectPoint(end, matrix, camera, width, height);
      if (![a.x, a.y, b.x, b.y, a.depth, b.depth].every(Number.isFinite) ||
          a.depth < -1 || b.depth < -1 || a.depth > 1 || b.depth > 1) continue;
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      // An axis viewed end-on has no legible line. Its value remains in the readout.
      if (length < 24) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nx = -dy / length, ny = dx / length;
      const sign = (mid.x - center.x) * nx + (mid.y - center.y) * ny < 0 ? -1 : 1;
      const normal = { x: nx * sign, y: ny * sign };
      const silhouette = Math.abs((mid.x - center.x) * normal.x + (mid.y - center.y) * normal.y);
      // Select the projected silhouette edge; prefer the near edge when tied.
      const score = silhouette - (a.cameraDistance + b.cameraDistance) * 1e-8;
      if (!best || score > best.score) best = { axis, axisIndex, value: size[axis],
        start, end, a, b, normal, mid, score, length };
    }
    if (!best) return null;
    const gap = width < 500 ? 21 : 28;
    best.lineA = { x: best.a.x + best.normal.x * gap, y: best.a.y + best.normal.y * gap };
    best.lineB = { x: best.b.x + best.normal.x * gap, y: best.b.y + best.normal.y * gap };
    best.label = { x: best.mid.x + best.normal.x * (gap + 16), y: best.mid.y + best.normal.y * (gap + 16) };
    return best;
  }).filter(Boolean);
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/** Overlay-only controller. It adds no model vertices and cannot affect bounds. */
export function createDimensionGuide(host, { camera, onLayout }) {
  const text = viewerText;
  const stage = host.closest('.viewer-stage') || host;
  const layer = document.createElement('div');
  layer.className = 'dimension-guide';
  layer.hidden = true;
  const svg = svgElement('svg', { class: 'dimension-guide-svg', 'aria-hidden': 'true' });
  const readout = document.createElement('div');
  readout.className = 'dimension-readout';
  readout.setAttribute('role', 'group');
  readout.setAttribute('aria-label', text('referenceDimensions'));
  const title = document.createElement('div');
  title.className = 'dimension-reference-title';
  const values = document.createElement('div');
  values.className = 'dimension-reference-values';
  const message = document.createElement('div');
  message.className = 'dimension-reference-note';
  readout.append(title, values, message);
  layer.append(svg, readout);
  host.append(layer);
  const rows = AXES.map(() => {
    const group = svgElement('g');
    const leaders = svgElement('path', { class: 'dimension-leaders' });
    const line = svgElement('path', { class: 'dimension-line-svg' });
    const label = svgElement('g');
    const rect = svgElement('rect', { class: 'dimension-label-bg', rx: 3, height: 24, y: -12 });
    const text = svgElement('text', { class: 'dimension-label-text', 'text-anchor': 'middle', y: 4 });
    label.append(rect, text);
    group.append(leaders, line, label);
    svg.append(group);
    return { group, leaders, line, label, rect, text };
  });
  let reference = null, enabled = false, paused = '', width = 0, height = 0;
  const observer = new ResizeObserver((records) => {
    const rect = records[0].contentRect;
    width = rect.width; height = rect.height;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    update();
    onLayout?.();
  });
  observer.observe(host);

  function refreshReadout() {
    layer.hidden = !enabled || !reference;
    stage.classList.toggle('has-dimensions', enabled && Boolean(reference));
    if (!reference) return;
    title.textContent = reference.title + ' / mm';
    const size = reference.box.getSize(new THREE.Vector3());
    values.textContent = AXES.map((key, i) => `${reference.labels[i]} ${formatMillimeters(size[key])}`).join('　');
    message.textContent = paused || text('referenceDimensionsNote');
    svg.toggleAttribute('hidden', Boolean(paused));
  }

  function update() {
    if (!enabled || !reference || paused || !width || !height) return;
    reference.object.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    const projected = projectDimensions(reference.box, reference.object.matrixWorld, camera, width, height);
    for (const row of rows) row.group.setAttribute('display', 'none');
    const occupied = [];
    for (const dimension of projected) {
      const row = rows[dimension.axisIndex];
      const { a, b, lineA: p, lineB: q, normal } = dimension;
      // Keep the line at its real projected endpoints, never clamp it to the edge.
      if (Math.max(p.x, q.x) < 0 || Math.min(p.x, q.x) > width ||
          Math.max(p.y, q.y) < 0 || Math.min(p.y, q.y) > height) continue;
      row.group.removeAttribute('display');
      row.leaders.setAttribute('d', `M${a.x},${a.y}L${p.x + normal.x * 5},${p.y + normal.y * 5}M${b.x},${b.y}L${q.x + normal.x * 5},${q.y + normal.y * 5}`);
      const tick = 4;
      row.line.setAttribute('d', `M${p.x},${p.y}L${q.x},${q.y}M${p.x - normal.x * tick},${p.y - normal.y * tick}L${p.x + normal.x * tick},${p.y + normal.y * tick}M${q.x - normal.x * tick},${q.y - normal.y * tick}L${q.x + normal.x * tick},${q.y + normal.y * tick}`);
      const labelText = `${reference.labels[dimension.axisIndex]} ${formatMillimeters(dimension.value)}`;
      const labelWidth = Math.max(72, [...labelText].reduce((total, c) => total + (/[^\x00-\x7F]/.test(c) ? 10 : 6.1), 18));
      let x = THREE.MathUtils.clamp(dimension.label.x, labelWidth / 2 + 8, width - labelWidth / 2 - 8);
      let y = THREE.MathUtils.clamp(dimension.label.y, 20, height - 100);
      // Avoid the right utility rail and previously placed labels. The leaders
      // still identify their original measured endpoints when a label shifts.
      if (x + labelWidth / 2 > width - 66 && y > height / 2 - 132 && y < height / 2 + 132) x = width - 72 - labelWidth / 2;
      for (const other of occupied) {
        if (Math.abs(x - other.x) < (labelWidth + other.width) / 2 + 5 && Math.abs(y - other.y) < 27) {
          y = Math.max(20, other.y - 29);
        }
      }
      occupied.push({ x, y, width: labelWidth });
      row.label.setAttribute('transform', `translate(${x},${y})`);
      row.rect.setAttribute('x', String(-labelWidth / 2));
      row.rect.setAttribute('width', String(labelWidth));
      row.text.textContent = labelText;
    }
  }

  return {
    setReference(next) {
      if (!next || next.box.isEmpty()) reference = null;
      else reference = { ...next, box: next.box.clone(), labels: next.labels || [text('width'), text('height'), text('depth')] };
      refreshReadout(); update();
    },
    setVisible(value) { if (enabled === Boolean(value)) return; enabled = Boolean(value); refreshReadout(); update(); },
    setPaused(value = '') { if (paused === value) return; paused = value; refreshReadout(); update(); },
    get visible() { return enabled; },
    update,
    snapshot() { return { visible: enabled, paused, units: 'mm', reference: reference ? {
      title: reference.title, labels: reference.labels, min: reference.box.min.toArray(),
      max: reference.box.max.toArray(), size: reference.box.getSize(new THREE.Vector3()).toArray(),
      excludesHardware: true, includesExplosion: false,
    } : null }; },
    dispose() { observer.disconnect(); stage.classList.remove('has-dimensions'); layer.remove(); },
  };
}
