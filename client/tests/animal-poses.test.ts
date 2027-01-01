import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { writeKeeperDive } from "../src/scene/keeperDive";
import { ANIMAL_KEYS } from "../src/state/countries";
import { useGameStore } from "../src/state/gameStore";
import { goalStage } from "../src/scene/match/cameraFollow";
import { playBeats, type Beat } from "./animalStage";

const spin = new THREE.Quaternion(), way = new THREE.Vector3(), at = new THREE.Vector3();
const MATCH: readonly Beat[] = [
  { name: "stand", seconds: .5, enter: () => useGameStore.setState({ phase: 0 }) },
  { name: "run", seconds: 1, speed: 9, spin: 1.5 },
  { name: "kick", seconds: .5, speed: 8, kick: "kick" },
  { name: "header", seconds: .5, speed: 4, kick: "header" },
  { name: "slide", seconds: .7, speed: 9, slide: 420 },
  { name: "jostle", seconds: .6, ballNear: true },
  { name: "down", seconds: 1.3, down: 900 },
  { name: "scorer", seconds: 5, props: { mood: 1, isScorer: true } },
  { name: "team-mate", seconds: 3, props: { mood: 1 } },
  { name: "beaten", seconds: 1, props: { mood: -1 } },
  { name: "emote", seconds: 3, props: { emote: 3 } },
  { name: "half-time", seconds: 2, enter: () => useGameStore.setState({ phase: 4 }) },
  { name: "play", seconds: 1, speed: 7, spin: -2, enter: () => useGameStore.setState({ phase: 0 }) },
];

/** What a neck may do in any pose: the crown stays up and the face stays forward, measured against the chest. */
async function necksHold(cast: readonly { key: string; id: number; num: number }[], fps: number) {
  const wrong = new Set<string>();
  await playBeats(cast, MATCH, fps, (beat, seconds, i, { head, rig }) => {
    const crown = way.set(0, 1, 0).applyQuaternion(head.quaternion).y, face = way.set(1, 0, 0).applyQuaternion(head.quaternion).x;
    if (!(crown > .3 && face > .3)) wrong.add(`${cast[i].key} ${beat.name}`);
    // A head never lands in the grass, whoever somersaults.
    if (!(head.getWorldPosition(at).y > .55 * rig.scale.y)) wrong.add(`${cast[i].key} ${beat.name} in the grass`);
    // Everyone is the right way up again once play resumes.
    if (beat.name === "play" && seconds > .6 && !(way.set(0, 1, 0).applyQuaternion(head.getWorldQuaternion(spin)).y > .6)) wrong.add(`${cast[i].key} still over after the restart`);
  });
  assert.deepEqual([...wrong].slice(0, 12), [], `${wrong.size} at ${fps} frames a second`);
}

// Consecutive ids cover every celebration, gait and waiting stance; the numbers cover keepers and outfielders.
for (const fps of [30, 60, 144, 240]) test(`heads stay on straight through a whole match at ${fps} frames a second`, { timeout: 60_000 }, () =>
  necksHold(Array.from({ length: 14 }, (_, id) => ({ key: ANIMAL_KEYS[id * 15], id, num: id % 11 + 1 })), fps));

test("every animal keeps its head up and out of the grass", { timeout: 120_000 }, () =>
  necksHold(ANIMAL_KEYS.map((key, id) => ({ key, id: id * 7, num: 5 })), 60));

test("a cheering body turns to the camera without whipping round", async () => {
  const before: THREE.Quaternion[] = [], cast = Array.from({ length: 14 }, (_, id) => ({ key: ANIMAL_KEYS[id * 9], id, num: 5 }));
  let fastest = 0;
  await playBeats(cast, [{ name: "stand", seconds: .5 }, { name: "scorer", seconds: 5, props: { mood: 1, isScorer: true } }], 60, (_beat, _seconds, i, { rig }) => {
    if (before[i]) { fastest = Math.max(fastest, before[i].angleTo(rig.quaternion) * 60); before[i].copy(rig.quaternion); } else before[i] = rig.quaternion.clone();
  });
  assert.ok(fastest < 30, `${fastest.toFixed(0)} radians a second`);
});

test("a goal during an emote, and an emote after one, ease across instead of popping", async () => {
  const before: THREE.Quaternion[] = [], cast = Array.from({ length: 14 }, (_, id) => ({ key: ANIMAL_KEYS[id * 9], id, num: 5 }));
  const wave: Beat = { name: "emote", seconds: 1.2, props: { emote: 3 } };
  let worst = 0;
  await playBeats(cast, [wave, { name: "scorer", seconds: 1.2, props: { emote: 3, mood: 1, isScorer: true } }, { ...wave, name: "again" }, { name: "team-mate", seconds: .5, props: { emote: 3, mood: 1 } }], 60, (beat, seconds, i, { upper }) => {
    if (before[i] && beat !== wave && seconds < .02) worst = Math.max(worst, before[i].angleTo(upper.quaternion));
    before[i] = upper.quaternion.clone();
  });
  assert.ok(worst < .15, `${worst.toFixed(2)} radians in one frame`);
});

test("the champion faces the trophy shot from its first frame", async () => {
  const cast = Array.from({ length: 7 }, (_, id) => ({ key: ANIMAL_KEYS[id * 9], id, num: 5 })), stage = { ...goalStage };
  let furthest = 0;
  try {
    await playBeats(cast, [{ name: "scorer", seconds: 2, props: { mood: 1, isScorer: true }, enter: () => Object.assign(goalStage, { on: true, final: false, yaw: 0 }) },
      { name: "lift", seconds: .5, props: { mood: 1, isScorer: true, hoist: true }, enter: () => Object.assign(goalStage, { final: true }) }], 60, (beat, _seconds, _i, { rig }) => {
      // The lens looks along -Z from +Z here, so the chest has to point at +Z.
      if (beat.name === "lift") furthest = Math.max(furthest, way.set(1, 0, 0).applyQuaternion(rig.getWorldQuaternion(spin)).angleTo(at.set(0, 0, 1)));
    });
  } finally { Object.assign(goalStage, stage); }
  assert.ok(furthest < .5, `${furthest.toFixed(2)} radians off`);
});

test("a diving keeper's head never hangs upside down, wherever the camera is", () => {
  const turn = new THREE.Quaternion(), place = new THREE.Vector3(), chinUp = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, .9));
  for (let heading = -.6; heading <= .6; heading += .2) for (let lens = -3.2; lens <= 3.2; lens += .1) for (const left of [1, .5, 0]) {
    writeKeeperDive(heading, left, .74, turn, place, lens);
    assert.ok(way.set(0, 1, 0).applyQuaternion(turn.multiply(chinUp)).y > -.35, `heading ${heading} lens ${lens} left ${left}`);
  }
});
