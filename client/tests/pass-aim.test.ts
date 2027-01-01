import assert from "node:assert/strict";
import { test } from "node:test";
import { laneOpen, passTarget, type PassSpot } from "../src/state/passAim";

const spot = (id: number, team: number, x: number, z: number, extra: Partial<PassSpot> = {}): PassSpot => ({ id, team, x, z, out: false, chat: false, ...extra });
const me = spot(1, 0, 0, 0);

test("the marked team-mate is the one the server would pass to", () => {
  // Same line-up as the server's passes_go_where_the_player_aims test.
  const players = [me, spot(2, 0, 30, 2), spot(3, 0, -8, 0)];
  assert.equal(passTarget(me, 0, players)?.id, 2);
  assert.equal(passTarget(me, Math.PI, players)?.id, 3);
});

test("nobody unavailable is marked, and nobody at all when there is nobody", () => {
  const players = [me, spot(2, 0, 10, 0, { out: true }), spot(4, 0, 12, 0, { chat: true }), spot(5, 0, 20, 3), spot(9, 1, 5, 0)];
  assert.equal(passTarget(me, 0, players)?.id, 5);
  assert.equal(passTarget(me, 0, [me, spot(9, 1, 5, 0)]), null);
});

test("a lane is shut by someone who can reach it, not by someone beyond the receiver", () => {
  const mate = spot(2, 0, 25, 0);
  assert.equal(laneOpen(me, mate, [me, mate, spot(9, 1, 12, 1)]), false);
  assert.equal(laneOpen(me, mate, [me, mate, spot(9, 1, 12, 14)]), true);
  assert.equal(laneOpen(me, mate, [me, mate, spot(9, 1, 27, 0)]), true);
  assert.equal(laneOpen(me, mate, [me, mate, spot(9, 1, 12, 1, { out: true })]), true);
});
