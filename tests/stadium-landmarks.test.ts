import { expect, test } from "bun:test";
import * as THREE from "../client/node_modules/three";
import { createHash } from "node:crypto";
import type { LandmarkKind } from "../client/src/state/stadiums";
import { buildLandmark, LANDMARK_KINDS } from "../client/src/scene/stadium/landmarks";
import { triangleCount } from "../client/src/scene/stadium/geometry";

const required: LandmarkKind[] = ["pyramids", "fuji", "operahouse", "colosseum", "bigben", "matterhorn", "tablemountain", "greatwall", "tajmahal", "moai", "machupicchu", "skyline", "volcano", "windmill", "baobab", "dalahorse"];

test("all planned landmark kits have finite distinct geometry within their allocation", () => {
  const hashes = new Set<string>();
  for (const kind of LANDMARK_KINDS) {
    const geometry = buildLandmark(kind);
    const positions = geometry.getAttribute("position");
    expect(Array.from(positions.array).every(Number.isFinite)).toBe(true);
    expect(geometry.getAttribute("color").count).toBe(positions.count);
    expect(triangleCount(geometry)).toBeGreaterThan(0);
    expect(triangleCount(geometry)).toBeLessThanOrEqual(2500);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeLessThanOrEqual(.01);
    expect(geometry.boundingBox!.max.y).toBeGreaterThan(20);
    const array = positions.array;
    hashes.add(createHash("sha256").update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest("hex"));
    geometry.dispose();
  }
  expect(hashes.size).toBe(LANDMARK_KINDS.length);
  expect(required.every(kind => LANDMARK_KINDS.includes(kind))).toBe(true);
});

test("night skyline changes its windows without rebuilding a different silhouette", () => {
  const day = buildLandmark("skyline"), night = buildLandmark("skyline", true);
  const bytes = (array: ArrayBufferView) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  expect(bytes(day.getAttribute("position").array).equals(bytes(night.getAttribute("position").array))).toBe(true);
  expect(bytes(day.getAttribute("color").array).equals(bytes(night.getAttribute("color").array))).toBe(false);
  day.dispose(); night.dispose();
});


test("Fuji snow faces clear the underlying rock slope instead of z-fighting", () => {
  const geometry = buildLandmark("fuji"), positions = geometry.getAttribute("position"), colors = geometry.getAttribute("color");
  const snow = new THREE.Color("#e5e6dc");
  let checked = 0;
  for (let i = 0; i < positions.count; i++) {
    const r = Math.hypot(positions.getX(i), positions.getZ(i)), y = positions.getY(i);
    if (Math.abs(colors.getX(i) - snow.r) < 1e-5 && r > .01 && y < 63.9) {
      expect(r).toBeGreaterThan(64 - y + .5);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(20);
  geometry.dispose();
});

test("Thai and Norwegian roof silhouettes rise toward their ridge, rather than form inverted valleys", () => {
  for (const [kind, hex, centers] of [["wat", "#b47d61", [0]], ["longhouses", "#777c66", [-24, 17]]] as const) {
    const geometry = buildLandmark(kind), p = geometry.getAttribute("position"), colors = geometry.getAttribute("color");
    const color = new THREE.Color(hex);
    let ridge = -Infinity, eaves = -Infinity;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(colors.getX(i) - color.r) > 1e-5 || Math.abs(colors.getY(i) - color.g) > 1e-5) continue;
      const distance = Math.min(...centers.map(center => Math.abs(p.getX(i) - center)));
      if (distance < 3) ridge = Math.max(ridge, p.getY(i));
      if (distance > (kind === "wat" ? 24 : 13)) eaves = Math.max(eaves, p.getY(i));
    }
    expect(Number.isFinite(ridge), kind).toBe(true);
    expect(Number.isFinite(eaves), kind).toBe(true);
    expect(ridge, kind).toBeGreaterThan(eaves + 5);
    geometry.dispose();
  }
});
