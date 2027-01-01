import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cupRoundName, cupTies, cupVerdict, runInMatch, trophyAtStake, type CupRun } from "../src/state/cup";

const run = (scores: number[], state = 0): CupRun => ({
  identity: "a", matchId: "0", playing: true, nation: 1, level: 0, opponents: [2, 3, 4, 5], scores, state, titles: 0,
});

describe("World Cup run", () => {
  test("shows the road to the final round by round", () => {
    assert.deepEqual(cupTies(run([])).map(tie => tie.status), ["next", "later", "later", "later"]);
    const second = cupTies(run([3, 1]));
    assert.deepEqual(second.map(tie => tie.status), ["won", "next", "later", "later"]);
    assert.deepEqual(second[0].score, [3, 1]);
    assert.deepEqual(cupTies(run([3, 1, 0, 2], 2)).map(tie => tie.status), ["won", "lost", "later", "later"]);
  });
  test("names the round being played and the one just decided", () => {
    assert.equal(cupRoundName(run([]), false), "Round of 16");
    assert.equal(cupRoundName(run([1, 0]), false), "Quarter-final");
    assert.equal(cupRoundName(run([1, 0]), true), "Round of 16");
    assert.equal(cupRoundName(run([1, 0, 1, 0, 1, 0, 2, 0], 1), true), "Final");
  });
  test("the final whistle says what happens next", () => {
    assert.equal(cupVerdict(run([1, 0])), "are through to the quarter-final!");
    assert.equal(cupVerdict(run([1, 0, 0, 1], 2)), "knock you out!");
    assert.equal(cupVerdict(run([1, 0, 1, 0, 1, 0, 1, 0], 1)), "win the World Cup!");
  });
  test("the trophy waits for the final", () => {
    assert.equal(trophyAtStake(null), true, "friendlies always have one");
    assert.equal(trophyAtStake(run([1, 0])), false);
    assert.equal(trophyAtStake(run([1, 0, 0, 1], 2)), false);
    assert.equal(trophyAtStake(run([1, 0, 1, 0, 1, 0, 1, 0], 1)), true);
  });
  test("a friendly never borrows someone else's run", () => {
    const runs = { a: run([]), b: { ...run([]), identity: "b", matchId: "7" } };
    assert.equal(runInMatch(runs, "7", 1)?.identity, "b");
    assert.equal(runInMatch(runs, "7", 0), null);
    assert.equal(runInMatch({ a: { ...run([]), playing: false } }, "0", 1), null);
  });
});
