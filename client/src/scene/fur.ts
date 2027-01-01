import * as THREE from "three";
import type { Quality } from "../state/quality";

export const FUR_SHELLS = 9;
/** Layers of fur drawn per tier; phones keep the painted grain without the layers. */
export const SHELLS_FOR: Readonly<Record<Quality, number>> = { high: FUR_SHELLS, medium: 5, low: 0 };

/**
 * Stacks copies of a body part inside one geometry so its fur has real depth and a broken
 * outline without another draw call. Layer 0 is the skin and comes first in the index, and the
 * outer layers follow in order, so a draw range can stop after any layer.
 */
export function layerFur(source: THREE.BufferGeometry, shells = FUR_SHELLS) {
  const geometry = new THREE.BufferGeometry(), vertices = source.getAttribute("position").count;
  for (const name of Object.keys(source.attributes)) {
    const attribute = source.getAttribute(name) as THREE.BufferAttribute, values = attribute.array;
    const stacked = new (values.constructor as Float32ArrayConstructor)(values.length * (shells + 1));
    for (let shell = 0; shell <= shells; shell++) stacked.set(values as Float32Array, shell * values.length);
    geometry.setAttribute(name, new THREE.BufferAttribute(stacked, attribute.itemSize, attribute.normalized));
  }
  const layer = new Float32Array(vertices * (shells + 1));
  for (let shell = 0; shell <= shells; shell++) layer.fill(shell, shell * vertices, (shell + 1) * vertices);
  geometry.setAttribute("furLayer", new THREE.BufferAttribute(layer, 1));
  const corners = source.index?.count ?? vertices, index = new Uint32Array(corners * (shells + 1));
  for (let shell = 0; shell <= shells; shell++) for (let i = 0; i < corners; i++)
    index[shell * corners + i] = (source.index ? source.index.getX(i) : i) + shell * vertices;
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  source.computeBoundingSphere();
  geometry.boundingSphere = source.boundingSphere!.clone();
  return geometry;
}

/** Draws the skin plus `shells` layers. */
export function trimFur(geometry: THREE.BufferGeometry, shells: number) {
  geometry.setDrawRange(0, geometry.index!.count / (FUR_SHELLS + 1) * (shells + 1));
}

/** Past this the shader has already folded every layer away, so they need not be submitted. */
export const FUR_VIEW_DISTANCE = 78;
/** Written by the camera each frame and read by the athlete batch. */
export const furView = { distance: 0 };
export function visibleShells(quality: Quality) {
  if (furView.distance > FUR_VIEW_DISTANCE) return 0;
  // In play an athlete is small on screen, so a few layers already read as fur.
  return furView.distance > 32 ? Math.min(4, SHELLS_FOR[quality]) : SHELLS_FOR[quality];
}
