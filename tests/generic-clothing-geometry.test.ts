import { expect, test } from "bun:test";
import { genericCollarGeometry, genericShortsGeometry } from "../client/src/scene/genericClothingGeometry";

function triangles(geometry: ReturnType<typeof genericShortsGeometry>) {
  return (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
}

test("generic split shorts preserve the old outer bounds and share cached geometry", () => {
  for (const [bodyDepth, bodyWidth] of [[.64, .92], [.78, 1.06], [.54, .82], [.6, .86], [.58, .82]]) {
    const geometry = genericShortsGeometry(bodyDepth, bodyWidth);
    expect(genericShortsGeometry(bodyDepth, bodyWidth)).toBe(geometry);
    expect(triangles(geometry)).toBe(216);
    expect(geometry.boundingBox!.min.x).toBeCloseTo(-(bodyDepth + .08) / 2, 6);
    expect(geometry.boundingBox!.max.x).toBeCloseTo((bodyDepth + .08) / 2, 6);
    expect(geometry.boundingBox!.min.y).toBeCloseTo(-.12, 6);
    expect(geometry.boundingBox!.max.y).toBeCloseTo(.28, 6);
    expect(geometry.boundingBox!.min.z).toBeCloseTo(-(bodyWidth + .02) / 2, 6);
    expect(geometry.boundingBox!.max.z).toBeCloseTo((bodyWidth + .02) / 2, 6);
  }
});

test("generic curved collar has a bounded fixed geometry budget", () => {
  expect(triangles(genericCollarGeometry)).toBe(144);
  expect(Array.from(genericCollarGeometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
});

test("generic clothing rejects dimensions that cannot produce stable shared geometry", () => {
  expect(() => genericShortsGeometry(0, .9)).toThrow(RangeError);
  expect(() => genericShortsGeometry(.6, Number.NaN)).toThrow(RangeError);
});
