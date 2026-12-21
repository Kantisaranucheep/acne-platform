// The example face: a generic head with a fixed set of example lesions.
// For explanation only: sizes are exaggerated and nothing here comes from the user's photos.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import type { AcneClass } from "./acne";
import type { FaceModel, Spot3D, SpotInfo } from "./faceViewer";
import { buildLesion } from "./lesions3d";

// Where: angle around the head in degrees (+ = the person's left) and height. Radius is in
// model units; the face is about 1.3 units wide.
const LAYOUT: [cls: AcneClass, angle: number, y: number, radius: number, place: string][] = [
  ["papule", 4, 0.66, 0.042, "Forehead"],
  ["pustule", 46, -0.2, 0.047, "Left cheek"],
  ["nodule", 56, -0.4, 0.088, "Left jaw"],
  ["open_comedo", 2.5, -0.06, 0.017, "Nose"],
  ["closed_comedo", -20, 0.7, 0.026, "Forehead"],
  ["closed_comedo", -11, 0.62, 0.023, "Forehead"],
  ["closed_comedo", -27, 0.58, 0.024, "Forehead"],
  ["closed_comedo", 24, 0.66, 0.025, "Forehead"],
  ["pustule", 16, 0.56, 0.044, "Forehead"],
  ["open_comedo", -3.5, -0.1, 0.016, "Nose"],
  ["open_comedo", 5, 0.02, 0.015, "Nose"],
  ["open_comedo", -2, 0.05, 0.015, "Nose"],
  ["papule", 36, -0.04, 0.044, "Left cheek"],
  ["papule", 32, -0.24, 0.038, "Left cheek"],
  ["closed_comedo", 57, -0.03, 0.026, "Left cheek"],
  ["nodule", -44, -0.2, 0.082, "Right cheek"],
  ["papule", -33, -0.03, 0.04, "Right cheek"],
  ["pustule", -52, -0.43, 0.045, "Right jaw"],
  ["open_comedo", -27, -0.14, 0.018, "Right cheek"],
  ["closed_comedo", -60, -0.06, 0.025, "Right cheek"],
  ["pustule", 8, -0.66, 0.042, "Chin"],
  ["papule", -9, -0.61, 0.036, "Chin"],
];

export const EXAMPLE_SPOTS: SpotInfo[] = LAYOUT.map(([cls, , , , place], id) => ({ id, cls, place }));

export async function loadExampleFace(): Promise<FaceModel> {
  const gltf = await new GLTFLoader().loadAsync("/models/head.glb");
  const head = gltf.scene.getObjectByProperty("isMesh", true) as THREE.Mesh<THREE.BufferGeometry>;
  head.geometry.computeVertexNormals();
  head.material = skinMaterial();

  const caster = new THREE.Raycaster();
  const spots = LAYOUT.map(([cls, angle, y, radius], id): Spot3D => {
    const a = THREE.MathUtils.degToRad(angle);
    const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    caster.set(new THREE.Vector3(0, y, 0.2).addScaledVector(out, 4), out.clone().negate());
    const hit = caster.intersectObject(head)[0];
    return { cls, radius, ...buildLesion(head.geometry, hit.point, hit.face!.normal, cls, radius, id) };
  });

  return {
    skin: head,
    extras: makeEyes(head.userData.eyes),
    spots,
    view: { home: new THREE.Vector3(0, 0.08, 0.15), halfHeight: 1.42, halfWidth: 1.02, maxTurn: Infinity },
  };
}

function skinMaterial() {
  const skin = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    transparent: true,
  });
  // the shoulders fade into the page instead of ending in a hard cut
  skin.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vHeight;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHeight = position.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHeight;")
      .replace(
        "#include <opaque_fragment>",
        "diffuseColor.a = smoothstep(-1.6, -1.05, vHeight);\n#include <opaque_fragment>",
      );
  };
  return skin;
}

function makeEyes(data: Record<string, { c: [number, number, number]; r: number }>): THREE.Mesh[] {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  const disc = (r: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.fillStyle = "#e9e4df";
  ctx.fillRect(0, 0, S, S);
  const iris = ctx.createRadialGradient(S / 2, S / 2, 30, S / 2, S / 2, 118);
  iris.addColorStop(0, "#6b4226");
  iris.addColorStop(0.75, "#3f2414");
  iris.addColorStop(1, "#1c100a");
  disc(118, iris);
  disc(50, "#070504");
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshPhysicalMaterial({ map, roughness: 0.12, clearcoat: 1 });

  return Object.values(data).map(({ c, r }) => {
    const geometry = new THREE.SphereGeometry(r * 0.985, 48, 32);
    // project the iris straight from the front
    const p = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) > 0) uv.setXY(i, 0.5 + p.getX(i) / r / 2, 0.5 + p.getY(i) / r / 2);
      else uv.setXY(i, 0.01, 0.01);
    }
    const eye = new THREE.Mesh(geometry, material);
    eye.position.set(...c);
    return eye;
  });
}
