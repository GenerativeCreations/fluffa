import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const shorts = new Map<string, THREE.BufferGeometry>();

/**
 * Two rounded lobes preserve the generic shorts' existing outer bounds and upper-body joint.
 * They are merged because both lobes always share the same pose and kit material.
 */
export function genericShortsGeometry(bodyDepth: number, bodyWidth: number) {
  if (![bodyDepth, bodyWidth].every(Number.isFinite) || bodyDepth <= 0 || bodyWidth <= 0) {
    throw new RangeError("generic shorts dimensions must be finite and positive");
  }
  const key = `${bodyDepth}:${bodyWidth}`;
  let geometry = shorts.get(key);
  if (!geometry) {
    const outerDepth = bodyDepth + .08;
    const outerWidth = bodyWidth + .02;
    const lobeWidth = outerWidth / 2;
    const pieces = [-1, 1].map(side => {
      const piece = new RoundedBoxGeometry(outerDepth, .4, lobeWidth, 1, .11);
      piece.translate(0, .08, side * lobeWidth / 2);
      return piece;
    });
    const merged = mergeGeometries(pieces, false);
    pieces.forEach(piece => piece.dispose());
    if (!merged) throw new Error("generic shorts geometry could not be merged");
    geometry = merged;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    shorts.set(key, geometry);
  }
  return geometry;
}

/** One curved kit-accent band, shared by every generic animal for the module lifetime. */
export const genericCollarGeometry = new THREE.TorusGeometry(.5, .075, 6, 12);
