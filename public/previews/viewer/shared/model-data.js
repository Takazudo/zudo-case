// Loads a `zudo-case-viewer-model-1` JSON (scripts/build-current-cases.py) and turns
// it into Three.js meshes in MODEL coordinates: millimetres, X width, Y front(-) to
// back(+), Z up, already placed in assembly world coordinates. Nothing here applies
// any transform to the data (no source_matrix_z_up, no print transforms). Each
// viewer adapter wraps the returned root in exactly one explicit model→scene
// conversion of its own. This module has no camera, lights or renderer.
import * as THREE from './vendor/three.module.js';

export const MODEL_SCHEMA = 'zudo-case-viewer-model-1';
export const EXPLODE_DISTANCE_MM = 70;

export class ModelLoadError extends Error {
  constructor(message, reason = 'model-load') { super(message); this.name = 'ModelLoadError'; this.reason = reason; }
}

export async function fetchViewerModel(url, { timeoutMs = 20000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new ModelLoadError('Model request timed out', 'timeout')), timeoutMs);
  const abort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', abort, { once: true });
  let response;
  try {
    response = await fetch(url, { signal: controller.signal, credentials: 'same-origin' });
    if (!response.ok) throw new ModelLoadError(`Model request failed: HTTP ${response.status}`);
    const data = await response.json();
    return validateViewerModel(data);
  } catch (error) {
    if (controller.signal.aborted && controller.signal.reason instanceof ModelLoadError) throw controller.signal.reason;
    if (error instanceof ModelLoadError) throw error;
    if (signal?.aborted) throw error;
    throw new ModelLoadError(`Model could not be loaded: ${error?.message || error}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

const finite = value => typeof value === 'number' && Number.isFinite(value);
const box6 = value => Array.isArray(value) && value.length === 6 && value.every(finite);

export function validateViewerModel(data) {
  if (!data || data.schema !== MODEL_SCHEMA) throw new ModelLoadError('Unexpected model schema');
  if (data.units !== 'mm' || data.up !== '+Z') throw new ModelLoadError('Model must be millimetres with +Z up');
  if (!box6(data.bounds) || !Array.isArray(data.parts) || !data.meshes || typeof data.meshes !== 'object') throw new ModelLoadError('Model is missing bounds, parts or meshes');
  if (data.production_approved !== false) throw new ModelLoadError('Viewer models must not be production approved');
  for (const part of data.parts) {
    const mesh = data.meshes[part.mesh];
    if (!mesh || !Array.isArray(mesh.p) || !Array.isArray(mesh.i) || mesh.p.length % 3 || mesh.i.length % 3) throw new ModelLoadError(`Invalid mesh for part ${part.id}`);
  }
  return data;
}

/** Material kinds. polygonOffset pulls small parts that sit flush on printed panels
 * slightly toward the camera so coplanar contacts do not z-fight (display only). */
const KINDS = {
  printed: { color: '#212121', roughness: .74, metalness: .02 },
  rail: { color: '#2a2d31', roughness: .58, metalness: .04 },
  pcb: { color: '#1c2023', roughness: .46, metalness: .18, offset: true },
  metal: { color: '#a6a9ad', roughness: .34, metalness: .82, offset: true },
  washer: { color: '#414346', roughness: .62, metalness: .1, offset: true },
  spacer: { color: '#c9c5bb', roughness: .5, metalness: .08, offset: true },
  rubber: { color: '#19191a', roughness: .92, metalness: 0, offset: true },
};

function makeMaterial(kind) {
  const spec = KINDS[kind] || KINDS.printed;
  const material = new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness, side: THREE.DoubleSide });
  if (spec.offset) { material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -2; }
  material.name = `case-${kind}`;
  material.userData.kind = kind;
  return material;
}

function buildGeometry(source) {
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(source.p, 3));
  indexed.setIndex(source.i);
  // CAD tessellations share vertices across hard edges; expand so normals stay flat.
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Build the model root. `kindFor(part)` picks a material kind per part.
 * Returns { root, groups, entries, materials, ... } where every mesh keeps its
 * placed geometry and only its Object3D position is used for display offsets.
 */
export function buildViewerModel(data, { kindFor }) {
  const root = new THREE.Group();
  root.name = 'model-root (model mm, +Z up)';
  const materials = Object.fromEntries(Object.keys(KINDS).map(kind => [kind, makeMaterial(kind)]));
  const groups = new Map();
  const groupFor = id => {
    if (!groups.has(id)) { const group = new THREE.Group(); group.name = `group:${id}`; group.userData.group = id; groups.set(id, group); root.add(group); }
    return groups.get(id);
  };
  const entries = [];
  for (const part of data.parts) {
    const geometry = buildGeometry(data.meshes[part.mesh]);
    const kind = kindFor(part);
    const mesh = new THREE.Mesh(geometry, materials[kind] || materials.printed);
    mesh.name = part.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { partId: part.id, category: part.cat, group: part.group, kind };
    groupFor(part.group).add(mesh);
    const explode = Array.isArray(part.explode) && part.explode.length === 3 && part.explode.every(finite) ? part.explode : [0, 0, 0];
    entries.push({ part, mesh, kind, explode: new THREE.Vector3(...explode) });
  }
  const categories = (data.categories || []).map(category => ({ ...category, count: entries.filter(entry => entry.part.cat === category.id).length }));
  const highlight = new Map();
  function highlightMaterial(base) {
    if (!highlight.has(base)) {
      const material = base.clone();
      material.emissive = new THREE.Color('#6b4f17');
      material.emissiveIntensity = .9;
      material.name = `${base.name}-selected`;
      highlight.set(base, material);
    }
    return highlight.get(base);
  }
  return {
    data, root, groups, entries, categories, materials,
    lidGroup: groups.get(data.lid?.group) || null,
    /** Union of placed geometry in model coordinates (ignores display offsets). */
    geometryBounds() {
      const box = new THREE.Box3();
      for (const { mesh } of entries) box.union(mesh.geometry.boundingBox);
      return box;
    },
    /** Order-sensitive checksum of every position attribute (proves display never edits data). */
    geometryChecksum() {
      let sum = 0, weighted = 0;
      for (const { mesh } of entries) {
        const array = mesh.geometry.attributes.position.array;
        for (let i = 0; i < array.length; i += 7) { sum += array[i]; weighted += array[i] * ((i % 97) + 1); }
      }
      return `${sum.toFixed(4)}:${weighted.toFixed(4)}`;
    },
    /** Display-only pose: explode (0..1) moves meshes along their hint; lidLift (mm, model +Z) moves the lid group. */
    applyPose({ explode = 0, lidLift = 0 }) {
      for (const entry of entries) {
        if (explode === 0) entry.mesh.position.set(0, 0, 0);
        else entry.mesh.position.copy(entry.explode).multiplyScalar(explode * EXPLODE_DISTANCE_MM);
      }
      if (this.lidGroup) this.lidGroup.position.set(0, 0, lidLift);
    },
    setColors({ panel, rail }) {
      if (panel) materials.printed.color.set(panel);
      if (rail) materials.rail.color.set(rail);
      for (const [base, material] of highlight) material.color.copy(base.color);
    },
    select(mesh) {
      for (const entry of entries) entry.mesh.material = materials[entry.kind] || materials.printed;
      if (mesh) mesh.material = highlightMaterial(mesh.material);
    },
    dispose() {
      for (const { mesh } of entries) mesh.geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      for (const material of highlight.values()) material.dispose();
      highlight.clear();
      root.removeFromParent();
    },
  };
}

export function boxFromArray(values) {
  return new THREE.Box3(new THREE.Vector3(values[0], values[1], values[2]), new THREE.Vector3(values[3], values[4], values[5]));
}
