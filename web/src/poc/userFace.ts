// Builds a 3D face from the 3 captured photos, in the browser.
//
//  1. Shape:   each photo gives 468 face-mesh points in 3D. Line the three sets up and merge
//              them, trusting each photo across the picture more than in depth.
//  2. Skin:    the photos are projected onto the mesh: front in the middle, cheek photos on the
//              sides, with a soft blend and matched brightness where they meet.
//  3. Lesions: a spot at a photo pixel is moved to the same place on the mesh.
//
// The mesh covers the face only: no hair, ears or neck. The edge fades out.

import * as THREE from "three";

import mesh from "./faceMesh.json"; // triangles of MediaPipe's canonical face model (Apache 2.0)
import type { FaceModel, Spot3D, SpotInfo } from "./faceViewer";
import { buildLesion } from "./lesions3d";
import { makeCanvas, SEGMENT_LABEL, SEGMENTS, type Shot } from "./regions";
import { simulateLesions, type Lesion } from "./simulate";

const N = mesh.positions.length / 3;
const TRIANGLES = mesh.triangles;
const UNIT = 0.085; // canonical centimetres to viewer units; the face becomes about 1.3 wide
const DEPTH_TRUST = 0.25; // weight of a photo's depth compared with its x and y
const SUBDIVISIONS = 2;
const EDGE_FADE = 0.1;
const SPOT_SCALE = 1.7; // spots are drawn larger than life

const CANONICAL = Array.from({ length: N }, (_, i) =>
  new THREE.Vector3().fromArray(mesh.positions, i * 3).multiplyScalar(UNIT),
);

const { smoothstep, lerp, clamp } = THREE.MathUtils;

// --- 1. Shape ------------------------------------------------------------------------

interface View {
  shot: Shot;
  /** Landmarks in photo pixels, y up, z towards the camera */
  points: THREE.Vector3[];
  /** Photo space to model space */
  scale: number;
  rotation: THREE.Quaternion;
  offset: THREE.Vector3;
}

const toModel = (v: View, p: THREE.Vector3) =>
  p.clone().multiplyScalar(v.scale).applyQuaternion(v.rotation).add(v.offset);

const towardsCamera = (v: View) => new THREE.Vector3(0, 0, 1).applyQuaternion(v.rotation);

function centroid(points: THREE.Vector3[]): THREE.Vector3 {
  return points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
}

/** Best scale, rotation and offset that map `from` onto `to` (Horn's quaternion method). */
function align(from: THREE.Vector3[], to: THREE.Vector3[]) {
  const a = centroid(from);
  const b = centroid(to);
  const S = [0, 1, 2].map(() => [0, 0, 0]);
  let sizeA = 0;
  let sizeB = 0;
  from.forEach((p, i) => {
    const u = p.clone().sub(a).toArray();
    const v = to[i].clone().sub(b).toArray();
    for (let r = 0; r < 3; r++) {
      sizeA += u[r] ** 2;
      sizeB += v[r] ** 2;
      for (let c = 0; c < 3; c++) S[r][c] += u[r] * v[c];
    }
  });
  const norm = Math.sqrt(sizeA * sizeB);
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S.map((row) => row.map((s) => s / norm));
  const Q = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ];
  // largest eigenvector by power iteration; the shift makes every eigenvalue positive
  let q = [1, 0.01, 0.02, 0.03];
  for (let i = 0; i < 300; i++) {
    const next = Q.map((row, r) => row.reduce((sum, x, c) => sum + x * q[c], q[r] * 1.1));
    const length = Math.hypot(...next);
    q = next.map((x) => x / length);
  }
  const rotation = new THREE.Quaternion(q[1], q[2], q[3], q[0]);
  const scale = Math.sqrt(sizeB / sizeA);
  return { scale, rotation, offset: b.sub(a.multiplyScalar(scale).applyQuaternion(rotation)) };
}

function vertexNormals(points: THREE.Vector3[]): THREE.Vector3[] {
  const normals = points.map(() => new THREE.Vector3());
  const [e1, e2] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < TRIANGLES.length; i += 3) {
    const ids = [TRIANGLES[i], TRIANGLES[i + 1], TRIANGLES[i + 2]];
    e1.subVectors(points[ids[1]], points[ids[0]]);
    e2.subVectors(points[ids[2]], points[ids[0]]).crossVectors(e1, e2);
    for (const id of ids) normals[id].add(e2);
  }
  return normals.map((n) => n.normalize());
}

/** Lines the views up with the front photo and merges their points. */
function mergeShape(shots: Shot[]): { views: View[]; points: THREE.Vector3[] } {
  const views = shots.map((shot): View => {
    const { width: w, height: h } = shot.image;
    const points = shot.landmarks.slice(0, N).map((p) => new THREE.Vector3(p.x * w, -p.y * h, -p.z * w));
    return { shot, points, ...align(points, CANONICAL) };
  });
  let points = views[0].points.map((p) => toModel(views[0], p));

  for (let round = 0; round < 3; round++) {
    const normals = vertexNormals(points);
    for (const v of views.slice(1)) Object.assign(v, align(v.points, points));
    const cameras = views.map(towardsCamera);
    const seen = views.map((v) => v.points.map((p) => toModel(v, p)));
    // Least squares per point: x and y of each photo count fully, depth only a little.
    points = points.map((_, i) => {
      const A = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0);
      const b = new THREE.Vector3();
      views.forEach((_, k) => {
        const c = cameras[k];
        const weight = 0.02 + Math.max(0, normals[i].dot(c)) ** 2;
        const d = (DEPTH_TRUST - 1) * weight;
        const M = new THREE.Matrix3().set(
          weight + d * c.x * c.x, d * c.x * c.y, d * c.x * c.z,
          d * c.y * c.x, weight + d * c.y * c.y, d * c.y * c.z,
          d * c.z * c.x, d * c.z * c.y, weight + d * c.z * c.z,
        );
        A.elements.forEach((_, e) => (A.elements[e] += M.elements[e]));
        b.add(seen[k][i].clone().applyMatrix3(M));
      });
      return b.applyMatrix3(A.invert());
    });
  }
  return { views, points };
}

// --- 2. Skin -------------------------------------------------------------------------

/** How much of each photo [front, left, right] to use per point. Follows the 3 segments. */
function photoWeights(views: View[], normals: THREE.Vector3[]): THREE.Vector3[] {
  const cameras = views.map(towardsCamera);
  return CANONICAL.map((p, i) => {
    const across = Math.abs(p.x) / (7.66 * UNIT);
    // the front photo also keeps the eyes and the whole forehead
    const upper = smoothstep(p.y, 0.5 * UNIT, 2.2 * UNIT);
    const side = p.x > 0 ? 1 : 2;
    const facing = normals[i].dot(cameras[side]);
    const cheek =
      smoothstep(across, lerp(0.42, 0.7, upper), lerp(0.68, 0.92, upper)) * smoothstep(facing, 0.15, 0.4);
    const w = new THREE.Vector3(1 - cheek, 0, 0);
    return w.setComponent(side, cheek);
  });
}

/** Blurred photo colour at each point, in linear light. */
function sampleColors({ shot, points }: View): THREE.Vector3[] {
  const { image } = shot;
  const faceWidth = Math.max(1, points[234].distanceTo(points[454]));
  const k = Math.min(1, 40 / faceWidth);
  const small = makeCanvas(image.width * k, image.height * k);
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, small.width, small.height);
  const { data, width, height } = ctx.getImageData(0, 0, small.width, small.height);
  const color = new THREE.Color();
  return points.map((p) => {
    const x = clamp(Math.floor(p.x * k), 1, width - 2);
    const y = clamp(Math.floor(-p.y * k), 1, height - 2);
    const sum = new THREE.Vector3();
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const at = ((y + dy) * width + x + dx) * 4;
        color.setRGB(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, THREE.SRGBColorSpace);
        sum.add(new THREE.Vector3(color.r, color.g, color.b));
      }
    return sum.divideScalar(9);
  });
}

/**
 * Colour gain that makes a cheek photo match the front photo. It's measured where the two photos
 * meet and spreads smoothly over the rest of the cheek. Only broad light changes count: a red
 * spot near the seam must not tint the skin around it.
 */
function matchColors(front: THREE.Vector3[], cheek: THREE.Vector3[], weights: THREE.Vector3[], side: number) {
  const neighbours = Array.from({ length: N }, () => new Set<number>());
  for (let i = 0; i < TRIANGLES.length; i += 3)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) if (a !== b) neighbours[TRIANGLES[i + a]].add(TRIANGLES[i + b]);

  const isSeam = weights.map((w) => w.getComponent(side) > 0.08 && w.getComponent(side) < 0.92);
  const seam = [...isSeam.keys()].filter((i) => isSeam[i]);
  const gain = front.map(() => new THREE.Vector3(1, 1, 1));
  if (!seam.length) return gain;

  for (let c = 0; c < 3; c++) {
    const ratio = (i: number) => (front[i].getComponent(c) + 0.01) / (cheek[i].getComponent(c) + 0.01);
    const typical = clamp(seam.map(ratio).sort((a, b) => a - b)[seam.length >> 1], 0.4, 2.5);
    gain.forEach((g, i) => g.setComponent(c, isSeam[i] ? clamp(ratio(i), typical * 0.85, typical * 1.18) : typical));
  }
  const smooth = (rounds: number, skip: (i: number) => boolean) => {
    for (let round = 0; round < rounds; round++) {
      const old = gain.map((g) => g.clone());
      gain.forEach((g, i) => {
        if (skip(i)) return;
        for (const j of neighbours[i]) g.add(old[j]);
        g.divideScalar(neighbours[i].size + 1);
      });
    }
  };
  smooth(100, (i) => isSeam[i]);
  smooth(8, () => false);
  return gain;
}

// --- Subdivision ---------------------------------------------------------------------

/** Loop subdivision: rounds the shape off, and interpolates every other value linearly. */
function subdivide(points: THREE.Vector3[], values: number[][], triangles: number[]) {
  const edges = new Map<string, { ends: [number, number]; opposite: number[]; id: number }>();
  const edge = (a: number, b: number) => edges.get(a < b ? `${a},${b}` : `${b},${a}`)!;
  let next = points.length;
  for (let i = 0; i < triangles.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [triangles[i + k], triangles[i + ((k + 1) % 3)], triangles[i + ((k + 2) % 3)]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!edges.has(key)) edges.set(key, { ends: [a, b], opposite: [], id: next++ });
      edges.get(key)!.opposite.push(c);
    }

  const inner = points.map(() => ({ sum: new THREE.Vector3(), n: 0 }));
  const border = points.map(() => ({ sum: new THREE.Vector3(), n: 0 }));
  const newPoints: THREE.Vector3[] = new Array(next);
  const newValues: number[][] = values.slice();
  for (const { ends: [a, b], opposite, id } of edges.values()) {
    const p = points[a].clone().add(points[b]);
    if (opposite.length === 2)
      p.multiplyScalar(3 / 8).addScaledVector(points[opposite[0]], 1 / 8).addScaledVector(points[opposite[1]], 1 / 8);
    else p.multiplyScalar(0.5);
    newPoints[id] = p;
    newValues[id] = values[a].map((x, k) => (x + values[b][k]) / 2);
    for (const [from, to] of [[a, b], [b, a]]) {
      inner[from].sum.add(points[to]);
      inner[from].n++;
      if (opposite.length === 1) {
        border[from].sum.add(points[to]);
        border[from].n++;
      }
    }
  }
  points.forEach((p, i) => {
    if (border[i].n) newPoints[i] = p.clone().multiplyScalar(3 / 4).addScaledVector(border[i].sum, 1 / 8);
    else {
      const n = inner[i].n;
      const beta = (5 / 8 - (3 / 8 + Math.cos((2 * Math.PI) / n) / 4) ** 2) / n;
      newPoints[i] = p.clone().multiplyScalar(1 - n * beta).addScaledVector(inner[i].sum, beta);
    }
  });

  const newTriangles: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    const [ab, bc, ca] = [edge(a, b).id, edge(b, c).id, edge(c, a).id];
    newTriangles.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const rim = new Set<number>();
  for (const { ends, opposite, id } of edges.values()) if (opposite.length === 1) rim.add(id).add(ends[0]).add(ends[1]);
  return { points: newPoints, values: newValues, triangles: newTriangles, rim };
}

// --- 3. Lesions ----------------------------------------------------------------------

/** The point on the merged mesh that a photo pixel shows, or null if it's off the face. */
function pixelToFace(view: View, x: number, y: number, points: THREE.Vector3[]) {
  let best: { depth: number; ids: number[]; weights: number[] } | null = null;
  for (let i = 0; i < TRIANGLES.length; i += 3) {
    const ids = [TRIANGLES[i], TRIANGLES[i + 1], TRIANGLES[i + 2]];
    const [a, b, c] = ids.map((id) => view.points[id]);
    const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (area <= 1e-6) continue; // facing away from the camera
    const wb = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (-y - a.y)) / area;
    const wc = ((b.x - a.x) * (-y - a.y) - (x - a.x) * (b.y - a.y)) / area;
    const weights = [1 - wb - wc, wb, wc];
    if (Math.min(...weights) < -1e-6) continue;
    const depth = weights[0] * a.z + wb * b.z + wc * c.z;
    if (!best || depth > best.depth) best = { depth, ids, weights };
  }
  if (!best) return null;
  const { ids, weights } = best;
  const [a, b, c] = ids.map((id) => points[id]);
  const at = new THREE.Vector3();
  [a, b, c].forEach((p, k) => at.addScaledVector(p, weights[k]));
  const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  return { at, normal };
}

// --- Material ------------------------------------------------------------------------

function photoMaterial(shots: Shot[]) {
  const textures = shots.map(({ image }) => {
    const t = new THREE.CanvasTexture(image);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  return new THREE.ShaderMaterial({
    transparent: true,
    toneMapped: false, // keep the photo's own colours
    uniforms: { front: { value: textures[0] }, left: { value: textures[1] }, right: { value: textures[2] } },
    vertexShader: /* glsl */ `
      attribute vec2 uvFront, uvLeft, uvRight;
      attribute vec3 weights, gainLeft, gainRight;
      attribute float fade;
      varying vec2 vFront, vLeft, vRight;
      varying vec3 vWeights, vGainLeft, vGainRight, vN;
      varying float vFade;
      void main() {
        vFront = uvFront; vLeft = uvLeft; vRight = uvRight;
        vWeights = weights; vGainLeft = gainLeft; vGainRight = gainRight;
        vN = normal; vFade = fade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D front, left, right;
      varying vec2 vFront, vLeft, vRight;
      varying vec3 vWeights, vGainLeft, vGainRight, vN;
      varying float vFade;
      void main() {
        // a short blend: details never line up perfectly, and a long one shows them twice
        vec3 w = pow(vWeights, vec3(5.0));
        w /= w.x + w.y + w.z;
        vec3 color = texture2D(front, vFront).rgb * w.x
          + texture2D(left, vLeft).rgb * vGainLeft * w.y
          + texture2D(right, vRight).rgb * vGainRight * w.z;
        // the photos already hold the real light; a little extra shows the shape
        float light = dot(normalize(vN), normalize(vec3(0.35, 0.45, 1.0)));
        color *= 0.8 + 0.24 * light;
        gl_FragColor = vec4(color, smoothstep(0.0, 1.0, vFade));
        #include <colorspace_fragment>
      }`,
  });
}

// --- Put together --------------------------------------------------------------------

function listLesions(shots: Shot[]): { shot: Shot; lesion: Lesion }[] {
  return SEGMENTS.flatMap((s) => {
    const shot = shots.find((x) => x.segment === s)!;
    return simulateLesions(shot).map((lesion) => ({ shot, lesion }));
  });
}

/** Panel list, in the same order as the spots of `buildUserFace`. */
export function userSpots(shots: Shot[]): SpotInfo[] {
  return listLesions(shots).map(({ shot, lesion }, id) => ({ id, cls: lesion.cls, place: SEGMENT_LABEL[shot.segment] }));
}

export function buildUserFace(unordered: Shot[]): FaceModel {
  const shots = SEGMENTS.map((s) => unordered.find((x) => x.segment === s)!);
  const { views, points } = mergeShape(shots);
  const weights = photoWeights(views, vertexNormals(points));
  const colors = views.map(sampleColors);
  const gains = [1, 2].map((side) => matchColors(colors[0], colors[side], weights, side));

  // per point: 3 x uv, weights, 2 x gain
  let values = points.map((_, i) => [
    ...views.flatMap((v) => [v.points[i].x / v.shot.image.width, 1 + v.points[i].y / v.shot.image.height]),
    ...weights[i].toArray(),
    ...gains[0][i].toArray(),
    ...gains[1][i].toArray(),
  ]);
  let fine = points;
  let triangles = TRIANGLES;
  let rim = new Set<number>();
  for (let i = 0; i < SUBDIVISIONS; i++)
    ({ points: fine, values, triangles, rim } = subdivide(fine, values, triangles));
  const rimPoints = [...rim].map((i) => fine[i]);

  const geometry = new THREE.BufferGeometry().setFromPoints(fine);
  geometry.setIndex(triangles);
  let start = 0;
  const layout = { uvFront: 2, uvLeft: 2, uvRight: 2, weights: 3, gainLeft: 3, gainRight: 3 };
  for (const [name, size] of Object.entries(layout)) {
    const from = start;
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values.flatMap((v) => v.slice(from, from + size)), size));
    start += size;
  }
  const fade = fine.map((p) => Math.min(1, Math.sqrt(Math.min(...rimPoints.map((r) => r.distanceToSquared(p)))) / EDGE_FADE));
  geometry.setAttribute("fade", new THREE.Float32BufferAttribute(fade, 1));
  geometry.computeVertexNormals();

  const spots = listLesions(shots).map(({ shot, lesion }, id): Spot3D => {
    const view = views.find((v) => v.shot === shot)!;
    // a spot always sits inside the segment, so it's on the face; the nose tip is a fallback
    const hit = pixelToFace(view, lesion.x, lesion.y, points) ?? { at: points[1], normal: new THREE.Vector3(0, 0, 1) };
    const radius = lesion.r * view.scale * SPOT_SCALE;
    return { cls: lesion.cls, radius, ...buildLesion(geometry, hit.at, hit.normal, lesion.cls, radius, id) };
  });

  return {
    skin: new THREE.Mesh(geometry, photoMaterial(shots)),
    extras: [],
    spots,
    view: { home: new THREE.Vector3(0, -0.05, 0.25), halfHeight: 1.02, halfWidth: 0.86, maxTurn: 1.15 },
  };
}
