import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { blendSeconds, cadence, createPoseBlend } from "../src/scene/poseBlend";

const DT = 1 / 60;

test("a change of pose eases across instead of snapping, and always arrives", () => {
  const arm = new THREE.Object3D(), blend = createPoseBlend();
  const pose = (z: number, kind: "run" | "slide" | "stand") => { blend.begin(); arm.rotation.set(0, 0, z); arm.position.set(z, 0, 0); blend.finish(kind, DT, [arm]); return arm.position.x; };
  pose(0, "run"); pose(0, "run");
  let last = 0, biggest = 0;
  for (let i = 0; i < 30; i++) { const x = pose(1.4, "stand"); assert.ok(x >= last - 1e-9); biggest = Math.max(biggest, x - last); last = x; }
  assert.ok(biggest < .3, `largest single step ${biggest}`);
  assert.ok(Math.abs(last - 1.4) < 1e-9 && Math.abs(arm.rotation.z - 1.4) < 1e-6);
});

test("an interrupted blend carries on from what is on screen", () => {
  const body = new THREE.Object3D(), blend = createPoseBlend();
  const pose = (x: number, kind: "run" | "down" | "stand") => { blend.begin(); body.position.x = x; blend.finish(kind, DT, [body]); return body.position.x; };
  pose(0, "run");
  let x = 0;
  for (let i = 0; i < 4; i++) x = pose(2, "down");
  assert.ok(x > 0 && x < 2);
  assert.ok(Math.abs(pose(0, "stand") - x) < .1);
});

test("the animation reads back its own pose, never the blend", () => {
  const head = new THREE.Object3D(), blend = createPoseBlend();
  blend.begin(); blend.finish("run", DT, [head]);
  blend.begin(); head.position.x = 1; blend.finish("stand", DT, [head]);
  assert.ok(head.position.x < 1);
  blend.begin();
  assert.equal(head.position.x, 1);
});

test("a still picture is exact and a fresh body starts in its pose", () => {
  const leg = new THREE.Object3D(), blend = createPoseBlend();
  blend.begin(); leg.position.x = 3; blend.finish(null, DT, [leg]); assert.equal(leg.position.x, 3);
  blend.begin(); leg.position.x = 5; blend.finish("cheer", DT, [leg]); assert.equal(leg.position.x, 5);
});

test("lunges are quick, getting up is not, and feet turn over faster at speed", () => {
  assert.ok(blendSeconds("run", "slide") < .1 && blendSeconds("down", "stand") > .3);
  assert.ok(cadence(22) > cadence(12) && cadence(12) > cadence(3));
});
