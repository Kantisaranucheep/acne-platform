// Builds one 3D acne lesion as a patch that follows the skin of the head model.

import * as THREE from "three";

import { ACNE, type AcneClass } from "./acne";

// --- Shapes --------------------------------------------------------------------------
// Everything is a profile over t = distance from the centre / radius. Height is in radii.

type Stop = [t: number, color: string, alpha: number];

interface Shape {
  reach: number; // patch size in radii, including the red halo
  roughness: number;
  height: (t: number) => number;
  stops: Stop[];
}

const dome = (t: number, power: number) => (t >= 1 ? 0 : (1 - t * t) ** power);
const bell = (t: number, centre: number, width: number) => Math.exp(-(((t - centre) / width) ** 2));

const SHAPES: Record<AcneClass, Shape> = {
  // pale dome
  closed_comedo: {
    reach: 1.5,
    roughness: 0.45,
    height: (t) => 0.5 * dome(t / 1.05, 1.5),
    stops: [[0, "#fbf0dd", 1], [0.45, "#f6e0c6", 0.95], [0.85, "#e7b598", 0.6], [1.5, "#e0a286", 0]],
  },
  // dark plug inside a raised rim
  open_comedo: {
    reach: 1.7,
    roughness: 0.6,
    height: (t) => 0.32 * bell(t, 0.95, 0.35) + 0.06 * dome(t / 0.6, 1),
    stops: [[0, "#1d120c", 1], [0.5, "#2e1c12", 1], [0.72, "#6b4430", 0.95], [1.05, "#c98f74", 0.7], [1.7, "#d79c81", 0]],
  },
  // red dome
  papule: {
    reach: 1.9,
    roughness: 0.42,
    height: (t) => 0.5 * dome(t / 1.1, 1.6),
    stops: [[0, "#cf4a44", 1], [0.6, "#cc5049", 0.95], [1, "#d2665a", 0.65], [1.9, "#dc8270", 0]],
  },
  // red dome with a pale tip
  pustule: {
    reach: 2,
    roughness: 0.3,
    height: (t) => 0.45 * dome(t / 1.15, 1.4) + 0.2 * dome(t / 0.5, 1.2),
    stops: [[0, "#fff6cf", 1], [0.36, "#fbe9ac", 1], [0.52, "#e58a69", 1], [0.8, "#cb4841", 0.95], [1.15, "#d3645a", 0.6], [2, "#dc8270", 0]],
  },
  // wide, deep, dark red
  nodule: {
    reach: 1.8,
    roughness: 0.45,
    height: (t) => 0.42 * dome(t / 1.3, 2),
    stops: [[0, "#a52f3d", 0.95], [0.5, "#ad3843", 0.9], [1, "#bd5554", 0.6], [1.8, "#d17d70", 0]],
  },
};

const other = new THREE.Color();

/** Writes the colour at t to `out` and returns its alpha. */
function sampleStops(stops: Stop[], t: number, out: THREE.Color): number {
  let i = 1;
  while (i < stops.length - 1 && t > stops[i][0]) i++;
  const [t0, c0, a0] = stops[i - 1];
  const [t1, c1, a1] = stops[i];
  const k = THREE.MathUtils.smoothstep(t, t0, t1);
  out.set(c0).lerp(other.set(c1), k);
  return a0 + (a1 - a0) * k;
}

// --- Skin surface --------------------------------------------------------------------

const MAX_EDGE = 0.09; // longer than any triangle edge of the face

type Surface = (point: THREE.Vector3, outPos: THREE.Vector3, outNormal: THREE.Vector3) => void;

/** Projects points onto the skin along -normal. Only looks at triangles near `centre`. */
function localSurface(head: THREE.BufferGeometry, centre: THREE.Vector3, normal: THREE.Vector3, radius: number): Surface {
  const pos = head.getAttribute("position");
  const nor = head.getAttribute("normal");
  const index = head.index!;
  const v3 = () => new THREE.Vector3();

  const limit = (radius + 0.06) ** 2;
  const near: number[] = [];
  const p = v3();
  for (let i = 0; i < index.count; i += 3)
    if (p.fromBufferAttribute(pos, index.getX(i)).distanceToSquared(centre) < limit) near.push(i);

  const down = normal.clone().negate();
  const ray = new THREE.Ray(v3(), down);
  const [a, b, c, hit, bary, n] = [v3(), v3(), v3(), v3(), v3(), v3()];
  return (point, outPos, outNormal) => {
    ray.origin.copy(point).addScaledVector(down, -0.15);
    let best = Infinity;
    outPos.copy(point);
    outNormal.copy(down).negate();
    for (const i of near) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      a.fromBufferAttribute(pos, ids[0]);
      if (ray.distanceSqToPoint(a) > MAX_EDGE ** 2) continue;
      b.fromBufferAttribute(pos, ids[1]);
      c.fromBufferAttribute(pos, ids[2]);
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d >= best) continue;
      best = d;
      outPos.copy(hit);
      THREE.Triangle.getBarycoord(hit, a, b, c, bary);
      outNormal.set(0, 0, 0);
      ids.forEach((id, k) => outNormal.addScaledVector(n.fromBufferAttribute(nor, id), bary.getComponent(k)));
      outNormal.normalize();
    }
  };
}

interface Patch {
  radius: number;
  from: number;
  to: number;
  rings: number;
  /** Seed for a slightly uneven outline, or null for a true circle */
  wobble: number | null;
  lift: number;
  height: (t: number) => number;
  paint: (t: number, out: THREE.Color) => number;
}

/** A disc or ring on the skin, raised by `height` and coloured by `paint`. */
function skinPatch(surface: Surface, centre: THREE.Vector3, normal: THREE.Vector3, patch: Patch) {
  const SEG = 48;
  const { radius, from, to, rings, wobble, lift, height, paint } = patch;
  const u = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
  const v = normal.clone().cross(u);
  const [flat, p, n, dir] = [0, 0, 0, 0].map(() => new THREE.Vector3());
  const color = new THREE.Color();
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = from + ((to - from) * i) / rings;
    const t0 = Math.max(0, t - 0.01);
    const slope = (height(t + 0.01) - height(t0)) / (t + 0.01 - t0);
    const alpha = paint(t, color);
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const uneven = wobble === null ? 1 : 1 + 0.07 * Math.sin(2 * a + wobble) + 0.05 * Math.sin(3 * a + wobble * 2.3);
      dir.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      surface(flat.copy(centre).addScaledVector(dir, radius * t * uneven), p, n);
      p.addScaledVector(n, height(t) * radius + lift);
      if (t > 0) n.addScaledVector(dir, -slope).normalize();
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      colors.push(color.r, color.g, color.b, alpha);
      if (i < rings && j < SEG) {
        const k = i * (SEG + 1) + j;
        index.push(k, k + SEG + 1, k + 1, k + 1, k + SEG + 1, k + SEG + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(index);
  return g;
}

// --- Lesion --------------------------------------------------------------------------

export interface Lesion3D {
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  bump: THREE.Mesh;
  /** Thin ring in the class colour, so small spots can be found from a distance */
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

export function buildLesion(head: THREE.BufferGeometry, at: THREE.Vector3, facing: THREE.Vector3, cls: AcneClass, radius: number, seed: number): Lesion3D {
  const shape = SHAPES[cls];
  const centre = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const reach = radius * shape.reach * 1.15;
  localSurface(head, at, facing, reach)(at, centre, normal);
  const surface = localSurface(head, centre, normal, reach);

  const bump = new THREE.Mesh(
    skinPatch(surface, centre, normal, {
      radius,
      from: 0,
      to: shape.reach,
      rings: 26,
      wobble: seed * 1.7,
      lift: 0.0015,
      height: shape.height,
      paint: (t, out) => sampleStops(shape.stops, t, out),
    }),
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      roughness: shape.roughness,
      clearcoat: cls === "pustule" ? 0.5 : 0.15,
      clearcoatRoughness: 0.35,
    }),
  );
  bump.renderOrder = 1;

  const ringColor = new THREE.Color(ACNE[cls].color);
  const ring = new THREE.Mesh(
    skinPatch(surface, centre, normal, {
      radius: Math.max(radius * 1.45, 0.045),
      from: 1,
      to: 1.16,
      rings: 2,
      wobble: null,
      lift: 0.006,
      height: () => 0,
      paint: (_, out) => {
        out.copy(ringColor);
        return 1;
      },
    }),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }),
  );
  ring.renderOrder = 2;
  return { centre, normal, bump, ring };
}
