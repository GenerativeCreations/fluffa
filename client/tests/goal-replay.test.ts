import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GOAL_SHOW_MS, replay, replayMoment } from "../src/state/replay";
import { clearAll, noteServerClock, pushSnapshot, resetClock } from "../src/state/worldBuffer";
import { sampleEntity, shownSnapshot } from "../src/scene/interpolation";
import { replayShot } from "../src/scene/match/replayShot";
import { pitchGeometry } from "../src/state/pitchGeometry";

afterEach(() => { replay.on = false; clearAll(); resetClock(); });

test("a replay comes after the cheer, runs up to the goal and ends before the restart", () => {
  assert.equal(replayMoment(1000, 10_000, 0), null, "cheer first");
  const shown: number[] = [];
  for (let t = 0; t < GOAL_SHOW_MS; t += 16) { const at = replayMoment(t, 10_000, 0); if (at != null) shown.push(at); }
  assert.ok(shown[0] < 7_600 && shown.at(-1)! > 10_000, "covers the build-up and the ball going in");
  assert.ok(shown.every((at, i) => i === 0 || at > shown[i - 1]), "time only runs forward");
  assert.equal(replayMoment(GOAL_SHOW_MS - 300, 10_000, 0), null, "live again before play restarts");
  assert.equal(replayMoment(3000, 10_000, 9_500), null, "nothing to show to someone who has only just arrived");
});

test("the picture is drawn from the replayed moment, then goes back to now", () => {
  const now = Date.now();
  noteServerClock(now);
  for (let i = 0; i <= 100; i++) pushSnapshot("ball", { t: now - 4000 + i * 40, x: i, z: 0, facing: 0, slideUntilMs: i < 50 ? 1 : 2 });
  assert.ok(sampleEntity("ball")!.x > 95);
  replay.on = true; replay.atMs = now - 3000;
  assert.ok(Math.abs(sampleEntity("ball")!.x - 25) < .01);
  assert.equal(shownSnapshot("ball")!.slideUntilMs, 1, "poses come from the same moment");
  replay.on = false;
  assert.ok(sampleEntity("ball")!.x > 95);
  assert.equal(shownSnapshot("ball")!.slideUntilMs, 2);
});

test("the replay camera stands inside the stadium at the goal that was scored in", () => {
  for (const size of [5, 7, 11] as const) for (const side of [1, -1]) {
    const pitch = pitchGeometry(size), { from } = replayShot(pitch, { x: side * 20, y: 0, z: -4 }, side);
    assert.equal(Math.sign(from.x), side);
    assert.ok(Math.abs(from.x) < pitch.halfX && from.z < pitch.halfZ && from.y > 1);
    assert.ok(Math.hypot(from.x - side * 20, from.z + 4) < 20, "close enough to see who it is");
    const goal = replayShot(pitch, { x: side * pitch.halfX, y: 1, z: 2 }, side).from;
    assert.ok(Math.abs(goal.x) < pitch.halfX && goal.z > 8, "beside the goal, not behind the net, when it goes in");
  }
});
