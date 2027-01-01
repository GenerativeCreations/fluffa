import { afterEach, describe, expect, test } from "bun:test";
import { beginCharge, endCharge, heldShape, shapeCharge } from "../client/src/state/charge";
import { curlPath, liftHeight, type ShotFrom } from "../client/src/state/curl";
import { DEFAULT_KEYS, MOVES, bindKey, boundTo, type Keys } from "../client/src/state/bindings";
import { ShapeKeys } from "../client/src/state/shapeKeys";

/** Press a key the way the game does: look up what it is bound to, then ask whether it shapes the shot. */
const press = (keys: ShapeKeys, code: string, shooting: boolean, bindings: Keys = DEFAULT_KEYS) => {
  const bound = boundTo(bindings, code), move = bound && MOVES[bound.action];
  return keys.down(code, bound && move ? { move, set: bound.set } : null, shooting);
};

describe("shaping a held shot from the keyboard", () => {
  test("the arrows run until a shot is held by somebody running with WASD", () => {
    const keys = new ShapeKeys();
    expect(press(keys, "KeyD", false)).toBeNull();
    expect(press(keys, "KeyW", true)).toBeNull();
    expect(press(keys, "ArrowLeft", true)).toEqual({ side: -1 });
    expect(press(keys, "ArrowRight", true)).toEqual({ side: 1 });
    expect(press(keys, "ArrowUp", true)).toEqual({ lift: true });
    expect(press(keys, "ArrowDown", true)).toEqual({ side: 0, lift: false });
    expect(press(keys, "KeyF", true)).toBeNull();
    expect(press(keys, "constructor", true)).toBeNull();
  });
  test("somebody running with the arrows shapes with WASD", () => {
    const keys = new ShapeKeys();
    press(keys, "ArrowUp", false);
    expect(press(keys, "ArrowRight", true)).toBeNull();
    expect(press(keys, "KeyW", true)).toEqual({ lift: true });
  });
  test("keys somebody has chosen for themselves work the same way", () => {
    let chosen = DEFAULT_KEYS;
    for (const [action, code] of [["up", "KeyI"], ["left", "KeyJ"], ["down", "KeyK"], ["right", "KeyL"]] as const) chosen = bindKey(chosen, action, 0, code).keys;
    const keys = new ShapeKeys();
    expect(press(keys, "KeyJ", false, chosen)).toBeNull();
    expect(press(keys, "KeyL", true, chosen)).toBeNull();
    expect(press(keys, "ArrowLeft", true, chosen)).toEqual({ side: -1 });
  });
  test("a shaping key still down after the shot does not start a run until it is pressed again", () => {
    const keys = new ShapeKeys();
    press(keys, "ArrowUp", true);
    expect(press(keys, "ArrowUp", false)).toEqual({});
    keys.up("ArrowUp");
    expect(press(keys, "ArrowUp", false)).toBeNull();
  });
});

describe("what is on the shot", () => {
  afterEach(endCharge);
  test("spin and lift add up, and nothing is left for the next shot", () => {
    shapeCharge({ lift: true });
    expect(heldShape()).toBeNull();
    beginCharge();
    shapeCharge({ side: 1 }); shapeCharge({ lift: true });
    expect(heldShape()).toEqual({ side: 1, lift: true });
    endCharge(); beginCharge();
    expect(heldShape()).toEqual({ side: 0, lift: false });
  });
});

describe("the line drawn for a lifted shot", () => {
  const path = new Float32Array(112);
  const shot = (depth: number, z: number, team: 0 | 1): ShotFrom => {
    const goalX = team ? -50 : 50, x = goalX - Math.sign(goalX) * depth;
    return { x, z, goalX, facing: Math.atan2(4 - z, goalX - x) };
  };
  test("goes over legs and under the bar at either end, with or without spin", () => {
    for (const team of [0, 1] as const) for (const depth of [10, 22, 34, 46]) for (const spin of [-1, 0, 1]) for (const charge of [0, .5, 1]) {
      const from = shot(depth, 8, team), count = curlPath(from, spin, path), height = liftHeight(from, spin, charge);
      let walked = 0;
      for (let i = 1; i < count; i++) walked += Math.hypot(path[i * 2] - path[i * 2 - 2], path[i * 2 + 1] - path[i * 2 - 1]);
      expect(height(walked)).toBeGreaterThan(.5);
      expect(height(walked)).toBeLessThan(3.6);
      expect(height(walked * .6)).toBeGreaterThan(1.2);
    }
  });
  test("positive spin bends to the kicker's right whichever way they are attacking", () => {
    for (const team of [0, 1] as const) {
      const from = shot(30, 4, team), count = curlPath(from, 1, path), forward = Math.sign(from.goalX);
      const middle = Math.floor(count / 2), straight = path[1] + (path[count * 2 - 1] - path[1]) * middle / (count - 1);
      // Bending right means the middle of the path bulges to the left of the straight line.
      expect((path[middle * 2 + 1] - straight) * forward).toBeLessThan(-.5);
    }
  });
});
