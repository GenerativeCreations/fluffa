import { describe, expect, test } from "bun:test";
import { danger, listenToBall, newEar, placeSound, voiceSize } from "../client/src/state/sound/matchEar";

/** Drops a ball under gravity with bounces and returns every bounce that is heard. */
function drop(height: number, fps: number, seconds = 3) {
  const ear = newEar(), heard: number[] = [];
  let y = height, speed = 0;
  for (let frame = 0; frame < seconds * fps; frame++) {
    for (let step = 0; step < 10; step++) { speed -= 32 / fps / 10; y += speed / fps / 10; if (y < 0) { y = 0; speed = Math.abs(speed) * .55; } }
    const sound = listenToBall(ear, y, 1000 + frame / fps * 1000);
    if (sound) heard.push(sound.strength);
  }
  return heard;
}

describe("match sound", () => {
  test("each bounce is heard once, quieter every time, at any frame rate", () => {
    for (const fps of [30, 60, 144]) {
      const heard = drop(5, fps);
      expect(heard.length, `${fps} fps`).toBeGreaterThanOrEqual(2);
      expect(heard.length, `${fps} fps`).toBeLessThanOrEqual(5);
      expect(heard[0]).toBeGreaterThan(heard.at(-1)!);
    }
  });
  test("a rolling ball, a repeated frame and a jump after a pause stay silent", () => {
    const ear = newEar();
    for (let ms = 0; ms < 2000; ms += 16) expect(listenToBall(ear, .02 * Math.random(), ms + 1)).toBeNull();
    expect(listenToBall(ear, 3, 1000)).toBeNull();
    expect(listenToBall(ear, 6, 9000)).toBeNull();
    expect(listenToBall(ear, 0, 19000)).toBeNull();
  });
  test("the crowd is calm in midfield and loudest in front of goal, at both ends", () => {
    expect(danger(0, 0, 60)).toBe(0);
    expect(danger(55, 0, 60)).toBe(1);
    expect(danger(-55, 0, 60)).toBe(1);
    expect(danger(55, 40, 60)).toBe(0);
    expect(danger(40, 0, 60)).toBeGreaterThan(danger(30, 0, 60));
  });
  test("sounds come from where the picture shows them", () => {
    expect(placeSound(20, 0, 0, 0, 0).pan).toBeGreaterThan(.5);
    expect(placeSound(20, 0, 0, 0, Math.PI).pan).toBeLessThan(-.5);
    expect(placeSound(0, 0, 0, 0, 0)).toEqual({ pan: 0, near: 1 });
    expect(placeSound(500, 0, 0, 0, 0).near).toBe(0);
  });
  test("bigger builds have deeper voices and unknown ones a middling one", () => {
    expect(voiceSize("tiny")).toBeLessThan(voiceSize("stocky"));
    expect(voiceSize("constructor-of-nothing")).toBeCloseTo(.42);
  });
});
