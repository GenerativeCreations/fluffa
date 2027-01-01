// Runs in its own Bun process so the SDK mock cannot leak into other tests.
import assert from "node:assert/strict";
import { mock } from "bun:test";

class Table {
  rows = [];
  handlers = { insert: [], update: [], delete: [] };
  *iter() {
    yield* this.rows;
  }
  onInsert(fn) {
    this.handlers.insert.push(fn);
  }
  onUpdate(fn) {
    this.handlers.update.push(fn);
  }
  onDelete(fn) {
    this.handlers.delete.push(fn);
  }
  insert(row) {
    this.rows.push(row);
    for (const fn of this.handlers.insert)
      fn({}, row);
  }
}
const sessions = [];
const hex = (value) => ({ toHexString: () => value });
let onConnect, onDisconnect;
const calls = [];
const lobbyInputs = [];
let denyLeave = false;
let claimWait = null;
const makeSession = () => {
  const db = Object.fromEntries(["ball", "referee", "player", "game", "game_event", "leaderboard_entry", "cup_run_v1", "training_v1", "match_listing", "roster", "my_match_membership"].map((name) => [name, new Table]));
  const session = {
    db,
    connectionId: hex(`connection-${sessions.length}`),
    subscriptions: [],
    reducers: {
      async setInput(input) {
        lobbyInputs.push(input);
      },
      async joinMatch({ matchId }) {
        calls.push(`join ${matchId}`);
        if (matchId === 3n && claimWait)
          await claimWait;
        const member = db.my_match_membership.rows[0];
        if (member && member.matchId !== matchId)
          throw Error("Leave your current match before joining another");
        db.my_match_membership.rows = [{ matchId }];
      },
      async leaveMatch({ matchId }) {
        calls.push(`leave ${matchId}`);
        if (denyLeave)
          throw Error("leave denied");
        assert.equal(db.my_match_membership.rows[0]?.matchId, matchId);
        db.my_match_membership.rows = [];
      }
    },
    subscriptionBuilder() {
      let applied = () => {}, error = () => {};
      const builder = {
        onApplied(fn) {
          applied = fn;
          return builder;
        },
        onError(fn) {
          error = fn;
          return builder;
        },
        subscribe(queries) {
          const sub = {
            queries,
            apply: () => applied({}),
            fail: () => error({}),
            ended: false,
            isEnded: () => sub.ended,
            unsubscribeThen(fn) {
              sub.ended = true;
              fn();
            }
          };
          session.subscriptions.push(sub);
          return sub;
        }
      };
      return builder;
    },
    disconnect: () => session.lost(),
    lost: onDisconnect,
    connected: () => onConnect(session, hex("mine"), "test-token")
  };
  sessions.push(session);
  return session;
};
mock.module("../../src/module_bindings", () => ({ DbConnection: { builder() {
  const builder = {
    withUri() {
      return builder;
    },
    withDatabaseName() {
      return builder;
    },
    withToken() {
      return builder;
    },
    withCompression() {
      return builder;
    },
    onConnect(fn) {
      onConnect = fn;
      return builder;
    },
    onDisconnect(fn) {
      onDisconnect = fn;
      return builder;
    },
    onConnectError() {
      return builder;
    },
    build: makeSession
  };
  return builder;
} } }));
mock.module("../../src/state/sfx", () => Object.fromEntries(["sfxFoul", "sfxKick", "sfxNearMiss", "sfxRestart", "sfxSuper", "sfxKaboom", "sfxTackle", "sfxHattrick"].map((name) => [name, () => {}])));
const events = new EventTarget;
const storage = new Map;
globalThis.window = Object.assign(events, {
  location: { href: "http://localhost/?match=4", search: "?match=4" },
  localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
  history: { replaceState(_state, _title, url) {
    globalThis.window.location.href = url;
  } }
});
process.env.NEXT_PUBLIC_SPACETIMEDB_URI = "ws://127.0.0.1:3020";
process.env.NEXT_PUBLIC_SPACETIMEDB_MODULE = "fluffa-test";
const net = await import("../../src/net/spacetime");
const { useGameStore } = await import("../../src/state/gameStore");
const { getBuffer } = await import("../../src/state/worldBuffer");
const flush = async () => {
  for (let i = 0;i < 20; i++)
    await Promise.resolve();
};
function populate(session) {
  session.connected();
  for (const matchId of [3n, 4n, 5n])
    session.db.match_listing.insert({ matchId, phase: 0, teamSize: 5, connectedHumans: 1, availableSlots: 9, createdMs: 0n, expiryDeadlineMs: 0n });
  session.db.my_match_membership.rows = [{ matchId: 3n }];
}
async function readyWorld(session) {
  session.subscriptions.find(sub => Array.isArray(sub.queries) && sub.queries.includes("SELECT * FROM my_match_membership")).apply();
  await flush();
  session.subscriptions.at(-1).apply();
  await flush();
}
await net.selectMatch(4n);
const first = net.connect();
populate(first);
assert.equal(await net.joinMatch("QA"), false, "join cannot run before base membership projection is applied");
assert.deepEqual(calls, []);
assert.deepEqual(first.subscriptions.find(sub => Array.isArray(sub.queries)).queries, ["SELECT * FROM match_listing", "SELECT * FROM my_match_membership"]);
const leaderboardSub = first.subscriptions.find(sub => sub.queries === "SELECT * FROM leaderboard_entry");
assert(leaderboardSub);
leaderboardSub.fail();
assert.equal(useGameStore.getState().status, "connected", "optional table absence cannot disconnect a legacy module");
assert.deepEqual(useGameStore.getState().profiles, []);
await readyWorld(first);
assert.deepEqual(calls, [], "opening an invite must never steal an old membership");
assert.equal(useGameStore.getState().worldStatus, "ready");
const worldSub = first.subscriptions.find(sub => Array.isArray(sub.queries) && sub.queries.length === 6);
assert(worldSub.queries.every((q) => q.endsWith(" = 4")), "all rendered world queries remain scoped");
// Semantic editing events use the existing lobby activity path, not a timer.
// Exercise the real net module against the mock SDK while advancing wall time.
const realNow = Date.now;
let lobbyNow = realNow();
Date.now = () => lobbyNow;
try {
  net.noteLobbyActivity();
  assert.equal(lobbyInputs.length, 0, "unjoined editing cannot submit player activity");
  useGameStore.getState().setMyPlayer(42, 0);
  net.noteLobbyActivity();
  await flush();
  assert.deepEqual(lobbyInputs, [{ inX: 0, inZ: 0, sprint: false }], "editing submits neutral lobby input, never movement");
  lobbyNow += 200;
  net.noteLobbyActivity();
  await flush();
  assert.equal(lobbyInputs.length, 1, "pointer/input/click events in one gesture share the existing throttle");
  lobbyNow += 1000;
  net.noteLobbyActivity();
  await flush();
  assert.equal(lobbyInputs.length, 2, "later meaningful edits refresh activity");
  lobbyNow += 31_000;
  await flush();
  assert.equal(lobbyInputs.length, 2, "idle time alone does not synthesize lobby activity");
  useGameStore.setState({ phase: 2 });
  net.noteLobbyActivity();
  assert.equal(lobbyInputs.length, 2, "live play does not treat editor events as lobby activity");
  useGameStore.setState({ phase: 0, status: "disconnected" });
  net.noteLobbyActivity();
  assert.equal(lobbyInputs.length, 2, "disconnected input does not submit activity");
  useGameStore.setState({ status: "connected" });
  useGameStore.getState().clearMyPlayer();
} finally {
  Date.now = realNow;
}
first.db.player.insert({ id: 99n, matchId: 3n });
assert.equal(useGameStore.getState().roster.length, 0, "unexpected other-world row cannot enter roster");
assert.equal(getBuffer("p:99"), undefined, "unexpected other-world row cannot enter motion buffer");
assert.deepEqual(await Promise.all([net.joinMatch("QA"), net.joinMatch("QA")]), [true, true]);
assert.deepEqual(calls, ["join 3", "leave 3", "join 4", "join 4"], "rapid repeated requests serialize and read current membership at execution time");
first.db.my_match_membership.rows = [{ matchId: 3n }];
calls.length = 0;
denyLeave = true;
assert.equal(await net.joinMatch("QA"), false);
assert.deepEqual(calls, ["join 3", "leave 3"]);
assert.equal(first.db.my_match_membership.rows[0].matchId, 3n);
assert.equal(useGameStore.getState().selectedMatchId, "4");
assert.equal(useGameStore.getState().actionError, "leave denied");
denyLeave = false;
calls.length = 0;
let release;
claimWait = new Promise((resolve) => {
  release = resolve;
});
const cancelledJoin = net.joinMatch("QA");
await flush();
assert.deepEqual(calls, ["join 3"]);
const selection = net.selectMatch(5n);
release();
assert.equal(await cancelledJoin, false);
await selection;
first.subscriptions.at(-1).apply();
assert.deepEqual(calls, ["join 3"]);
assert.equal(useGameStore.getState().selectedMatchId, "5");
claimWait = null;
await net.selectMatch(4n);
first.subscriptions.at(-1).apply();
calls.length = 0;
claimWait = new Promise((resolve) => {
  release = resolve;
});
const disconnectedJoin = net.joinMatch("QA");
await flush();
assert.deepEqual(calls, ["join 3"]);
first.lost();
net.retryConnection();
release();
assert.equal(await disconnectedJoin, false);
assert.deepEqual(calls, ["join 3"]);
assert.equal(useGameStore.getState().myPlayerId, null);
console.log("membership net integration: readiness, selected-world isolation, explicit takeover, repeated joins, failed leave, navigation and disconnect passed");
process.exit(0);
