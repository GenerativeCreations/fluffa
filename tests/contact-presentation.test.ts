import { afterEach, expect, test } from "bun:test";
import { clearAll, getBuffer, pushSnapshot, removeEntity } from "../client/src/state/worldBuffer";
import { createAnimalActionPose, writeAnimalActionPose } from "../client/src/scene/animalActionPose";

afterEach(clearAll);

test("confirmed contact survives movement snapshots without renewing its animation", () => {
  const contact = { actionKind: "header" as const, actionContactAtMs: 1_000 };
  for (const t of [1_000, 1_040, 1_080, 1_360]) {
    pushSnapshot("p:7", { t, x: t / 100, z: 0, facing: 0, ...contact });
  }
  const latest = getBuffer("p:7")!.slice(-1)[0];
  const pose = createAnimalActionPose();
  expect(writeAnimalActionPose(latest.actionKind, 1_000 - latest.actionContactAtMs!, pose)).toBe(true);
  expect(pose.headZ).toBeLessThan(0);
  expect(writeAnimalActionPose(latest.actionKind, 1_360 - latest.actionContactAtMs!, pose)).toBe(false);
  expect(pose.weight).toBe(0);
});

test("athlete removal and world reconnect discard contact state", () => {
  for (const id of [7, 8]) {
    pushSnapshot(`p:${id}`, { t: 1_000, x: 0, z: 0, facing: 0, actionKind: "kick", actionContactAtMs: 1_000 });
  }
  removeEntity("p:7");
  expect(getBuffer("p:7")).toBeUndefined();
  expect(getBuffer("p:8")![0].actionKind).toBe("kick");
  clearAll();
  expect(getBuffer("p:8")).toBeUndefined();
  pushSnapshot("p:8", { t: 2_000, x: 1, z: 0, facing: 0 });
  expect(writeAnimalActionPose(getBuffer("p:8")![0].actionKind, 0, createAnimalActionPose())).toBe(false);
});
