import { describe, expect, test } from "bun:test";
import { ANIMAL_ACTION_WINDOW, createAnimalActionPose, createAnimalCelebrationPose, writeAnimalActionPose, writeAnimalCelebrationPose, type AnimalActionKind } from "../client/src/scene/animalActionPose";

const kinds: AnimalActionKind[] = ["kick", "header"];
const fields = ["weight", "upperZ", "headZ", "legLZ", "legRZ", "armLZ", "armRZ"] as const;

describe("confirmed animal contact presentation", () => {
  test("contact is visible at age zero; delayed delivery enters recovery instead of replaying anticipation", () => {
    for (const kind of kinds) {
      const contact = createAnimalActionPose();
      expect(writeAnimalActionPose(kind, 0, contact)).toBe(true);
      expect(contact.weight).toBe(1);
      if (kind === "kick") expect(contact.legLZ).toBeGreaterThan(.8);
      else expect(contact.upperZ + contact.headZ).toBeLessThan(-.3);
      const late = createAnimalActionPose();
      writeAnimalActionPose(kind, 200, late);
      expect(late.weight).toBeGreaterThan(0);
      expect(late.weight).toBeLessThan(1);
      // Receiving the first packet at 200 ms must match continuous playback.
      const playback = createAnimalActionPose();
      for (let age = -90; age <= 200; age++) writeAnimalActionPose(kind, age, playback);
      expect(late).toEqual(playback);
    }
  });

  test("only the known contact's bounded interpolation window shows anticipation", () => {
    const out = createAnimalActionPose();
    for (const kind of kinds) {
      expect(writeAnimalActionPose(kind, -ANIMAL_ACTION_WINDOW.anticipationMs, out)).toBe(false);
      expect(out).toEqual(createAnimalActionPose());
      expect(writeAnimalActionPose(kind, -50, out)).toBe(true);
      expect(out.upperZ).toBeGreaterThan(0); // coil back before moving through contact
      expect(writeAnimalActionPose(kind, -10000, out)).toBe(false);
      expect(out).toEqual(createAnimalActionPose());
    }
  });

  test("stale reconnect contacts, absent kinds and invalid clocks clear every previous pose channel", () => {
    const out = createAnimalActionPose();
    for (const kind of [...kinds, undefined]) {
      for (const age of [NaN, Infinity, -Infinity, -91, 330, 60000]) {
        writeAnimalActionPose("kick", 55, out);
        expect(out.legLZ).toBeGreaterThan(1);
        expect(writeAnimalActionPose(kind, age, out)).toBe(false);
        expect(out).toEqual(createAnimalActionPose());
      }
    }
    writeAnimalActionPose("header", 0, out);
    expect(writeAnimalActionPose(undefined, 0, out)).toBe(false);
    expect(out).toEqual(createAnimalActionPose());
  });

  test("pose curves are bounded and continuous at contact, anticipation and recovery boundaries", () => {
    for (const kind of kinds) {
      let previous = createAnimalActionPose();
      for (let age = -91; age <= 331; age++) {
        const out = createAnimalActionPose();
        writeAnimalActionPose(kind, age, out);
        expect(out.weight).toBeGreaterThanOrEqual(0);
        expect(out.weight).toBeLessThanOrEqual(1);
        for (const field of fields) {
          expect(Number.isFinite(out[field])).toBe(true);
          expect(Math.abs(out[field])).toBeLessThanOrEqual(1.11);
          expect(Math.abs(out[field] - previous[field])).toBeLessThan(.05);
        }
        previous = out;
      }
      expect(previous).toEqual(createAnimalActionPose());
    }
  });

  test("shared +X-forward pivots put a kick forward and a header through the ball without moving the root", () => {
    const out = createAnimalActionPose();
    writeAnimalActionPose("kick", 0, out);
    // Boot starts below the hip. A positive Z rotation moves it forward at every
    // authored leg height, including the short penguin and taller player rigs.
    for (const hip of [.54, .68, .72, .77, .86]) {
      const forward = hip * Math.sin(out.legLZ);
      expect(forward).toBeGreaterThan(hip * .7);
      expect(hip - hip * Math.cos(out.legRZ)).toBeLessThan(.01);
    }
    writeAnimalActionPose("header", 0, out);
    // A head above the torso pivot moves +X when pitching forward (negative Z).
    expect(-Math.sin(out.upperZ + out.headZ)).toBeGreaterThan(.3);
    expect(out.legLZ).toBe(out.legRZ);
    expect(out.armLZ).toBe(out.armRZ);
  });

  test("sampling one player never changes another player's scratch pose", () => {
    const first = createAnimalActionPose();
    const second = createAnimalActionPose();
    writeAnimalActionPose("kick", 55, first);
    const frozen = { ...first };
    writeAnimalActionPose("header", -50, second);
    expect(first).toEqual(frozen);
    expect(second).not.toEqual(first);
    expect(writeAnimalActionPose("kick", 55, second)).toBe(true);
    expect(second).toEqual(frozen);
  });
});

describe("plush celebration layered over locomotion", () => {
  test("disabled states and the complete confirmed-contact window clear a previous cheer", () => {
    const out = createAnimalCelebrationPose();
    for (const [hurt, sliding, contact] of [[true, false, false], [false, true, false], [false, false, true]]) {
      expect(writeAnimalCelebrationPose(3, false, false, false, .25, 0, false, out)).toBe(true);
      expect(out.shoulderOutX).toBeGreaterThan(1);
      expect(writeAnimalCelebrationPose(3, hurt, sliding, contact, .25, 0, false, out)).toBe(false);
      expect(out).toEqual(createAnimalCelebrationPose());
    }
    const contact = createAnimalActionPose();
    for (const kind of kinds) for (const age of [-89, -50, 0, 55, 165, 319]) {
      const acting = writeAnimalActionPose(kind, age, contact);
      expect(acting).toBe(true);
      expect(writeAnimalCelebrationPose(3, false, false, acting, .25, 0, false, out)).toBe(false);
    }
    expect(writeAnimalActionPose("header", 330, contact)).toBe(false);
    expect(writeAnimalCelebrationPose(3, false, false, false, .25, 0, false, out)).toBe(true);
    for (const emote of [0, 1, 2, 4, 5]) {
      expect(writeAnimalCelebrationPose(emote, false, false, false, 0, 0, false, out)).toBe(false);
      expect(out).toEqual(createAnimalCelebrationPose());
    }
  });

  test("all cheer phases spread both limb families outward rather than through the face", () => {
    const out = createAnimalCelebrationPose();
    for (const wide of [false, true]) for (const speed of [0, 3, 6, 18]) {
      for (let milliseconds = 0; milliseconds <= 1000; milliseconds += 25) {
        expect(writeAnimalCelebrationPose(3, false, false, false, milliseconds / 1000, speed, wide, out)).toBe(true);
        for (const baseline of [0, .30]) for (const shoulderZ of [-.245, 0, .245]) {
          // For either side, a limb hanging down from the shoulder moves outward
          // by this signed distance under Three's XYZ Euler order. Include the
          // surviving running Z swing and both hero/procedural X baselines.
          const outwardFraction = Math.cos(shoulderZ) * Math.sin(baseline + out.shoulderOutX);
          expect(outwardFraction).toBeGreaterThan(.6);
          expect(baseline + out.shoulderOutX).toBeLessThan(Math.PI * .8);
        }
        // No extra backwards torso lean overrides the running lean, and the
        // maximum lifted chin stays under five degrees.
        expect(out.upperZ).toBeLessThan(.05);
        expect(out.headZ).toBeLessThan(.0873);
      }
    }
  });

  test("running reduces the cheer and malformed clocks cannot leave a stale pose", () => {
    const idle = createAnimalCelebrationPose(), running = createAnimalCelebrationPose();
    writeAnimalCelebrationPose(3, false, false, false, .25, 0, false, idle);
    writeAnimalCelebrationPose(3, false, false, false, .25, 6, false, running);
    expect(running.shoulderOutX).toBeLessThan(idle.shoulderOutX);
    expect(running.shoulderOutX).toBeGreaterThan(1);
    for (const [time, speed] of [[NaN, 0], [Infinity, 0], [0, NaN], [0, Infinity]]) {
      expect(writeAnimalCelebrationPose(3, false, false, false, time, speed, false, running)).toBe(false);
      expect(running).toEqual(createAnimalCelebrationPose());
    }
  });
});
