// Shared 3D viewer: shows a face with lesions, handles the camera, taps and filtering.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import type { AcneClass } from "./acne";
import type { Lesion3D } from "./lesions3d";

/** A spot as listed in the panel. `id` is its index. */
export interface SpotInfo {
  id: number;
  cls: AcneClass;
  place: string;
}

export interface Spot3D extends Lesion3D {
  cls: AcneClass;
  radius: number;
}

export interface FaceModel {
  skin: THREE.Mesh;
  /** Other objects to show, like eyes */
  extras: THREE.Object3D[];
  /** Same order as the SpotInfo list */
  spots: Spot3D[];
  view: { home: THREE.Vector3; halfHeight: number; halfWidth: number; maxTurn: number };
}

export interface FaceViewer {
  select: (id: number | null) => void;
  filter: (cls: AcneClass | null) => void;
  dispose: () => void;
}

export function createViewer(host: HTMLElement, model: FaceModel, onSelect: (id: number) => void): FaceViewer {
  const { skin, view } = model;
  const { home } = view;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.45;
  const key = new THREE.DirectionalLight("#fff3e6", 2.3);
  key.position.set(1.6, 1.8, 3);
  const rim = new THREE.DirectionalLight("#cfe0ff", 1.3);
  rim.position.set(-3, 1.2, -1.2);
  scene.add(key, rim, skin, ...model.extras);

  const caster = new THREE.Raycaster();
  const spots = model.spots.map((spot, id) => {
    // bigger, invisible sphere so that small spots are easy to tap
    const target = new THREE.Mesh(new THREE.SphereGeometry(Math.max(spot.radius * 1.3, 0.06), 12, 8));
    target.position.copy(spot.centre);
    target.updateMatrixWorld();
    const group = new THREE.Group().add(spot.bump, spot.ring);
    scene.add(group);
    return { ...spot, id, group, target };
  });

  // --- camera ---
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 0.45;
  controls.minPolarAngle = Math.PI * 0.2;
  controls.maxPolarAngle = Math.PI * 0.72;
  controls.minAzimuthAngle = -view.maxTurn;
  controls.maxAzimuthAngle = view.maxTurn;
  controls.target.copy(home);

  const homeDistance = () => {
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return Math.max(view.halfHeight / half, view.halfWidth / (half * camera.aspect));
  };
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    controls.maxDistance = homeDistance() * 1.15;
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  // A slow sway shows that the face can be turned, until the first touch.
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let sway = true;
  let swayTime = 0;
  let move: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  let selected: number | null = null;
  controls.addEventListener("start", () => {
    sway = false;
    move = null;
  });

  let previous = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    if (sway) {
      if (!calm) swayTime += dt;
      const angle = 0.42 * Math.cos(swayTime / 2.6);
      camera.position.set(Math.sin(angle), 0.06, Math.cos(angle)).setLength(homeDistance()).add(home);
    }
    if (move) {
      const k = calm ? 1 : 1 - Math.exp(-dt * 5);
      camera.position.lerp(move.position, k);
      controls.target.lerp(move.target, k);
      if (camera.position.distanceTo(move.position) < 0.002) move = null;
    }
    controls.update();
    renderer.render(scene, camera);
  });

  const select = (id: number | null) => {
    if (id === selected) return;
    sway = false;
    selected = id;
    if (id === null) {
      const back = camera.position.clone().sub(home).setY(0.1).setLength(homeDistance());
      move = { position: back.add(home), target: home.clone() };
    } else {
      const { centre, normal, radius } = spots[id];
      // slightly from the side, so that the height of the bump shows
      const side = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
      const from = normal.clone().addScaledVector(side, centre.x >= 0 ? -0.55 : 0.55);
      from.setY(normal.y * 0.5 + 0.12).setLength(Math.max(0.62, radius * 13));
      move = { position: from.add(centre), target: centre.clone() };
    }
    for (const s of spots) s.ring.material.opacity = id === null ? 1 : s.id === id ? 0 : 0.35;
  };

  // --- tap = press and release without dragging ---
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
    const box = canvas.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 2 - 1;
    const y = 1 - ((e.clientY - box.top) / box.height) * 2;
    caster.setFromCamera(new THREE.Vector2(x, y), camera);
    const blocked = caster.intersectObject(skin)[0]?.distance ?? Infinity;
    const hit = caster
      .intersectObjects(spots.filter((s) => s.group.visible).map((s) => s.target))
      .find((h) => h.distance < blocked + 0.05);
    const spot = hit && spots.find((s) => s.target === hit.object);
    if (spot) onSelect(spot.id);
  });

  return {
    select,
    filter: (cls) => spots.forEach((s) => (s.group.visible = !cls || s.cls === cls)),
    dispose: () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        const material = o.material as THREE.Material & { map?: THREE.Texture; uniforms?: Record<string, THREE.IUniform> };
        material.map?.dispose();
        for (const u of Object.values(material.uniforms ?? {})) if (u.value instanceof THREE.Texture) u.value.dispose();
        material.dispose();
      });
      env.dispose();
      room.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
