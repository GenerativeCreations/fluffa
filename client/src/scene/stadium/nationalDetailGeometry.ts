import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { GeometryBatch } from "./geometry";

export type DetailGateway = "arcade" | "gable" | "timber" | "canopy" | "lattice" | "pylon" | "terrace" | "truss";
export type DetailForecourt = "wave" | "checker" | "rays" | "weave" | "steps" | "garden" | "quay" | "stone";

export interface NationalDetailProfile {
  gateway: DetailGateway;
  forecourt: DetailForecourt;
  stone: string;
  trim: string;
  accent: string;
  /** Brazil can retain its tighter stadium budget with one cluster; all other profiles default to two. */
  clusters?: 1 | 2;
}

type Point2 = readonly [number, number];
const BASE_Y = .1;
const GATE_Z = 2;
const COURT_Z = -3;

function impossible(value: never): never {
  throw new RangeError(`Unknown national detail style: ${String(value)}`);
}

function extrudedPolygon(points: readonly Point2[], depth: number) {
  const positions: number[] = [];
  const vertex = ([x, y]: Point2, z: number) => [x, y, z] as const;
  for (let i = 1; i < points.length - 1; i++) {
    positions.push(...vertex(points[0], depth / 2), ...vertex(points[i], depth / 2), ...vertex(points[i + 1], depth / 2));
    positions.push(...vertex(points[0], -depth / 2), ...vertex(points[i + 1], -depth / 2), ...vertex(points[i], -depth / 2));
  }
  for (let i = 0; i < points.length; i++) {
    const next = (i + 1) % points.length;
    positions.push(
      ...vertex(points[i], -depth / 2), ...vertex(points[next], -depth / 2), ...vertex(points[next], depth / 2),
      ...vertex(points[i], -depth / 2), ...vertex(points[next], depth / 2), ...vertex(points[i], depth / 2),
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function archCrown(outer: number, inner: number, depth: number, segments = 6) {
  const positions: number[] = [];
  const at = (radius: number, angle: number, z: number) => [Math.cos(angle) * radius, Math.sin(angle) * radius, z] as const;
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  for (let i = 0; i < segments; i++) {
    const a = i / segments * Math.PI, b = (i + 1) / segments * Math.PI;
    quad(at(inner, a, depth / 2), at(outer, a, depth / 2), at(outer, b, depth / 2), at(inner, b, depth / 2));
    quad(at(inner, b, -depth / 2), at(outer, b, -depth / 2), at(outer, a, -depth / 2), at(inner, a, -depth / 2));
    quad(at(outer, a, -depth / 2), at(outer, b, -depth / 2), at(outer, b, depth / 2), at(outer, a, depth / 2));
    quad(at(inner, b, -depth / 2), at(inner, a, -depth / 2), at(inner, a, depth / 2), at(inner, b, depth / 2));
  }
  quad(at(inner, 0, -depth / 2), at(outer, 0, -depth / 2), at(outer, 0, depth / 2), at(inner, 0, depth / 2));
  quad(at(outer, Math.PI, -depth / 2), at(inner, Math.PI, -depth / 2), at(inner, Math.PI, depth / 2), at(outer, Math.PI, depth / 2));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function beam(batch: GeometryBatch, from: Point2, to: Point2, width: number, depth: number, color: string, z = GATE_Z) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  batch.box([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z], [Math.hypot(dx, dy), width, depth], color, [0, 0, Math.atan2(dy, dx)]);
}

function horizontalPolygon(points: readonly Point2[]) {
  const positions: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    // Winding faces upward: local Point2 is [x,z].
    positions.push(points[0][0], 0, points[0][1], points[i + 1][0], 0, points[i + 1][1], points[i][0], 0, points[i][1]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function paving(batch: GeometryBatch, width: number, depth: number, color: string, x = 0, z = COURT_Z, turn = 0, y = BASE_Y) {
  const geometry = new THREE.PlaneGeometry(width, depth);
  // Rotate the local XY plane onto XZ first, then turn it about global Y. Encoding
  // both angles in one XYZ Euler tilts the resulting paving out of the ground.
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(turn);
  batch.add(geometry, color, [x, y, z]);
}

function addGateway(batch: GeometryBatch, profile: NationalDetailProfile) {
  const { gateway, stone, trim, accent } = profile;
  switch (gateway) {
    case "arcade":
      for (const side of [-1, 1]) batch.box([side * 3.4, 1.65, GATE_Z], [1.2, 3.1, 2.2], stone);
      batch.add(archCrown(4, 2.8, 2.2), trim, [0, 3.2, GATE_Z]);
      batch.box([0, 7.05, GATE_Z], [.75, .75, 2.3], accent);
      return;
    case "gable":
      for (const side of [-1, 1]) batch.box([side * 5, 2.7, GATE_Z], [1.2, 5.2, 2.5], stone);
      batch.add(extrudedPolygon([[-6, 0], [6, 0], [0, 2.5]], 2.7), trim, [0, 5.3, GATE_Z]);
      batch.box([0, 6.15, GATE_Z - 1.38], [.5, 1.3, .08], accent);
      return;
    case "timber":
      for (const side of [-1, 1]) {
        batch.box([side * 4.8, 2.8, GATE_Z], [1, 5.4, 1.2], stone);
        batch.box([side * 6.4, 2.2, GATE_Z], [.8, 4.2, 1.2], trim);
        beam(batch, [side * 6.4, 1.1], [side * 4.8, 4.9], .45, 1.35, accent);
      }
      batch.box([0, 5.7, GATE_Z], [11.2, .7, 1.4], trim);
      return;
    case "canopy":
      for (const side of [-1, 1]) batch.box([side * 5, 2.875, GATE_Z], [.75, 5.55, .75], stone);
      beam(batch, [-7, 5.55], [0, 6.25], .45, 3.8, trim);
      beam(batch, [0, 6.25], [7, 5.55], .45, 3.8, accent);
      return;
    case "lattice":
      for (const x of [-5.8, 5.8]) for (const z of [GATE_Z - 1.4, GATE_Z + 1.4]) {
        batch.box([x, 2.85, z], [.65, 5.5, .65], stone);
      }
      for (const z of [GATE_Z - 1.4, GATE_Z + 1.4]) batch.box([0, 5.75, z], [12.4, .45, .45], trim);
      for (const x of [-5.2, -2.6, 0, 2.6, 5.2]) batch.box([x, 5.95, GATE_Z], [.32, .32, 3.6], accent);
      return;
    case "pylon":
      batch.add(extrudedPolygon([[-7, 0], [-4.8, 0], [-4, 7], [-5.4, 7]], 2.5), stone, [0, BASE_Y, GATE_Z]);
      batch.add(extrudedPolygon([[4.8, 0], [7, 0], [5.4, 7], [4, 7]], 2.5), stone, [0, BASE_Y, GATE_Z]);
      batch.box([0, 7.15, GATE_Z], [8.8, .5, 2.7], trim);
      batch.box([0, 7.15, GATE_Z - 1.38], [1.7, .18, .08], accent);
      return;
    case "terrace":
      for (const side of [-1, 1]) {
        batch.box([side * 4.8, 2.85, GATE_Z], [1.4, 5.5, 2.3], stone);
        batch.box([side * 6.05, 2.1, GATE_Z], [1.1, 4, 2.3], trim);
        batch.box([side * 7.1, 1.35, GATE_Z], [1, 2.5, 2.3], stone);
      }
      batch.box([0, 5.85, GATE_Z], [10.3, .7, 2.5], accent);
      return;
    case "truss":
      for (const side of [-1, 1]) batch.box([side * 5, 2.5, GATE_Z], [.8, 4.8, 1], stone);
      batch.box([0, 5.1, GATE_Z], [10.8, .65, 1.2], trim);
      beam(batch, [-5.4, 5.4], [0, 7.5], .45, 1.1, accent);
      beam(batch, [0, 7.5], [5.4, 5.4], .45, 1.1, accent);
      batch.box([0, 6.4, GATE_Z], [.35, 2.1, 1], trim);
      return;
    default:
      impossible(gateway);
  }
}

function waveStrip(centerZ: number) {
  const positions: number[] = [];
  const segments = 6, halfWidth = .22;
  for (let i = 0; i < segments; i++) {
    const x0 = -8 + i / segments * 16, x1 = -8 + (i + 1) / segments * 16;
    const z0 = centerZ + Math.sin(i / segments * Math.PI * 2) * .55;
    const z1 = centerZ + Math.sin((i + 1) / segments * Math.PI * 2) * .55;
    positions.push(
      x0, 0, z0 - halfWidth, x0, 0, z0 + halfWidth, x1, 0, z1 + halfWidth,
      x0, 0, z0 - halfWidth, x1, 0, z1 + halfWidth, x1, 0, z1 - halfWidth,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function addForecourt(batch: GeometryBatch, profile: NationalDetailProfile) {
  const { forecourt, stone, trim, accent } = profile;
  paving(batch, 18, 14, stone);
  switch (forecourt) {
    case "wave":
      for (let i = 0; i < 3; i++) batch.add(waveStrip(-7 + i * 3.6), i === 1 ? accent : trim, [0, BASE_Y + .006, 0]);
      return;
    case "checker":
      for (let row = 0; row < 3; row++) for (let column = 0; column < 4; column++) {
        if ((row + column) % 2 === 0) paving(batch, 4.2, 3.8, (row + column) % 4 ? trim : accent, (column - 1.5) * 4.2, -7 + row * 3.8, 0, BASE_Y + .006);
      }
      return;
    case "rays":
      for (let i = 0; i < 6; i++) {
        const left = -8 + i * 16 / 6, right = -8 + (i + 1) * 16 / 6;
        batch.add(horizontalPolygon([[0, 2.5], [left, -9.5], [right, -9.5]]), i % 2 ? trim : accent, [0, BASE_Y + .006, 0]);
      }
      return;
    case "weave":
      for (const turn of [-.55, .55]) for (const offset of [-4, 0, 4]) {
        paving(batch, 14, .42, turn > 0 ? trim : accent, offset, COURT_Z, turn, BASE_Y + .006);
      }
      return;
    case "steps":
      for (let i = 0; i < 3; i++) batch.box([0, BASE_Y + .06 + i * .06, -7 + i * 4], [17.5, .12, 3.7], i === 1 ? accent : trim);
      return;
    case "garden":
      for (const side of [-1, 1]) {
        batch.box([side * 6.1, .5, COURT_Z], [2.6, .8, 7], trim);
        batch.add(new THREE.SphereGeometry(1, 6, 4), accent, [side * 6.1, 1.25, COURT_Z], [1.2, .75, 2.6]);
      }
      return;
    case "quay":
      for (let i = 0; i < 4; i++) paving(batch, 17, .32, i % 2 ? trim : accent, 0, -8 + i * 3.1, 0, BASE_Y + .006);
      for (const side of [-1, 1]) batch.add(new THREE.CylinderGeometry(.35, .45, 1.2, 6), trim, [side * 7.2, .7, 2]);
      return;
    case "stone":
      for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
        if (row === 1 && column === 1) continue;
        const x = (column - 1) * 5.2, z = -7 + row * 4;
        batch.add(horizontalPolygon([[-2.1, -1.45], [1.85, -1.65], [2.2, 1.3], [-1.9, 1.55]]), (row + column) % 2 ? trim : accent, [x, BASE_Y + .006, z]);
      }
      return;
    default:
      impossible(forecourt);
  }
}

function buildCluster(profile: NationalDetailProfile) {
  const batch = new GeometryBatch();
  addForecourt(batch, profile);
  addGateway(batch, profile);
  return batch.finish();
}

/** Two path-framed entrance plazas outside the stands, merged into one vertex-colored opaque geometry. */
export function buildNationalDetails(profile: NationalDetailProfile, path: BowlPath, layout: BowlLayout): THREE.BufferGeometry {
  const clusterCount = profile.clusters ?? 2;
  if (clusterCount !== 1 && clusterCount !== 2) throw new RangeError("national detail clusters must be 1 or 2");
  if (!Number.isFinite(layout.outerRadial) || layout.outerRadial < 0) throw new RangeError("bowl outer radial must be finite and non-negative");
  // Closed bowls use the two accepted near-side diagonal quarters. Open paths remap their
  // span, so .35/.65 select the positive-Z sides and stay clear of the far opening.
  const fractions = clusterCount === 1 ? [.35] : path.closed ? [.15, .35] : [.35, .65];
  const clusters = fractions.map(fraction => {
    const point = path.pointAt(fraction, layout.outerRadial + 16);
    const geometry = buildCluster(profile);
    geometry.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(point.x, 0, point.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(point.tz, -point.tx), 0)),
      new THREE.Vector3(1, 1, 1),
    ));
    return geometry;
  });
  const result = mergeGeometries(clusters, false);
  clusters.forEach(cluster => cluster.dispose());
  if (!result) throw new Error("national detail clusters could not be merged");
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}
