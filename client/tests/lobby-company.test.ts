import assert from "node:assert/strict";
import { test } from "node:test";
import { canReopen, companyIn, lobbyHeadline } from "../src/state/lobbyCompany";

const person = (id: number, name: string, ready = false, isBot = false) => ({ id, name, ready, isBot });

test("computers and I are not company", () => {
  const roster = [person(1, "Ana"), person(2, "CPU 2", true, true), person(3, "Ben")];
  assert.deepEqual(companyIn(roster, 1).map((p) => p.name), ["Ben"]);
  assert.deepEqual(companyIn(roster, null).map((p) => p.name), ["Ana", "Ben"]);
});

test("the lobby always says who is here and what to do next", () => {
  const ben = person(3, "Ben"), ready = person(3, "Ben", true);
  assert.equal(lobbyHeadline([], false, false, false), "Pick a name and take the pitch");
  assert.equal(lobbyHeadline([ben], false, false, false), "Ben is waiting for you");
  assert.equal(lobbyHeadline([person(3, "Player")], false, false, false), "Your friend is waiting for you");
  assert.equal(lobbyHeadline([], true, false, false), "Send your friend the link");
  assert.equal(lobbyHeadline([ben], true, false, false), "Ben is here. Ready up to kick off");
  assert.equal(lobbyHeadline([ready], true, false, false), "Ben is ready. Your turn");
  assert.equal(lobbyHeadline([ben], true, true, false), "Waiting for Ben to ready up");
  assert.equal(lobbyHeadline([ready, person(4, "Cy")], true, false, false), "Ben and 1 more are here. Ready up to kick off");
  assert.equal(lobbyHeadline([ready], true, true, true), "Starting…");
});

test("going back to my own match keeps its link alive, unless it is an empty game playing itself out", () => {
  assert.equal(canReopen(undefined), false);
  assert.equal(canReopen({ phase: 0, connectedHumans: 0 }), true);
  assert.equal(canReopen({ phase: 2, connectedHumans: 1 }), true);
  assert.equal(canReopen({ phase: 2, connectedHumans: 0 }), false);
});
