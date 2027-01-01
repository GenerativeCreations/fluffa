import * as THREE from "three";
import type { BowlShape, FacadeStyle, RoofStyle, StadiumSpec } from "@/state/stadiums";
import { BOWL, ovalPoint, GeometryBatch, TAU, triangleCount } from "./geometry";

const PATH_SEGMENTS = 32;
const ROWS_PER_TIER = BOWL.rows;
const TIER_DEPTH = BOWL.rows * BOWL.rowDepth;

export interface BowlPathPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  fraction: number;
}

export interface BowlPath {
  shape: BowlShape;
  closed: boolean;
  isOpening: boolean;
  sampleSpan: readonly [number, number];
  opening: null | {
    side: "far";
    from: readonly [number, number];
    to: readonly [number, number];
  };
  points: readonly BowlPathPoint[];
  pointAt(fraction: number, radial?: number): BowlPathPoint;
}

export interface BowlTierRow {
  tier: number;
  row: number;
  radial: number;
  y: number;
}

export interface BowlTier {
  index: number;
  radialStart: number;
  baseY: number;
  rise: number;
  rowRise: number;
  rows: readonly BowlTierRow[];
  profile: readonly (readonly [number, number])[];
}

export interface BowlLayout {
  tiers: readonly BowlTier[];
  tierCount: number;
  rowsPerTier: number;
  tierDepth: number;
  tierGap: number;
  rake: number;
  outerRadial: number;
  topY: number;
}

export interface BowlKit {
  path: BowlPath;
  layout: BowlLayout;
  opaque: THREE.BufferGeometry;
  /** One night-only submission containing the roof rim and glass-facade glow. */
  nightEmissive: THREE.BufferGeometry | null;
  metrics: { triangles: number; calls: 1 | 2; architectureDetailTriangles: number };
}

type BowlConfig = StadiumSpec["bowl"];
type FlatPoint = readonly [number, number];

function finiteInRange(label: string, value: number, min: number, max: number) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${label} must be finite and between ${min} and ${max}`);
  }
  return value;
}

function normalize2(x: number, z: number): [number, number] {
  const length = Math.hypot(x, z);
  if (!Number.isFinite(length) || length <= 1e-8) throw new Error("Bowl path contains a degenerate tangent");
  return [x / length, z / length];
}

function polylinePoint(vertices: readonly FlatPoint[], closed: boolean, fraction: number): FlatPoint {
  const edgeCount = closed ? vertices.length : vertices.length - 1;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < edgeCount; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lengths.push(length);
    total += length;
  }
  let remaining = fraction * total;
  for (let i = 0; i < edgeCount; i++) {
    if (remaining <= lengths[i] || i === edgeCount - 1) {
      const a = vertices[i], b = vertices[(i + 1) % vertices.length];
      const t = lengths[i] <= 1e-8 ? 0 : Math.min(1, remaining / lengths[i]);
      return [THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[1], b[1], t)];
    }
    remaining -= lengths[i];
  }
  return vertices[0];
}

function withFrames(shape: BowlShape, positions: readonly FlatPoint[], closed: boolean): BowlPath {
  const count = positions.length;
  const points = positions.map(([x, z], index): BowlPathPoint => {
    const previous = positions[index === 0 ? (closed ? count - 1 : 0) : index - 1];
    const next = positions[index === count - 1 ? (closed ? 0 : count - 1) : index + 1];
    const [tx, tz] = normalize2(next[0] - previous[0], next[1] - previous[1]);
    return { x, z, tx, tz, nx: tz, nz: -tx, fraction: index / (closed ? count : count - 1) };
  });
  const pointAt = (fraction: number, radial = 0): BowlPathPoint => {
    finiteInRange("path fraction", fraction, 0, 1);
    if (!Number.isFinite(radial)) throw new RangeError("radial must be finite");
    if (closed && fraction === 1) fraction = 0;
    const scaled = fraction * (closed ? count : count - 1);
    const index = Math.min(Math.floor(scaled), count - 1);
    const nextIndex = closed ? (index + 1) % count : Math.min(index + 1, count - 1);
    const t = Math.min(1, scaled - index);
    const a = points[index], b = points[nextIndex];
    const [tx, tz] = normalize2(THREE.MathUtils.lerp(a.tx, b.tx, t), THREE.MathUtils.lerp(a.tz, b.tz, t));
    const nx = tz, nz = -tx;
    return {
      x: THREE.MathUtils.lerp(a.x, b.x, t) + nx * radial,
      z: THREE.MathUtils.lerp(a.z, b.z, t) + nz * radial,
      tx, tz, nx, nz, fraction,
    };
  };
  const opening = closed ? null : {
    side: "far" as const,
    from: [points[0].x, points[0].z] as const,
    to: [points[count - 1].x, points[count - 1].z] as const,
  };
  return { shape, closed, isOpening: !closed, sampleSpan: [0, 1], opening, points, pointAt };
}

/** Shared perimeter for stands, roofs, crowd rows, flags, and later facade props. */
export function sampleBowlPath(shape: BowlShape = "oval", segments = PATH_SEGMENTS): BowlPath {
  if (!["oval", "rect", "horseshoe", "openEnd"].includes(shape)) {
    throw new RangeError(`Unknown bowl shape: ${shape}`);
  }
  if (!Number.isInteger(segments) || segments < 16 || segments > 128) {
    throw new RangeError("segments must be an integer between 16 and 128");
  }
  if (shape === "oval") {
    const positions = Array.from({ length: segments }, (_, index) => ovalPoint(index / segments * TAU));
    return withFrames(shape, positions, true);
  }
  if (shape === "horseshoe") {
    const gap = Math.PI / 3;
    const start = -Math.PI / 2 + gap / 2;
    const span = TAU - gap;
    const positions = Array.from({ length: segments + 1 }, (_, index): FlatPoint => {
      return ovalPoint(start + index / segments * span);
    });
    return withFrames(shape, positions, false);
  }

  const halfX = BOWL.x, halfZ = BOWL.z, corner = 12;
  const closedRect: FlatPoint[] = [
    [-halfX + corner, -halfZ], [halfX - corner, -halfZ], [halfX, -halfZ + corner],
    [halfX, halfZ - corner], [halfX - corner, halfZ], [-halfX + corner, halfZ],
    [-halfX, halfZ - corner], [-halfX, -halfZ + corner],
  ];
  if (shape === "rect") {
    const positions = Array.from({ length: segments }, (_, index) => polylinePoint(closedRect, true, index / segments));
    return withFrames(shape, positions, true);
  }
  const openRect: FlatPoint[] = [
    [halfX, -halfZ + corner], [halfX, halfZ - corner], [halfX - corner, halfZ],
    [-halfX + corner, halfZ], [-halfX, halfZ - corner], [-halfX, -halfZ + corner],
  ];
  const positions = Array.from({ length: segments + 1 }, (_, index) => polylinePoint(openRect, false, index / segments));
  return withFrames(shape, positions, false);
}

/** Stable tier/row layout shared with future crowd and rim placement. Invalid controlled specs fail loudly. */
export function layoutBowlTiers(bowl: BowlConfig): BowlLayout {
  const tierCount = bowl.tiers ?? 2;
  if (!Number.isInteger(tierCount) || tierCount < 1 || tierCount > 3) {
    throw new RangeError("bowl.tiers must be an integer between 1 and 3");
  }
  const rake = finiteInRange("bowl.rake", bowl.rake ?? 0.75, 0.35, 1.8);
  const tierGap = finiteInRange("bowl.tierGap", bowl.tierGap ?? BOWL.gap, 0, 10);
  const tierRise = TIER_DEPTH * rake;
  const rowRise = tierRise / ROWS_PER_TIER;
  const tiers: BowlTier[] = [];
  for (let tier = 0; tier < tierCount; tier++) {
    const radialStart = tier * (TIER_DEPTH + tierGap);
    const baseY = BOWL.base + tier * (tierRise + tierGap);
    const rows = Array.from({ length: ROWS_PER_TIER }, (_, row): BowlTierRow => ({
      tier, row,
      radial: radialStart + (row + 0.48) * BOWL.rowDepth,
      y: baseY + row * rowRise,
    }));
    const profile: [number, number][] = [[radialStart, baseY - 0.8]];
    for (let row = 0; row < ROWS_PER_TIER; row++) {
      profile.push([radialStart + row * BOWL.rowDepth, baseY + row * rowRise]);
      profile.push([radialStart + (row + 1) * BOWL.rowDepth, baseY + row * rowRise]);
    }
    profile.push(
      [radialStart + TIER_DEPTH, baseY + tierRise],
      [radialStart + TIER_DEPTH, 0.1],
      [radialStart, 0.1],
      [radialStart, baseY - 0.8],
    );
    tiers.push({ index: tier, radialStart, baseY, rise: tierRise, rowRise, rows, profile });
  }
  return {
    tiers, tierCount, rowsPerTier: ROWS_PER_TIER, tierDepth: TIER_DEPTH, tierGap, rake,
    outerRadial: (tierCount - 1) * (TIER_DEPTH + tierGap) + TIER_DEPTH,
    topY: BOWL.base + (tierCount - 1) * (tierRise + tierGap) + tierRise,
  };
}

function position(point: BowlPathPoint, radial: number, y: number): [number, number, number] {
  return [point.x + point.nx * radial, y, point.z + point.nz * radial];
}

type HeightOffset = (point: BowlPathPoint, profileIndex: number) => number;

function sweepGeometry(
  path: BowlPath,
  profile: readonly (readonly [number, number])[],
  heightOffset?: HeightOffset,
  omittedProfileSegment?: number,
) {
  const positions: number[] = [];
  const edgeCount = path.closed ? path.points.length : path.points.length - 1;
  const push = (point: BowlPathPoint, [radial, y]: readonly [number, number], profileIndex: number) => {
    positions.push(...position(point, radial, y + (heightOffset?.(point, profileIndex) ?? 0)));
  };
  for (let edge = 0; edge < edgeCount; edge++) {
    const a = path.points[edge], b = path.points[(edge + 1) % path.points.length];
    for (let p = 0; p < profile.length - 1; p++) {
      if (p === omittedProfileSegment) continue;
      push(a, profile[p], p); push(b, profile[p + 1], p + 1); push(b, profile[p], p);
      push(a, profile[p], p); push(a, profile[p + 1], p + 1); push(b, profile[p + 1], p + 1);
    }
  }
  const first = profile[0], last = profile[profile.length - 1];
  const closedProfile = profile.length > 2 && first[0] === last[0] && first[1] === last[1];
  if (!path.closed && closedProfile) {
    for (const [point, reverse] of [[path.points[0], true], [path.points[path.points.length - 1], false]] as const) {
      const vertices = profile.slice(0, -1).map(([radial, y], index) => position(point, radial, y + (heightOffset?.(point, index) ?? 0)));
      const center = vertices.reduce((sum, value) => [sum[0] + value[0], sum[1] + value[1], sum[2] + value[2]], [0, 0, 0]);
      center[0] /= vertices.length; center[1] /= vertices.length; center[2] /= vertices.length;
      for (let i = 0; i < vertices.length; i++) {
        const next = vertices[(i + 1) % vertices.length];
        positions.push(...center, ...(reverse ? next : vertices[i]), ...(reverse ? vertices[i] : next));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function shade(color: string, delta: number) {
  return `#${new THREE.Color(color).offsetHSL(0, 0, delta).getHexString()}`;
}

function addSweep(
  batch: GeometryBatch,
  path: BowlPath,
  profile: readonly (readonly [number, number])[],
  color: string,
  heightOffset?: HeightOffset,
  omittedProfileSegment?: number,
) {
  const geometry = sweepGeometry(path, profile, heightOffset, omittedProfileSegment);
  const triangles = triangleCount(geometry);
  batch.add(geometry, color);
  return triangles;
}

function addDetailBox(
  batch: GeometryBatch,
  center: [number, number, number],
  size: [number, number, number],
  color: string,
  rotation: [number, number, number] = [0, 0, 0],
) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const triangles = triangleCount(geometry);
  batch.add(geometry, color, center, size, rotation);
  return triangles;
}

function addDetailCone(
  batch: GeometryBatch,
  center: [number, number, number],
  radius: number,
  height: number,
  color: string,
) {
  const geometry = new THREE.ConeGeometry(radius, height, 6);
  const triangles = triangleCount(geometry);
  batch.add(geometry, color, center);
  return triangles;
}

function addDetailBeam(
  batch: GeometryBatch,
  from: THREE.Vector3,
  to: THREE.Vector3,
  width: number,
  color: string,
) {
  const direction = to.clone().sub(from);
  const length = direction.length();
  const center = from.clone().add(to).multiplyScalar(.5);
  const geometry = new THREE.BoxGeometry(width, width, length);
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    center,
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction.normalize()),
    new THREE.Vector3(1, 1, 1),
  ));
  const triangles = triangleCount(geometry);
  batch.add(geometry, color);
  return triangles;
}

type RadialHeight = readonly [radial: number, y: number];

function roofSurfaceSegments(roof: RoofStyle, outer: number, top: number): readonly (readonly [RadialHeight, RadialHeight])[] {
  switch (roof) {
    case "ring": return [[ [outer - 6, top + 4.2], [outer + 3, top + 5.4] ]];
    case "cantilever": return [[ [outer + 2, top + 2.4], [outer - 8, top + 5.2] ]];
    case "aframe": return [
      [[outer + 2, top + 2], [outer - 3, top + 7]],
      [[outer - 3, top + 7], [outer - 9, top + 2.1]],
    ];
    case "sails": return [
      [[outer + 2, top + 1.8], [outer - .5, top + 4.9]],
      [[outer - .5, top + 4.9], [outer - 4, top + 6.4]],
      [[outer - 4, top + 6.4], [outer - 8.5, top + 3.2]],
    ];
    default: return [];
  }
}

export interface RoofSupportSegment {
  surfaceFrom: RadialHeight;
  surfaceTo: RadialHeight;
  beamFrom: RadialHeight;
  beamTo: RadialHeight;
  normalOffset: number;
}

/** Structural roof beam centerlines offset a fixed distance above the exact canopy surface. */
export function layoutRoofSupportSegments(roof: RoofStyle, outer: number, top: number): readonly RoofSupportSegment[] {
  const normalOffset = .12;
  return roofSurfaceSegments(roof, outer, top).map(([surfaceFrom, surfaceTo]) => {
    const dr = surfaceTo[0] - surfaceFrom[0], dy = surfaceTo[1] - surfaceFrom[1];
    const length = Math.hypot(dr, dy);
    let nr = -dy / length, ny = dr / length;
    if (ny < 0) { nr = -nr; ny = -ny; }
    return {
      surfaceFrom,
      surfaceTo,
      beamFrom: [surfaceFrom[0] + nr * normalOffset, surfaceFrom[1] + ny * normalOffset],
      beamTo: [surfaceTo[0] + nr * normalOffset, surfaceTo[1] + ny * normalOffset],
      normalOffset,
    };
  });
}

export function layoutRoofFinial(roof: RoofStyle, outer: number, top: number) {
  if (roof === "tent") return { radial: outer - 2, baseY: top + 10.7, height: 1.5, radius: .55 };
  if (roof === "pagoda") return { radial: outer - 3.5, baseY: top + 6.12, height: 1.6, radius: .5 };
  return null;
}

function addRoof(batch: GeometryBatch, path: BowlPath, roof: RoofStyle, outer: number, top: number, trim: string) {
  switch (roof) {
    case "none": return;
    case "ring": {
      const [[inner, edge]] = roofSurfaceSegments(roof, outer, top);
      addSweep(batch, path, [inner, edge, [outer + 4, top + 5.05], [outer - 6, top + 3.9], inner], trim);
      return;
    }
    case "cantilever": {
      const [[edge, inner]] = roofSurfaceSegments(roof, outer, top);
      addSweep(batch, path, [edge, inner, [outer - 8, top + 4.75], [outer + 2, top + 1.95], edge], trim);
      return;
    }
    case "tent":
      addSweep(
        batch,
        path,
        [[outer + 2, top + 2], [outer - 2, top + 6.2], [outer - 8, top + 3.6], [outer - 7.5, top + 3.15], [outer - 1.8, top + 5.6], [outer + 2, top + 1.55], [outer + 2, top + 2]],
        trim,
        // Visible scalloped peaks distinguish the tent canopy at the wide gameplay camera.
        point => 4.5 * (0.5 + 0.5 * Math.cos(point.fraction * TAU * 8)),
      );
      return;
    case "aframe": {
      const [outerSlope, innerSlope] = roofSurfaceSegments(roof, outer, top);
      addSweep(batch, path, [outerSlope[0], outerSlope[1], innerSlope[1], [outer - 8.5, top + 1.7], [outer - 3, top + 6.25], [outer + 2, top + 1.55], outerSlope[0]], trim);
      return;
    }
    case "sails": {
      const [outerSlope, middleSlope, innerSlope] = roofSurfaceSegments(roof, outer, top);
      addSweep(batch, path, [outerSlope[0], outerSlope[1], middleSlope[1], innerSlope[1], [outer - 8.5, top + 2.8], [outer - 4, top + 5.95], [outer - .5, top + 4.45], [outer + 2.2, top + 1.45], outerSlope[0]], trim);
      return;
    }
    case "pagoda":
      addSweep(batch, path, [[outer + 3, top + 2.2], [outer - 3, top + 4.4], [outer - 8, top + 2.5], [outer - 7.6, top + 2.05], [outer - 3, top + 3.85], [outer + 3, top + 1.75], [outer + 3, top + 2.2]], trim);
      addSweep(batch, path, [[outer - 0.5, top + 4.6], [outer - 3.5, top + 6.2], [outer - 6.3, top + 4.75], [outer - 6, top + 4.35], [outer - 3.5, top + 5.7], [outer - 0.5, top + 4.2], [outer - 0.5, top + 4.6]], shade(trim, 0.04));
      for (const point of featurePoints(path)) {
        const [x, , z] = position(point, outer + 1.5, top + 3.2);
        batch.box([x, top + 3.2, z], [5.5, 0.45, 1.2], shade(trim, 0.08), [0, -Math.atan2(point.tz, point.tx), -0.28]);
      }
  }
}

/** A low-poly half-ring whose empty center remains a real opening in the facade. */
function archCrownGeometry(radius: number, thickness: number, segments = 6) {
  const positions: number[] = [];
  const inner = radius - thickness;
  for (let segment = 0; segment < segments; segment++) {
    const a0 = segment / segments * Math.PI;
    const a1 = (segment + 1) / segments * Math.PI;
    const outer0 = [Math.cos(a0) * radius, Math.sin(a0) * radius, 0];
    const outer1 = [Math.cos(a1) * radius, Math.sin(a1) * radius, 0];
    const inner0 = [Math.cos(a0) * inner, Math.sin(a0) * inner, 0];
    const inner1 = [Math.cos(a1) * inner, Math.sin(a1) * inner, 0];
    positions.push(...outer0, ...outer1, ...inner1, ...outer0, ...inner1, ...inner0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function featurePoints(path: BowlPath) {
  return [0.125, 0.375, 0.625, 0.875].map(fraction => path.pointAt(fraction));
}

/** Layered facade silhouette detail, kept above every walk-through arch opening. */
function addFacadeDetails(
  batch: GeometryBatch,
  path: BowlPath,
  facade: FacadeStyle,
  outer: number,
  top: number,
  trim: string,
) {
  if (facade === "none") return 0;
  const height = Math.max(6, top);
  let triangles = addSweep(
    batch,
    path,
    [[outer + .15, height], [outer + 1.35, height], [outer + 1.35, height + .55]],
    shade(trim, .08),
  );
  if (facade === "glass") {
    triangles += addSweep(
      batch,
      path,
      [[outer + 1.18, height * .56], [outer + 1.18, height * .7]],
      shade(trim, .12),
    );
    return triangles;
  }
  const points = facade === "adobe"
    ? Array.from({ length: 8 }, (_, index) => path.pointAt((index + .5) / 8))
    : featurePoints(path);
  for (const point of points) {
    const [x, , z] = position(point, outer + 1.42, height + (facade === "adobe" ? .85 : .18));
    const yRotation = -Math.atan2(point.tz, point.tx);
    triangles += addDetailBox(
      batch,
      [x, height + (facade === "adobe" ? .85 : .18), z],
      facade === "adobe" ? [2.3, 1.7, 1.7] : [6.2, .48, 1.55],
      shade(trim, facade === "adobe" ? -.04 : .1),
      [0, yRotation, 0],
    );
  }
  return triangles;
}

/** Four large structural accents read at gameplay distance without tessellating the whole roof. */
function addRoofDetails(
  batch: GeometryBatch,
  path: BowlPath,
  roof: RoofStyle,
  outer: number,
  top: number,
  trim: string,
) {
  if (roof === "none") return 0;
  let triangles = 0;
  const finial = layoutRoofFinial(roof, outer, top);
  for (const point of featurePoints(path)) {
    if (finial) {
      const y = finial.baseY + finial.height / 2;
      const [x, , z] = position(point, finial.radial, y);
      triangles += addDetailCone(batch, [x, y, z], finial.radius, finial.height, shade(trim, .12));
      continue;
    }
    for (const segment of layoutRoofSupportSegments(roof, outer, top)) {
      const [fromX, fromY, fromZ] = position(point, segment.beamFrom[0], segment.beamFrom[1]);
      const [toX, toY, toZ] = position(point, segment.beamTo[0], segment.beamTo[1]);
      triangles += addDetailBeam(
        batch,
        new THREE.Vector3(fromX, fromY, fromZ),
        new THREE.Vector3(toX, toY, toZ),
        .28,
        shade(trim, .12),
      );
    }
  }
  return triangles;
}

function addFacade(
  batch: GeometryBatch,
  nightBatch: GeometryBatch | null,
  path: BowlPath,
  facade: FacadeStyle,
  outer: number,
  top: number,
  material: string,
  trim: string,
) {
  if (facade === "none") return;
  const height = Math.max(6, top);
  if (facade !== "arches") {
    addSweep(batch, path, [[outer + 0.15, 0.1], [outer + 0.15, height]], shade(material, .025));
  } else {
    // A narrow upper band joins the crowns without filling the walk-through openings below.
    addSweep(batch, path, [[outer + 0.15, height - 1.2], [outer + 0.15, height]], shade(material, .025));
  }
  const step = facade === "piers" || facade === "arches" ? 1 : facade === "glass" ? 2 : 4;
  for (let index = 0; index < path.points.length; index += step) {
    const point = path.points[index];
    const [x, , z] = position(point, outer + 0.9, height / 2);
    const yRotation = -Math.atan2(point.tz, point.tx);
    if (facade === "piers") {
      batch.box([x, height / 2, z], [1.1, height, 1.4], trim, [0, yRotation, 0]);
    } else if (facade === "arches") {
      const next = path.points[(index + 1) % path.points.length];
      const spacing = Math.hypot(next.x - point.x, next.z - point.z);
      // The inner crown meets the fascia at height - 1.2. On shallow bowls,
      // shrink the span before sacrificing the walk-through spring height.
      const crownTop = height - .6;
      const radius = Math.min(7, Math.max(2.4, spacing * .42), crownTop - 2.2);
      const springY = crownTop - radius;
      for (const side of [-1, 1]) {
        batch.box(
          [x + point.tx * radius * side, springY / 2, z + point.tz * radius * side],
          [1.05, springY, 1.35],
          trim,
          [0, yRotation, 0],
        );
      }
      batch.add(archCrownGeometry(radius, .6), trim, [x, springY, z], [1, 1, 1], [0, yRotation, 0]);
    } else if (facade === "adobe") {
      batch.box([x, height * 0.38, z], [2.8, height * 0.76, 3.1], trim, [0, yRotation, 0.08]);
    } else if (facade === "glass") {
      batch.box([x, height * 0.52, z], [5.2, height * 0.82, 0.45], shade(trim, 0.08), [0, yRotation, 0]);
      if (nightBatch) {
        const [glowX, , glowZ] = position(point, outer + 1.14, height / 2);
        nightBatch.box(
          [glowX, height * 0.52, glowZ],
          [4.65, height * 0.7, 0.04],
          index % 4 ? "#a9d8e5" : "#e4f4ef",
          [0, yRotation, 0],
        );
      }
    } else {
      batch.box([x, height / 2, z], [0.65, height, 0.75], trim, [0, yRotation, 0]);
      batch.box([x, height / 2, z], [5.4, 0.5, 0.65], shade(trim, 0.05), [0, yRotation, 0.72]);
      batch.box([x, height / 2, z], [5.4, 0.5, 0.65], shade(trim, 0.05), [0, yRotation, -0.72]);
    }
  }
}

function addCorners(batch: GeometryBatch, path: BowlPath, corners: BowlConfig["corners"], outer: number, top: number, trim: string) {
  if (!corners || corners === "none") return;
  for (const point of featurePoints(path)) {
    const [x, , z] = position(point, outer + 4, 0);
    const yRotation = -Math.atan2(point.tz, point.tx);
    if (corners === "towers") {
      batch.add(new THREE.CylinderGeometry(3.1, 3.7, top + 6, 8), shade(trim, -0.08), [x, (top + 6) / 2, z]);
      batch.add(new THREE.ConeGeometry(4.1, 4.5, 8), trim, [x, top + 8.25, z]);
    } else if (corners === "screens") {
      batch.box([x, top + 4.5, z], [13, 7.5, 1.1], "#172430", [0, yRotation, 0]);
      batch.box([x, top + 4.5, z], [14, 8.5, 0.5], trim, [0, yRotation, 0]);
    } else {
      batch.box([x, (top + 11) / 2, z], [0.8, top + 11, 0.8], trim);
      batch.box([x, top + 10, z], [7, 0.8, 0.8], shade(trim, 0.08), [0, yRotation, 0]);
    }
  }
}

/** Parameterized regional bowl. The legacy no-argument `buildBowl()` remains Brazil's exact baseline. */
export function buildBowlKit(bowl: BowlConfig, night = false): BowlKit {
  if (!["none", "ring", "cantilever", "tent", "aframe", "sails", "pagoda"].includes(bowl.roof)) {
    throw new RangeError(`Unknown bowl roof: ${bowl.roof}`);
  }
  if (bowl.shape != null && !["oval", "rect", "horseshoe", "openEnd"].includes(bowl.shape)) {
    throw new RangeError(`Unknown bowl shape: ${bowl.shape}`);
  }
  if (bowl.facade != null && !["none", "arches", "piers", "adobe", "glass", "timber"].includes(bowl.facade)) {
    throw new RangeError(`Unknown bowl facade: ${bowl.facade}`);
  }
  if (bowl.corners != null && !["none", "towers", "screens", "pylons"].includes(bowl.corners)) {
    throw new RangeError(`Unknown bowl corners: ${bowl.corners}`);
  }
  const shape = bowl.shape ?? "oval";
  const path = sampleBowlPath(shape);
  const layout = layoutBowlTiers(bowl);
  const material = bowl.material ?? "#486b45";
  const trim = bowl.trim ?? "#e9ddc3";
  const opaqueBatch = new GeometryBatch();
  const nightBatch = night ? new GeometryBatch() : null;
  for (const tier of layout.tiers) {
    // Arch facades expose the outermost concourse. Keep the seating, underside,
    // inner wall, and open-bowl end caps, but omit its perimeter backing wall.
    const omittedOuterWall = bowl.facade === "arches" && tier.index === layout.tierCount - 1
      ? tier.profile.length - 4
      : undefined;
    addSweep(opaqueBatch, path, tier.profile, shade(material, tier.index * 0.035), undefined, omittedOuterWall);
    if (tier.index < layout.tierCount - 1) {
      addSweep(opaqueBatch, path, [[tier.radialStart + TIER_DEPTH - .14, tier.baseY + tier.rise - 1.4], [tier.radialStart + TIER_DEPTH - .14, tier.baseY + tier.rise - 0.1]], trim);
    }
  }
  addFacade(opaqueBatch, nightBatch, path, bowl.facade ?? "none", layout.outerRadial, layout.topY, material, trim);
  addRoof(opaqueBatch, path, bowl.roof, layout.outerRadial, layout.topY, trim);
  const architectureDetailTriangles = addFacadeDetails(
    opaqueBatch,
    path,
    bowl.facade ?? "none",
    layout.outerRadial,
    layout.topY,
    trim,
  ) + addRoofDetails(opaqueBatch, path, bowl.roof, layout.outerRadial, layout.topY, trim);
  addCorners(opaqueBatch, path, bowl.corners, layout.outerRadial, layout.topY, trim);
  const opaque = opaqueBatch.finish();

  let hasNightEmissive = night && bowl.facade === "glass";
  if (night && bowl.roof !== "none") {
    addSweep(nightBatch!, path, [[layout.outerRadial + 3.8, layout.topY + 5], [layout.outerRadial + 3.8, layout.topY + 5.35]], "#ffe7a5");
    hasNightEmissive = true;
  }
  const nightEmissive = hasNightEmissive ? nightBatch!.finish() : null;
  const triangles = triangleCount(opaque) + (nightEmissive ? triangleCount(nightEmissive) : 0);
  return {
    path,
    layout,
    opaque,
    nightEmissive,
    metrics: { triangles, calls: nightEmissive ? 2 : 1, architectureDetailTriangles },
  };
}
