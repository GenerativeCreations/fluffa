import type { BowlLayout, BowlPath, BowlPathPoint } from "./bowlGeometry";

export const REGIONAL_BANNER_WIDTH = 35;
export const REGIONAL_BANNER_HEIGHT = 6;
export const REGIONAL_BANNER_CLEARANCE = 0.16;
const SUPPORT_SAMPLES = 128;
const END_EPSILON = 1e-6;

export interface RegionalBannerLayout {
  position: readonly [number, number, number];
  rotationY: number;
  width: number;
  height: number;
  fraction: number;
  radial: number;
  supportY: number;
  sampledRadialRange: readonly [number, number];
  inward: readonly [number, number];
  tangent: readonly [number, number];
}

function edgeCount(path: BowlPath) {
  return path.closed ? path.points.length : path.points.length - 1;
}

/** Exact center of the requested end, including flat rect/open-end plateaus. */
export function centeredBowlEndFraction(path: BowlPath, near: boolean) {
  const targetZ = path.points.reduce(
    (value, point) => near ? Math.max(value, point.z) : Math.min(value, point.z),
    near ? -Infinity : Infinity,
  );
  const edges = edgeCount(path);
  for (let index = 0; index < edges; index++) {
    const a = path.points[index];
    const b = path.points[(index + 1) % path.points.length];
    if (Math.abs(a.z - targetZ) > END_EPSILON || Math.abs(b.z - targetZ) > END_EPSILON) continue;
    if (Math.min(a.x, b.x) > 0 || Math.max(a.x, b.x) < 0) continue;
    const span = b.x - a.x;
    const along = Math.abs(span) <= END_EPSILON ? 0 : -a.x / span;
    const fraction = (index + along) / edges;
    return path.closed && fraction >= 1 ? 0 : fraction;
  }
  return path.points.reduce((best, point) => {
    const pointAtEnd = Math.abs(point.z - targetZ) <= END_EPSILON;
    const bestAtEnd = Math.abs(best.z - targetZ) <= END_EPSILON;
    if (pointAtEnd && (!bestAtEnd || Math.abs(point.x) < Math.abs(best.x))) return point;
    return best;
  }).fraction;
}

function closestRadial(path: BowlPath, x: number, z: number) {
  let closestDistanceSq = Infinity;
  let radial = 0;
  const edges = edgeCount(path);
  for (let index = 0; index < edges; index++) {
    const a = path.points[index];
    const b = path.points[(index + 1) % path.points.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const along = lengthSq <= 1e-12
      ? 0
      : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lengthSq));
    const baseX = a.x + dx * along;
    const baseZ = a.z + dz * along;
    const offsetX = x - baseX;
    const offsetZ = z - baseZ;
    const distanceSq = offsetX * offsetX + offsetZ * offsetZ;
    if (distanceSq >= closestDistanceSq) continue;
    let nx = a.nx + (b.nx - a.nx) * along;
    let nz = a.nz + (b.nz - a.nz) * along;
    const normalLength = Math.hypot(nx, nz);
    nx /= normalLength;
    nz /= normalLength;
    closestDistanceSq = distanceSq;
    radial = offsetX * nx + offsetZ * nz;
  }
  return radial;
}

function treadYAt(layout: BowlLayout, radial: number) {
  const rowDepth = layout.tierDepth / layout.rowsPerTier;
  let support = -Infinity;
  for (const tier of layout.tiers) {
    const offset = radial - tier.radialStart;
    if (offset < -END_EPSILON || offset > layout.tierDepth + END_EPSILON) continue;
    const row = Math.min(layout.rowsPerTier - 1, Math.max(0, Math.floor((offset + END_EPSILON) / rowDepth)));
    support = Math.max(support, tier.rows[row].y);
  }
  return support;
}

function planePoint(anchor: BowlPathPoint, along: number) {
  return [anchor.x + anchor.tx * along, anchor.z + anchor.tz * along] as const;
}

/** Pure placement shared by renderer and visibility tests; the banner geometry remains one two-triangle plane. */
export function layoutRegionalBanner(path: BowlPath, layout: BowlLayout, ultrasEnd: "far" | "near"): RegionalBannerLayout {
  const near = !path.closed || ultrasEnd === "near";
  const fraction = centeredBowlEndFraction(path, near);
  // The back of the lowest tier: high enough to clear the heads, low enough for the match camera to read.
  const radial = layout.tierDepth - 5;
  const anchor = path.pointAt(fraction, radial);
  let supportY = -Infinity;
  let minRadial = Infinity;
  let maxRadial = -Infinity;
  for (let sample = 0; sample <= SUPPORT_SAMPLES; sample++) {
    const along = (sample / SUPPORT_SAMPLES - .5) * REGIONAL_BANNER_WIDTH;
    const [x, z] = planePoint(anchor, along);
    const sampleRadial = closestRadial(path, x, z);
    minRadial = Math.min(minRadial, sampleRadial);
    maxRadial = Math.max(maxRadial, sampleRadial);
    supportY = Math.max(supportY, treadYAt(layout, sampleRadial));
  }
  if (!Number.isFinite(supportY)) throw new Error("Regional banner does not overlap a bowl tier");
  return {
    position: [anchor.x, supportY + REGIONAL_BANNER_CLEARANCE + REGIONAL_BANNER_HEIGHT / 2, anchor.z],
    rotationY: Math.atan2(-anchor.nx, -anchor.nz),
    width: REGIONAL_BANNER_WIDTH,
    height: REGIONAL_BANNER_HEIGHT,
    fraction,
    radial,
    supportY,
    sampledRadialRange: [minRadial, maxRadial],
    inward: [-anchor.nx, -anchor.nz],
    tangent: [anchor.tx, anchor.tz],
  };
}
