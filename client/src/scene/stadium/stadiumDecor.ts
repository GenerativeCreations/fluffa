import { pitchGeometry, type PitchGeometry } from "../../state/pitchGeometry";
import * as THREE from "three";
import type { StadiumSpec } from "../../state/stadiums";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { GeometryBatch, hash } from "./geometry";

export function buildApron(path: BowlPath, layout: BowlLayout) {
  const positions: number[] = [];
  const segments = path.closed ? path.points.length : path.points.length - 1;
  for (let i = 0; i < segments; i++) {
    const a = path.pointAt(i / segments, -2), b = path.pointAt(i / segments, layout.outerRadial + 10);
    const c = path.pointAt((i + 1) / segments, layout.outerRadial + 10), d = path.pointAt((i + 1) / segments, -2);
    for (const p of [a, b, c, a, c, d]) positions.push(p.x, -.1, p.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Palette-colored panels reuse one opaque material across all four touchline boards. */
export function buildBoardTrim(kind: NonNullable<StadiumSpec["bowl"]["boardTrim"]>, home: string, accent: string, pitch: PitchGeometry = pitchGeometry(11)) {
  const batch = new GeometryBatch();
  for (let side = 0; side < 4; side++) {
    const length = side < 2 ? pitch.halfX * 2 : pitch.halfZ * 2;
    const turn = side < 2 ? 0 : Math.PI / 2;
    const center: [number, number, number] = side < 2 ? [0, .9, (side === 0 ? -1 : 1) * (pitch.halfZ + 2)] : [(side === 2 ? -1 : 1) * (pitch.halfX + 2), .9, 0];
    const panel = (x: number, y: number, width: number, height: number, color: string, rotate = 0) => {
      batch.add(new THREE.PlaneGeometry(width, height), color,
        [center[0] + Math.cos(turn) * x, center[1] + y, center[2] - Math.sin(turn) * x], [1, 1, 1], [0, turn, rotate]);
    };
    if (kind === "solid") { panel(0, 0, length, 1.8, home); continue; }
    const count = Math.round(length / 5), width = length / count;
    for (let i = 0; i < count; i++) {
      const x = -length / 2 + (i + .5) * width;
      if (kind === "checker") {
        for (let row = 0; row < 2; row++) panel(x, (row - .5) * .9, width, .9, (i + row) % 2 ? home : accent);
      } else if (kind === "kente") {
        panel(x, 0, width, 1.8, i % 2 ? accent : home);
        panel(x, 0, width * .6, .4, "#edd19b", i % 2 ? .22 : -.22);
        panel(x, 0, width * .24, 1.7, "#765c48");
      } else {
        const shape = new THREE.Shape();
        shape.moveTo(-width * .44, .9); shape.lineTo(width * .44, .9);
        shape.lineTo(width * .44, -.5); shape.lineTo(width * .2, -.9);
        shape.lineTo(0, -.55); shape.lineTo(-width * .2, -.9); shape.lineTo(-width * .44, -.5); shape.closePath();
        const cutout = new THREE.Path(); cutout.moveTo(0, -.15); cutout.lineTo(-width * .13, .15); cutout.lineTo(0, .5); cutout.lineTo(width * .13, .15); cutout.closePath();
        shape.holes.push(cutout);
        batch.add(new THREE.ShapeGeometry(shape), i % 2 ? home : accent,
          [center[0] + Math.cos(turn) * x, center[1], center[2] - Math.sin(turn) * x], [1, 1, 1], [0, turn, 0]);
      }
    }
  }
  return batch.finish();
}

/** Glints are sampled on the actual water triangles, never guessed from a particular nation's bay. */
export function buildWaterGlints(water: THREE.BufferGeometry) {
  const batch = new GeometryBatch();
  const p = water.getAttribute("position"), index = water.index;
  const triangles = (index?.count ?? p.count) / 3;
  for (let i = 0; i < 16; i++) {
    const triangle = Math.min(triangles - 1, Math.floor(hash(i + 701) * triangles));
    const ids = [0, 1, 2].map(j => index ? index.getX(triangle * 3 + j) : triangle * 3 + j);
    let u = hash(i + 702), v = hash(i + 703);
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const x = p.getX(ids[0]) * (1 - u - v) + p.getX(ids[1]) * u + p.getX(ids[2]) * v;
    const z = p.getZ(ids[0]) * (1 - u - v) + p.getZ(ids[1]) * u + p.getZ(ids[2]) * v;
    const edgeDistance = Math.min(...ids.map((a, j) => {
      const b = ids[(j + 1) % 3], dx = p.getX(b) - p.getX(a), dz = p.getZ(b) - p.getZ(a);
      return Math.abs(dx * (z - p.getZ(a)) - dz * (x - p.getX(a))) / Math.hypot(dx, dz);
    }));
    const width = Math.min(2 + hash(i + 709) * 4, edgeDistance * 1.4), height = Math.min(.6, edgeDistance * .4);
    batch.add(new THREE.PlaneGeometry(1, 1), "#e7d7aa", [x, -.115, z], [width, height, 1], [-Math.PI / 2, 0, .2]);
  }
  return batch.finish();
}
