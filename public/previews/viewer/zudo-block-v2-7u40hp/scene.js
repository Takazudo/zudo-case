// zudo-block-v2-7U40HP scene adapter. Adapted from zzmod static/zudo-viewers/case/scene.js
// (see ../shared/PROVENANCE.md): same +Z-up studio scene, lights, damping and fit logic,
// but render-on-demand (no setAnimationLoop) and the current model's coordinates.
//
// Model → scene conversion: the model is +Z up (X width, Y front(-)→back(+), mm) and
// this scene is also +Z up, so the single explicit conversion is the identity matrix.
import * as THREE from '../shared/vendor/three.module.js';
import { OrbitControls } from '../shared/vendor/OrbitControls.js';
import { createDimensionGuide } from '../shared/dimension-guide.js';
import { createStageAppearance, DEFAULT_BACKDROP } from '../shared/appearance.js';
import { text } from '../shared/viewer-locale.js';

export const MODEL_TO_SCENE = Object.freeze(new THREE.Matrix4().identity());

const DIRECTIONS = {
  iso: new THREE.Vector3(.95, -1.25, .9).normalize(),
  front: new THREE.Vector3(0, -1, .1).normalize(),
  side: new THREE.Vector3(1, -.001, .1).normalize(),
  back: new THREE.Vector3(0, 1, .1).normalize(),
  top: new THREE.Vector3(0, -.001, 1).normalize(),
};

export function createScene(host, { background = DEFAULT_BACKDROP, onFrameNeeded, onError } = {}) {
  let disposed = false, observer, dimensions, controls, appearance, shadow;
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  const frame = new THREE.Group();
  frame.name = 'model→scene (identity, +Z up)';
  frame.matrixAutoUpdate = false;
  frame.matrix.copy(MODEL_TO_SCENE);
  scene.add(frame);
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect(); controls?.dispose(); dimensions?.dispose(); appearance?.dispose();
    shadow?.geometry.dispose(); shadow?.material.dispose();
    renderer.dispose(); renderer.domElement.remove();
  }
  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x202225, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-label', text('canvasLabel'));
    renderer.domElement.setAttribute('role', 'img');
    host.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(36, 1, .1, 10000);
    camera.up.set(0, 0, 1);
    dimensions = createDimensionGuide(host, { camera, onLayout: onFrameNeeded });
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = .075;
    controls.screenSpacePanning = true; controls.minDistance = 50; controls.maxDistance = 3500;
    controls.maxPolarAngle = Math.PI * .98;
    const hemi = new THREE.HemisphereLight(0xf4f3ef, 0x757579, 2.45);
    hemi.up.set(0, 0, 1); hemi.position.set(0, 0, 400); scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2de, 3.2); key.position.set(-230, -330, 650); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 1; key.shadow.camera.far = 1400;
    key.shadow.camera.left = -500; key.shadow.camera.right = 500; key.shadow.camera.top = 500; key.shadow.camera.bottom = -500;
    key.shadow.bias = -.0003; key.shadow.normalBias = .35; scene.add(key);
    const rim = new THREE.DirectionalLight(0xc6d5ee, 1.5); rim.position.set(330, 280, 200); scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, .5); fill.position.set(-100, 300, 90); scene.add(fill);
    shadow = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: .22 }));
    shadow.receiveShadow = true; shadow.position.z = -8; scene.add(shadow);
    appearance = createStageAppearance({ scene, renderer, host, shadow, backdrop: background, onChange: onFrameNeeded });
    let orientation = 'iso';

    function visibleBounds() {
      const box = new THREE.Box3();
      scene.updateMatrixWorld(true);
      frame.traverse(object => {
        if (!object.isMesh) return;
        for (let node = object; node; node = node.parent) if (!node.visible) return;
        box.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
      });
      return box;
    }
    function fit(viewName, { preserveDirection = false, padding = 1.12 } = {}) {
      if (viewName) orientation = viewName;
      const box = visibleBounds();
      if (box.isEmpty()) return;
      const center = box.getCenter(new THREE.Vector3());
      const radius = box.getSize(new THREE.Vector3()).length() / 2;
      const fov = THREE.MathUtils.degToRad(camera.fov), limiting = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * camera.aspect));
      const distance = radius / Math.sin(limiting / 2) * padding;
      const direction = preserveDirection ? camera.position.clone().sub(controls.target).normalize() : (DIRECTIONS[orientation] || DIRECTIONS.iso);
      const damping = controls.enableDamping; controls.enableDamping = false;
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.near = Math.max(.1, radius / 2000); camera.far = Math.max(4000, distance * 6);
      camera.updateProjectionMatrix(); controls.update(); controls.enableDamping = damping;
    }
    function resize() {
      if (disposed) return;
      const { width, height } = host.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height; camera.updateProjectionMatrix();
      appearance.resize();
    }
    observer = new ResizeObserver(() => { resize(); onFrameNeeded?.(); });
    observer.observe(host);
    renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      const error = new Error('WebGL context lost'); error.code = 'WEBGL_CONTEXT_LOST'; error.reason = 'context-lost';
      onError?.(error);
    });
    return {
      scene, camera, controls, renderer, dimensions, appearance, upAxis: 'z',
      setModel(root) { frame.clear(); frame.add(root); },
      placeFloor(box) { if (!box.isEmpty()) shadow.position.z = box.min.z - .6; },
      floorLevel: () => shadow.position.z,
      fit, resize,
      zoom(factor) {
        const offset = camera.position.clone().sub(controls.target);
        const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).add(offset.setLength(distance)); controls.update();
      },
      orbitBy(key) {
        const offset = camera.position.clone().sub(controls.target);
        const axis = key === 'ArrowLeft' || key === 'ArrowRight' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3().crossVectors(offset, camera.up).normalize();
        const angle = (key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1) * .1;
        offset.applyAxisAngle(axis, angle);
        camera.position.copy(controls.target).add(offset); controls.update();
      },
      render() { if (disposed) return; renderer.render(scene, camera); dimensions.update(); },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
}
