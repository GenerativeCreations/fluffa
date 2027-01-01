import { describe, expect, test } from "bun:test";
import { ALL_LESSONS, countLearned, learned, LESSONS, lessonKeys, nextLesson, PRACTICE, SCRIMMAGE, trainingFromSearch, withoutTraining } from "../client/src/state/lessons";
import { useBindings } from "../client/src/state/bindings";
import { useGameStore } from "../client/src/state/gameStore";

const server = await Bun.file(new URL("../server/src/training.rs", import.meta.url)).text();

describe("lessons", () => {
  test("the client and the server mean the same lesson by the same bit", () => {
    const bits = [...server.matchAll(/^pub const ([A-Z]+): u32 = 1(?: << (\d+))?;/gm)].map(([, name, shift]) => [Number(shift ?? 0), name.toLowerCase()]);
    expect(bits).toEqual(LESSONS.map(({ id }, at) => [at, id]));
    expect(server).toContain(`pub const N_LESSONS: u8 = ${LESSONS.length};`);
  });
  test("they are taught in order, around whatever is already known", () => {
    expect(nextLesson(0)).toBe(0);
    expect(nextLesson(0b1011)).toBe(2);
    expect(nextLesson(ALL_LESSONS)).toBe(-1);
    expect(countLearned(0b1011)).toBe(3);
    expect(learned(0b1000, 3)).toBe(true);
  });
  test("every lesson says what to press on every device", () => {
    for (const device of ["keyboard", "gamepad", "touch"] as const) for (const { id } of LESSONS) expect(lessonKeys(id, device).length).toBeGreaterThan(0);
  });
  test("they name the keys as the person has set them", () => {
    const before = useBindings.getState();
    expect(lessonKeys("super", "keyboard")).toEqual(["Hold Space"]);
    expect(lessonKeys("spin", "keyboard")[0]).toBe("Hold Space");
    expect(lessonKeys("spin", "keyboard").length).toBe(2);
    useBindings.setState({ keys: { ...before.keys, pass: ["KeyP", null], kick: ["KeyK", null] } });
    expect(lessonKeys("pass", "keyboard")).toEqual(["P"]);
    expect(lessonKeys("super", "keyboard")).toEqual(["Hold K"]);
    useBindings.setState(before, true);
  });
});

test("an address can ask for a mode, but an invitation wins", () => {
  expect(trainingFromSearch("?mode=practice")).toBe(PRACTICE);
  expect(trainingFromSearch("?mode=scrimmage")).toBe(SCRIMMAGE);
  expect(trainingFromSearch("?mode=other")).toBeNull();
  expect(trainingFromSearch("?mode=practice&match=4")).toBeNull();
  expect(withoutTraining("https://x.test/play?mode=practice&a=1")).toBe("https://x.test/play?a=1");
});

test("solo matches stay out of the match list whichever row arrives first", () => {
  const listing = (matchId: string) => ({ matchId, phase: 2, teamSize: 5, connectedHumans: 1, availableSlots: 0, createdMs: 0, expiryDeadlineMs: 0 });
  const solo = (matchId: string) => ({ matchId, owner: "a", mode: PRACTICE, done: 0 }) as const;
  const store = useGameStore.getState();
  store.upsertMatchListing(listing("1")); store.upsertMatchListing(listing("2")); store.setTraining(solo("2"));
  store.setTraining(solo("3")); store.upsertMatchListing(listing("3"));
  expect(useGameStore.getState().matchListings.map(row => row.matchId)).toEqual(["1"]);
  store.removeTraining("2");
  expect(Object.keys(useGameStore.getState().trainings)).toEqual(["3"]);
  store.resetConnection();
});
