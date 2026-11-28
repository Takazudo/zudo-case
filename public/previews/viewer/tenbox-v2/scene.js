// 10BOX-v2 scene adapter. Adapted from the scene setup in zzmod
// static/zudo-viewers/tenbox/viewer.js (see ../shared/PROVENANCE.md): +Y-up studio
// scene, donor lights/floor/grid styling, OrbitControls with damping. It does not
// import the zudo-block scene; it only shares vendor/appearance/dimension/locale.
//
// Model → scene conversion: the model is +Z up (X width, Y front(-)→back(+), mm) and
// this scene is +Y up, so the single explicit conversion is a -90° rotation about X:
// (x, y, z)model → (x, z, -y)scene. The model front (-Y) therefore faces scene +Z.
// The donor's stand tilt / lift and STL matrices are NOT applied: the current model
// is already placed (stand included) in assembly coordinates.
import * as THREE from '../shared/vendor/three.module.js';
import { OrbitControls } from '../shared/vendor/OrbitControls.js';
import { createDimensionGuide } from '../shared/dimension-guide.js';
import { createStageAppearance, DEFAULT_BACKDROP } from '../shared/appearance.js';
import { text } from '../shared/viewer-locale.js';

export const MODEL_TO_SCENE = Object.freeze(new THREE.Matrix4().makeRotationX(-Math.PI / 2));

const DIRECTIONS = {
  iso: new THREE.Vector3(.8, .62, 1.25).normalize(),
  front: new THREE.Vector3(0, .065, 1).normalize(),
  side: new THREE.Vector3(1, .065, 0).normalize(),
  back: new THREE.Vector3(0, .065, -1).normalize(),
  top: new THREE.Vector3(0, 1, .001).normalize(),
};

export function createScene(host, { background = DEFAULT_BACKDROP, onFrameNeeded, onError } = {}) {
  let disposed = false, observer, dimensions, controls, appearance, floor, grid;
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  const frame = new THREE.Group();
  frame.name = 'model→scene (Rx -90°, +Z up → +Y up)';
  frame.matrixAutoUpdate = false;
  frame.matrix.copy(MODEL_TO_SCENE);
  scene.add(frame);
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect(); controls?.dispose(); dimensions?.dispose(); appearance?.dispose();
    for (const object of [floor, grid]) { object?.geometry.dispose(); object?.material.dispose(); }
    renderer.dispose(); renderer.domElement.remove();
  }
  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x141619, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', text('canvasLabel'));
    host.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(35, 1, .1, 6000);
    camera.position.set(650, 430, 650);
    dimensions = createDimensionGuide(host, { camera, onLayout: onFrameNeeded });
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = .08;
    controls.rotateSpeed = .7; controls.zoomSpeed = .85; controls.panSpeed = .7;
    controls.minPolarAngle = .025; controls.maxPolarAngle = Math.PI - .025;

    scene.add(new THREE.HemisphereLight(0xe8f1ff, 0x5b493b, 2.2));
    const key = new THREE.DirectionalLight(0xfff4dd, 3.5);
    key.position.set(-380, 620, 420);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -520, right: 520, top: 540, bottom: -520, near: 1, far: 1900 });
    key.shadow.bias = -.00015; key.shadow.normalBias = .4;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xd2e5ff, 1.7); fill.position.set(460, 280, -310); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, .85); rim.position.set(100, -180, 300); scene.add(rim);

    floor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.ShadowMaterial({ color: 0x000000, opacity: .28 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    grid = new THREE.GridHelper(1100, 22, 0x414449, 0x35383b);
    grid.material.transparent = true; grid.material.opacity = .18; grid.material.depthWrite = false;
    scene.add(grid);
    appearance = createStageAppearance({ scene, renderer, host, shadow: floor, backdrop: background, onChange: onFrameNeeded });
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
      const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
      const fitAngle = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect));
      const direction = preserveDirection ? camera.position.clone().sub(controls.target).normalize() : (DIRECTIONS[orientation] || DIRECTIONS.iso);
      const distance = radius / Math.sin(fitAngle) * padding;
      const damping = controls.enableDamping; controls.enableDamping = false;
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(direction, distance);
      controls.minDistance = Math.max(12, radius * .48);
      controls.maxDistance = Math.max(900, radius * 10);
      camera.near = Math.max(.1, radius / 2000); camera.far = Math.max(5000, radius * 30);
      camera.updateProjectionMatrix(); controls.update(); controls.enableDamping = damping;
    }
    function resize() {
      if (disposed) return;
      const bounds = host.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      renderer.setSize(bounds.width, bounds.height);
      camera.aspect = bounds.width / bounds.height; camera.updateProjectionMatrix();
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
      scene, camera, controls, renderer, dimensions, appearance, upAxis: 'y',
      setModel(root) { frame.clear(); frame.add(root); },
      placeFloor(box) { if (box.isEmpty()) return; floor.position.y = box.min.y - .8; grid.position.y = box.min.y - .7; },
      floorLevel: () => floor.position.y,
      fit, resize,
      zoom(factor) {
        const offset = camera.position.clone().sub(controls.target);
        const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).add(offset.setLength(distance)); controls.update();
      },
      orbitBy(key) {
        const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        if (key === 'ArrowLeft') spherical.theta -= .1;
        if (key === 'ArrowRight') spherical.theta += .1;
        if (key === 'ArrowUp') spherical.phi -= .08;
        if (key === 'ArrowDown') spherical.phi += .08;
        spherical.phi = THREE.MathUtils.clamp(spherical.phi, .025, Math.PI - .025);
        camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical)); controls.update();
      },
      render() { if (disposed) return; renderer.render(scene, camera); dimensions.update(); },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
}
