import * as T from "three";
import { OrbitControls } from "../viewer/shared/vendor/OrbitControls.js";
import { GLTFLoader, STLLoader } from "./loaders.js";

const gltf = new GLTFLoader(),
  stl = new STLLoader();
export function viewer(canvas) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(34, 1, 0.0001, 100);
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const orbit = new OrbitControls(camera, canvas);
  const light = new T.DirectionalLight(0xffffff, 2.1);
  light.position.set(2, 4, 3);
  scene.add(light, new T.HemisphereLight(0xffffff, 0xaaaaaa, 1.8));
  const render = () => {
    renderer.render(scene, camera);
    canvas.dataset.camera = JSON.stringify(camera.matrixWorld.elements);
  };
  orbit.addEventListener("change", render);
  canvas.onkeydown = (e) => {
    const v = camera.position.clone().sub(orbit.target),
      s = new T.Spherical().setFromVector3(v);
    switch (e.key) {
      case "ArrowLeft":
        s.theta -= 0.15;
        break;
      case "ArrowRight":
        s.theta += 0.15;
        break;
      case "ArrowUp":
        s.phi -= 0.15;
        break;
      case "ArrowDown":
        s.phi += 0.15;
        break;
      case "+":
      case "=":
        s.radius *= 0.85;
        break;
      case "-":
        s.radius /= 0.85;
        break;
      default:
        return;
    }
    e.preventDefault();
    camera.position.copy(orbit.target).add(v.setFromSpherical(s.makeSafe()));
    orbit.update();
  };
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas.parentNode;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  }
  new ResizeObserver(resize).observe(canvas.parentNode);
  resize();
  let current;
  function dispose(group) {
    group.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) m?.dispose();
    });
    group.removeFromParent();
  }
  function clear() {
    if (current) dispose(current);
    current = null;
    renderer.clear();
  }
  function show(group, mode, keep) {
    clear();
    current = group;
    scene.add(group);
    const box = new T.Box3().setFromObject(group),
      sphere = box.getBoundingSphere(new T.Sphere());
    if (!Number.isFinite(sphere.radius) || sphere.radius <= 0)
      throw Error("表示できる立体がありません");
    if (!keep) {
      const corner = mode === "corner",
        print = mode === "front" || mode === "back";
      orbit.target.copy(corner ? box.max : sphere.center);
      const direction = print
        ? new T.Vector3(0, 0.001, mode === "front" ? 1 : -1)
        : new T.Vector3(1, 0.85, 1.5);
      camera.position
        .copy(orbit.target)
        .addScaledVector(
          direction.normalize(),
          (sphere.radius * (corner ? 1.6 : 3.75)) / Math.min(camera.aspect, 1),
        );
      orbit.update();
    }
    render();
    if (!renderer.info.render.triangles)
      throw Error("表示可能な面がありません");
  }
  return { clear, show, dispose };
}
export async function load(scene, resolve, mode, acrylic) {
  const group = new T.Group();
  if (["front", "back"].includes(mode)) {
    const geo = await stl.loadAsync(resolve(scene));
    geo.scale(0.001, 0.001, 0.001);
    group.add(new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xc47746 })));
    return group;
  }
  const entries = Array.isArray(scene) ? scene : (scene?.parts ?? [scene]);
  const cache = new Map();
  await Promise.all(
    entries.map(async (part) => {
      const url = resolve(typeof part === "string" ? part : part.glb);
      if (!cache.has(url)) cache.set(url, gltf.loadAsync(url));
      const obj = (await cache.get(url)).scene.clone();
      if (part.matrix) obj.applyMatrix4(new T.Matrix4().fromArray(part.matrix));
      if (part.role) obj.userData.role = part.role;
      if (part.explode) obj.userData.explode = part.explode;
      group.add(obj);
    }),
  );
  group.traverse((o) => {
    const role = o.userData.role ?? o.name;
    if (mode === "body" && /^lid/i.test(role)) o.visible = false;
    if (mode === "explode") {
      const d = o.userData.explode ?? o.userData.explodeDirection;
      if (Array.isArray(d))
        o.position.addScaledVector(
          new T.Vector3().fromArray(d).normalize(),
          0.055,
        );
      else if (/^lid/i.test(role)) o.position.y += 0.08;
    }
    if (!o.isMesh) return;
    let owner = o;
    while (owner && !/sheet|panel/i.test(owner.userData.role ?? owner.name))
      owner = owner.parent;
    if (owner) {
      const m = o.material.clone();
      m.transparent = acrylic;
      m.opacity = acrylic ? 0.48 : 1;
      m.depthWrite = !acrylic;
      if (acrylic) m.color.set(0x56c8cc);
      o.material = m;
    }
  });
  return group;
}
