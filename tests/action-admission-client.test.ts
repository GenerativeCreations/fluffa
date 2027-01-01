import { describe, expect, test } from "bun:test";
import { InputState } from "../client/src/state/inputState";

describe("action admission rejection and held client input", () => {
  test("delayed rejection cannot clear a later kick or foul attempt", () => {
    const input = new InputState();
    const firstKick = input.beginKickHold();
    expect(input.endKickHold()).toBe(true);
    const laterKick = input.beginKickHold();
    expect(input.rejectKickHold(firstKick)).toBe(false);
    expect(input.charging).toBe(true);
    expect(input.rejectKickHold(laterKick)).toBe(true);
    expect(input.charging).toBe(false);
    const firstFoul = input.beginFoulHold();
    input.endFoulHold();
    const laterFoul = input.beginFoulHold();
    expect(input.rejectFoulHold(firstFoul)).toBe(false);
    expect(input.fouling).toBe(true);
    expect(input.rejectFoulHold(laterFoul)).toBe(true);
    expect(input.endFoulHold()).toBe(false);
  });
  test("rejected charge preserves movement and the unrelated held action", () => {
    const input = new InputState();
    input.set("keyboard", { x: 1, z: 0, sprint: true });
    input.beginFoulHold();
    const kick = input.beginKickHold();
    expect(input.rejectKickHold(kick)).toBe(true);
    expect(input.fouling).toBe(true);
    expect(input.movement()).toEqual({ x: 1, z: 0, sprint: true });
    expect(input.active()).toBe(true);
    expect(input.endKickHold()).toBe(false); // failed start must not become a tap release
  });
  test("disconnect reset invalidates outstanding attempts before reconnect", () => {
    const input = new InputState();
    const kick = input.beginKickHold();
    const foul = input.beginFoulHold();
    input.reset();
    const newKick = input.beginKickHold();
    const newFoul = input.beginFoulHold();
    expect(input.rejectKickHold(kick)).toBe(false);
    expect(input.rejectFoulHold(foul)).toBe(false);
    expect(input.charging && input.fouling).toBe(true);
    expect(input.rejectKickHold(newKick)).toBe(true);
    expect(input.rejectFoulHold(newFoul)).toBe(true);
    expect(input.active()).toBe(false);
  });
});
