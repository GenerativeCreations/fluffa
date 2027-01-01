import * as THREE from "three";
import { pitchGeometry, type PitchGeometry } from "../../state/pitchGeometry";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const TAU = Math.PI * 2;
export const hash = (n: number) => { const f = Math.sin(n * 127.1 + 311.7) * 43758.5453; return f - Math.floor(f); };
export const BOWL = { x: 110, z: 80, rows: 4, rowDepth: 3.1, rise: 2.55, gap: 2.8, base: 1.3, segments: 64 };
export const TIER_WIDTH = BOWL.rows * BOWL.rowDepth;
export const UPPER_START = TIER_WIDTH + BOWL.gap;
export const UPPER_Y = BOWL.base + BOWL.rows * BOWL.rise + BOWL.gap;
export const OUTER = UPPER_START + TIER_WIDTH;
export const TOP = UPPER_Y + BOWL.rows * BOWL.rise;

/**
 * Rounded-rectangle oval shared by every curved bowl. A true ellipse that hugs the touchlines cuts
 * straight across the pitch corners, so the sides are squared off just enough to clear them.
 * `radial` moves outwards along the normal, which keeps rows an even depth all the way round.
 */
export const SQUARENESS = 5;
export function ovalPoint(angle: number, radial = 0): [number, number] {
  const c = Math.cos(angle), s = Math.sin(angle), reach = (Math.abs(c) ** SQUARENESS + Math.abs(s) ** SQUARENESS) ** (-1 / SQUARENESS);
  const nx = Math.sign(c) * Math.abs(c * reach) ** (SQUARENESS - 1) / BOWL.x, nz = Math.sign(s) * Math.abs(s * reach) ** (SQUARENESS - 1) / BOWL.z, length = Math.hypot(nx, nz);
  return [BOWL.x * c * reach + nx / length * radial, BOWL.z * s * reach + nz / length * radial];
}

/** Continuous oval surface from a radial/height cross section; seam explicitly closes. */
export function ellipseProfile(profile: [number, number][], segments = BOWL.segments) {
  const positions: number[] = [];
  const vertex = (radial: number, y: number, i: number) => {
    const angle = (i % segments) / segments * TAU;
    const [x, z] = ovalPoint(angle, radial);
    positions.push(x, y, z);
  };
  for (let p = 0; p < profile.length - 1; p++) {
    for (let i = 0; i < segments; i++) {
      const [ra, ya] = profile[p], [rb, yb] = profile[p + 1];
      vertex(ra, ya, i); vertex(rb, yb, i); vertex(rb, yb, i + 1);
      vertex(ra, ya, i); vertex(rb, yb, i + 1); vertex(ra, ya, i + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Palette-colored geometry batch: one opaque draw call, no per-object materials. */
export class GeometryBatch {
  private pieces: THREE.BufferGeometry[] = [];
  add(geometry: THREE.BufferGeometry, color: string, position: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], rotation: [number, number, number] = [0, 0, 0]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale));
    g.applyMatrix4(matrix);
    g.deleteAttribute("uv");
    const c = new THREE.Color(color), values: number[] = [];
    for (let i = 0; i < g.attributes.position.count; i++) values.push(c.r, c.g, c.b);
    g.setAttribute("color", new THREE.Float32BufferAttribute(values, 3));
    this.pieces.push(g);
  }
  box(position: [number, number, number], scale: [number, number, number], color: string, rotation: [number, number, number] = [0,0,0]) {
    this.add(new THREE.BoxGeometry(1,1,1), color, position, scale, rotation);
  }
  finish() {
    const result = mergeGeometries(this.pieces, false)!;
    for (const piece of this.pieces) piece.dispose();
    result.computeBoundingSphere();
    return result;
  }
}
export function triangleCount(geometry: THREE.BufferGeometry) { return (geometry.index?.count ?? geometry.attributes.position.count) / 3; }

/** The approved Brazil boards: physical height, thickness and palette stay fixed. */
function addPitchBoards(batch: GeometryBatch, pitch: PitchGeometry) {
  for (const sign of [-1, 1]) {
    batch.box([0, .65, sign * (pitch.halfZ + 2)], [pitch.halfX * 2, 1.3, .45], "#eebd30");
    batch.box([sign * (pitch.halfX + 2), .65, 0], [.45, 1.3, pitch.halfZ * 2], "#147150");
  }
}
export function buildPitchBoards(pitch: PitchGeometry = pitchGeometry(11)) {
  const batch = new GeometryBatch();
  addPitchBoards(batch, pitch);
  return batch.finish();
}

// The default preserves the original authored kit for art labs and fixture comparisons.
// The live scene separates movable pitch boards from the fixed stadium shell.
export function buildBowl(includeBoards = true) {
  const batch = new GeometryBatch();
  for (let tier = 0; tier < 2; tier++) {
    const start = tier ? UPPER_START : 0, base = tier ? UPPER_Y : BOWL.base;
    const profile: [number, number][] = [[start, base - .8]];
    for (let row = 0; row < BOWL.rows; row++) {
      profile.push([start + row * BOWL.rowDepth, base + row * BOWL.rise]);
      profile.push([start + (row + 1) * BOWL.rowDepth, base + row * BOWL.rise]);
    }
    profile.push([start + TIER_WIDTH, base + BOWL.rows * BOWL.rise], [start + TIER_WIDTH, .1]);
    batch.add(ellipseProfile(profile), tier ? "#486b45" : "#366741");
  }
  // Sits just proud of the top riser: sharing its plane made the two flicker.
  // Visible concourse shadow separates the steep tiers; cream fascia makes the building legible.
  batch.add(ellipseProfile([[TIER_WIDTH - .14, BOWL.base + BOWL.rows * BOWL.rise - 1.8], [TIER_WIDTH - .14, BOWL.base + BOWL.rows * BOWL.rise - .15]]), "#f1dfac");
  batch.add(ellipseProfile([[OUTER, TOP - 2.5], [OUTER, TOP + .25]]), "#e9ddc3");
  // True halo: closed continuous ribbon with inner and outer lips, not four slabs.
  batch.add(ellipseProfile([[OUTER-6, TOP+4.2],[OUTER+3,TOP+5.4],[OUTER+4,TOP+5.05],[OUTER-6,TOP+3.9],[OUTER-6,TOP+4.2]]), "#f4e8d0");
  batch.add(ellipseProfile([[OUTER+3.1,TOP+4.5],[OUTER+3.1,TOP+5.3]]), "#edbf30");
  // Facade piers and roof supports form a regular architectural rhythm.
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * TAU, [x, z] = ovalPoint(a, OUTER);
    batch.box([x, (TOP+5)/2, z], [1.2,TOP+5,2], "#c7c8ab", [0,-a,0]);
  }
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * TAU, [x, z] = ovalPoint(a, OUTER + 3);
    batch.box([x,TOP+5.9,z], [.12,5.4,.12], "#e8e5cd");
  }
  // Radial plaza/apron, stadium boards, four warm lamp banks.
  batch.add(ellipseProfile([[-2,-.02],[OUTER+10,-.02]]), "#a6a17a");
  if (includeBoards) addPitchBoards(batch, pitchGeometry(11));
  for (const [x,z] of [[98,70],[-98,70],[98,-70],[-98,-70]]) {
    batch.box([x,13,z],[.65,26,.65],"#ced2ba");
    batch.box([x,26,z],[6,2.4,.8],"#fff1b6",[0,x*z>0?-.6:.6,0]);
  }
  return batch.finish();
}
