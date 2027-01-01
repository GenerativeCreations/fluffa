import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import * as THREE from "three";
import type { BufferGeometry } from "three";

export type PlushHeadShape =
  | "rounded" | "avian" | "raptor" | "wader"
  | "reptile" | "crocodilian" | "turtle"
  | "fish" | "seal" | "whale";

interface SuperellipsoidHead {
  center: readonly [number, number, number];
  radii: readonly [number, number, number];
  exponent: number;
}

/** Local, pre-profile-scale volumes. The default remains the established rounded box. */
export const PLUSH_HEAD_VOLUMES: Readonly<Record<Exclude<PlushHeadShape, "rounded">, SuperellipsoidHead>> = {
  avian: { center: [-.015, .025, 0], radii: [.405, .43, .40], exponent: 2.15 },
  raptor: { center: [-.025, .025, 0], radii: [.43, .42, .415], exponent: 2.05 },
  wader: { center: [-.035, .025, 0], radii: [.385, .43, .36], exponent: 2 },
  reptile: { center: [-.035, -.035, 0], radii: [.45, .325, .395], exponent: 2.3 },
  crocodilian: { center: [-.035, -.055, 0], radii: [.47, .30, .43], exponent: 2.55 },
  turtle: { center: [-.035, -.025, 0], radii: [.40, .345, .375], exponent: 2.1 },
  fish: { center: [-.04, -.015, 0], radii: [.435, .315, .39], exponent: 2 },
  seal: { center: [-.035, -.015, 0], radii: [.43, .375, .425], exponent: 2 },
  whale: { center: [-.045, .005, 0], radii: [.455, .35, .42], exponent: 2.05 },
};

export const PLUSH_HEAD_SIZE = [0.84, 0.8, 0.88] as const;
export const PLUSH_HEAD_RADIUS = 0.35;

const HALF_X = PLUSH_HEAD_SIZE[0] / 2;
const HALF_Y = PLUSH_HEAD_SIZE[1] / 2;
const HALF_Z = PLUSH_HEAD_SIZE[2] / 2;
const CORE_X = HALF_X - PLUSH_HEAD_RADIUS;
const CORE_Y = HALF_Y - PLUSH_HEAD_RADIUS;
const CORE_Z = HALF_Z - PLUSH_HEAD_RADIUS;

/**
 * Cached geometry for the generic cast. The broad central planes preserve the
 * authored face at x=.42 while the wide edge radius keeps every cheek and crown soft.
 */
export const PLUSH_HEAD_GEOMETRY = new RoundedBoxGeometry(
  PLUSH_HEAD_SIZE[0],
  PLUSH_HEAD_SIZE[1],
  PLUSH_HEAD_SIZE[2],
  6,
  PLUSH_HEAD_RADIUS,
);
PLUSH_HEAD_GEOMETRY.computeBoundingBox();
PLUSH_HEAD_GEOMETRY.computeBoundingSphere();

function signedPower(value: number, power: number) {
  return Math.sign(value) * Math.abs(value) ** power;
}

function superellipsoidGeometry(volume: SuperellipsoidHead) {
  const geometry = new THREE.SphereGeometry(1, 24, 16);
  const position = geometry.getAttribute("position");
  const normals = new Float32Array(position.count * 3);
  const power = 2 / volume.exponent;
  for (let i = 0; i < position.count; i++) {
    const x = volume.center[0] + volume.radii[0] * signedPower(position.getX(i), power);
    const y = volume.center[1] + volume.radii[1] * signedPower(position.getY(i), power);
    const z = volume.center[2] + volume.radii[2] * signedPower(position.getZ(i), power);
    position.setXYZ(i, x, y, z);
    const local = [
      (x - volume.center[0]) / volume.radii[0],
      (y - volume.center[1]) / volume.radii[1],
      (z - volume.center[2]) / volume.radii[2],
    ];
    const gradient = local.map((value, axis) => Math.abs(value) < 1e-6 ? 0
      : Math.sign(value) * Math.abs(value) ** (volume.exponent - 1) / volume.radii[axis]);
    const length = Math.hypot(...gradient);
    normals[i * 3] = gradient[0] / length;
    normals[i * 3 + 1] = gradient[1] / length;
    normals[i * 3 + 2] = gradient[2] / length;
  }
  position.needsUpdate = true;
  geometry.deleteAttribute("uv");
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const HEAD_GEOMETRIES = new Map<PlushHeadShape, THREE.BufferGeometry>([["rounded", PLUSH_HEAD_GEOMETRY]]);
for (const [shape, volume] of Object.entries(PLUSH_HEAD_VOLUMES) as [Exclude<PlushHeadShape, "rounded">, SuperellipsoidHead][]) {
  HEAD_GEOMETRIES.set(shape, superellipsoidGeometry(volume));
}

/** Module-lifetime geometry selected by morphology; callers must not dispose it. */
export function plushHeadGeometry(shape: PlushHeadShape): THREE.BufferGeometry {
  return HEAD_GEOMETRIES.get(shape)!;
}

function axisSurface(shape: PlushHeadShape, axis: 0 | 1 | 2, a: number, b: number): number {
  const volume = PLUSH_HEAD_VOLUMES[shape as Exclude<PlushHeadShape, "rounded">];
  const axisA = axis === 0 ? 1 : 0;
  const axisB = axis === 2 ? 1 : 2;
  const terms = Math.abs((a - volume.center[axisA]) / volume.radii[axisA]) ** volume.exponent
    + Math.abs((b - volume.center[axisB]) / volume.radii[axisB]) ** volume.exponent;
  if (terms > 1 + 1e-12) return Number.NaN;
  return volume.center[axis] + volume.radii[axis] * Math.max(0, 1 - terms) ** (1 / volume.exponent);
}

export function plushHeadSurfaceX(shape: PlushHeadShape, y: number, z: number): number {
  if (shape === "rounded") return headSurfaceX(y, z);
  if (!Number.isFinite(y) || !Number.isFinite(z)) return Number.NaN;
  return axisSurface(shape, 0, y, z);
}

export function plushHeadSurfaceY(shape: PlushHeadShape, x: number, z: number): number {
  if (shape === "rounded") return headSurfaceY(x, z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return Number.NaN;
  return axisSurface(shape, 1, x, z);
}

export function plushHeadSurfaceZ(shape: PlushHeadShape, x: number, y: number): number {
  if (shape === "rounded") return headSurfaceZ(x, y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.NaN;
  return axisSurface(shape, 2, x, y);
}

/** Yaw a front-mounted feature along the local surface tangent at its center. */
export function plushHeadSurfaceYaw(shape: PlushHeadShape, y: number, z: number): number {
  if (shape === "rounded") return 0;
  const step = .002;
  const before = plushHeadSurfaceX(shape, y, z - step);
  const after = plushHeadSurfaceX(shape, y, z + step);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return 0;
  return Math.atan((after - before) / (step * 2));
}

export function plushBrowHalfSpan(shape: PlushHeadShape): number {
  if (shape === "rounded") return .105;
  return .035;
}

/** Signed radial distance proxy with exact sign and zero-surface for every cached head. */
export function plushHeadDistanceForShape(shape: PlushHeadShape, x: number, y: number, z: number): number {
  if (shape === "rounded") return plushHeadDistance(x, y, z);
  const volume = PLUSH_HEAD_VOLUMES[shape];
  const radial = ([x, y, z] as const).reduce((sum, value, axis) =>
    sum + Math.abs((value - volume.center[axis]) / volume.radii[axis]) ** volume.exponent, 0
  ) ** (1 / volume.exponent);
  return (radial - 1) * Math.min(...volume.radii);
}

/** Lowest point of the head, where it meets the collar. */
export function plushHeadFloor(shape: PlushHeadShape): number {
  return shape === "rounded" ? -HALF_Y : PLUSH_HEAD_VOLUMES[shape].center[1] - PLUSH_HEAD_VOLUMES[shape].radii[1];
}

/** Scale old rounded-head authoring coordinates into a shape's safe surface domain. */
export function plushHeadAuthoringScale(shape: PlushHeadShape): readonly [number, number, number] {
  if (shape === "rounded") return [1, 1, 1];
  const volume = PLUSH_HEAD_VOLUMES[shape];
  return [volume.radii[0] / HALF_X * .90, volume.radii[1] / HALF_Y * .90, volume.radii[2] / HALF_Z * .90];
}

export function plushHeadCenter(shape: PlushHeadShape): readonly [number, number, number] {
  return shape === "rounded" ? [0, 0, 0] : PLUSH_HEAD_VOLUMES[shape].center;
}

/** Positive-X surface of the rounded head at a local y/z coordinate. */
export function headSurfaceX(y: number, z: number): number {
  if (!Number.isFinite(y) || !Number.isFinite(z)) return Number.NaN;
  const dy = Math.max(Math.abs(y) - CORE_Y, 0);
  const dz = Math.max(Math.abs(z) - CORE_Z, 0);
  const remaining = PLUSH_HEAD_RADIUS ** 2 - dy ** 2 - dz ** 2;
  return remaining < -1e-12 ? Number.NaN : CORE_X + Math.sqrt(Math.max(0, remaining));
}

/** Top surface used to seat authored ears and crowns into the same rounded volume. */
export function headSurfaceY(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return Number.NaN;
  const dx = Math.max(Math.abs(x) - CORE_X, 0);
  const dz = Math.max(Math.abs(z) - CORE_Z, 0);
  const remaining = PLUSH_HEAD_RADIUS ** 2 - dx ** 2 - dz ** 2;
  return remaining < -1e-12 ? Number.NaN : CORE_Y + Math.sqrt(Math.max(0, remaining));
}

/** Positive-Z surface for species markings visible in profile. */
export function headSurfaceZ(x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.NaN;
  const dx = Math.max(Math.abs(x) - CORE_X, 0);
  const dy = Math.max(Math.abs(y) - CORE_Y, 0);
  const remaining = PLUSH_HEAD_RADIUS ** 2 - dx ** 2 - dy ** 2;
  return remaining < -1e-12 ? Number.NaN : CORE_Z + Math.sqrt(Math.max(0, remaining));
}

/** Signed distance to the shared rounded volume; useful for attachments on any side. */
export function plushHeadDistance(x: number, y: number, z: number): number {
  const dx = Math.abs(x) - CORE_X, dy = Math.abs(y) - CORE_Y, dz = Math.abs(z) - CORE_Z;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0))
    + Math.min(Math.max(dx, dy, dz), 0) - PLUSH_HEAD_RADIUS;
}

/** Expression anchors follow the head, or the frog's raised eye lobes. */
export function plushBrowY(
  eyeY: number,
  raised: boolean,
  eyeBulges: boolean,
  shape: PlushHeadShape = "rounded",
  z = 0,
): number {
  const y = eyeY + (raised ? .23 : .195);
  if (eyeBulges) return Math.min(y, .455);
  if (shape === "rounded") return y;
  if (!Number.isFinite(z)) return Number.NaN;
  // Flattened heads do not have enough forehead above the standard large eyes.
  // Their short brows sit on the upper eye shell like a soft movable eyelid.
  return eyeY + (raised ? .095 : .08);
}

export function plushBrowX(
  y: number,
  z: number,
  eyeBulges: boolean,
  shape: PlushHeadShape = "rounded",
  eyeY = .14,
): number {
  const head = plushHeadSurfaceX(shape, y, z);
  let surface = Number.isFinite(head) ? head : -Infinity;
  if (eyeBulges) {
    // Same ellipsoid and attachment center as PlushHeadFeatures' eye-bulges.
    const remaining = 1 - ((y - .31) / .16) ** 2 - ((Math.abs(z) - .24) / .18) ** 2;
    if (remaining >= 0) surface = Math.max(surface, .24 + .18 * Math.sqrt(remaining));
  }
  if (shape !== "rounded") {
    const eyeCenterX = plushHeadSurfaceX(shape, eyeY, z);
    const remaining = 1 - ((y - eyeY) / (.135 * .91)) ** 2;
    if (Number.isFinite(eyeCenterX) && remaining >= 0) {
      const yaw = plushHeadSurfaceYaw(shape, eyeY, z);
      const radiusX = .135 * .54, radiusZ = .135 * .82;
      const rayRadius = 1 / Math.hypot(Math.cos(yaw) / radiusX, Math.sin(yaw) / radiusZ);
      surface = Math.max(surface, eyeCenterX + rayRadius * Math.sqrt(remaining));
    }
  }
  if (!Number.isFinite(surface)) throw new RangeError("Brow lies outside the plush head and eye lobes");
  return surface + (shape === "rounded" ? .016 : .006);
}

/** Bend geometry authored against a flat +X face onto the rounded head. */
export function projectToPlushHeadFront<T extends BufferGeometry>(geometry: T, authoredFrontX = HALF_X, shape: PlushHeadShape = "rounded"): T {
  const position = geometry.getAttribute("position");
  const scale = plushHeadAuthoringScale(shape);
  const center = shape === "rounded" ? [0, 0, 0] : PLUSH_HEAD_VOLUMES[shape].center;
  for (let i = 0; i < position.count; i++) {
    const y = center[1] + position.getY(i) * scale[1];
    const z = center[2] + position.getZ(i) * scale[2];
    const surface = plushHeadSurfaceX(shape, y, z);
    if (!Number.isFinite(surface)) throw new RangeError("Geometry falls outside the plush head surface");
    position.setXYZ(i, surface + (position.getX(i) - authoredFrontX) * scale[0], y, z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}
