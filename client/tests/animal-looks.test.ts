import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { ANIMAL_KEYS } from "../src/state/countries";
import { playBeats } from "./animalStage";

const cast = ANIMAL_KEYS.map((key, id) => ({ key, id, num: 5 }));
/** Corners of every drawn part below `part`, measured in the space of `frame`. */
function extent(part: THREE.Object3D, frame: THREE.Object3D) {
  const box = new THREE.Box3(), toFrame = frame.matrixWorld.clone().invert(), corner = new THREE.Box3();
  part.updateWorldMatrix(true, true);
  part.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.computeBoundingBox();
    box.union(corner.copy(mesh.geometry.boundingBox!).applyMatrix4(toFrame.clone().multiply(mesh.matrixWorld)));
  });
  return box;
}

test("no head floats above its collar, and nothing on a head is broken or enormous", { timeout: 60_000 }, async () => {
  const wrong: string[] = [], seen = new Set<number>();
  await playBeats(cast, [{ name: "stand", seconds: .1 }], 30, (_beat, _seconds, i, { head, upper }) => {
    if (seen.has(i)) return;
    seen.add(i);
    const { key } = cast[i];
    // The skull is the first thing in the head; the collar is the one ring among the shirt's parts.
    const skull = extent(head.children[0], upper);
    let collar = -Infinity, neck = false;
    upper.traverse(part => {
      const mesh = part as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry instanceof THREE.TorusGeometry && mesh.parent?.parent === upper && mesh.position.y > 1) collar = extent(mesh, upper).max.y;
    });
    for (const part of upper.children) if ((part as THREE.Mesh).isMesh) neck = true;
    if (!Number.isFinite(collar)) wrong.push(`${key}: no collar found`);
    else if (!neck && skull.min.y > collar) wrong.push(`${key}: ${(skull.min.y - collar).toFixed(2)} above the collar`);
    const whole = extent(head, head);
    if (![...whole.min.toArray(), ...whole.max.toArray()].every(value => Math.abs(value) < 2)) wrong.push(`${key}: head parts reach ${whole.max.toArray()}`);
  });
  assert.equal(seen.size, cast.length);
  assert.deepEqual(wrong, []);
});
