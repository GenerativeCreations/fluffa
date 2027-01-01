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
  update(previous, row) {
    this.rows[this.rows.indexOf(previous)] = row;
    for (const fn of this.handlers.update) fn({}, previous, row);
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
const lobbyInputs = [];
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
const flush = async () => {
  for (let i = 0;i < 20; i++)
    await Promise.resolve();
};
function populate(session) {
  session.connected();
  for (const matchId of [4n])
    session.db.match_listing.insert({ matchId, phase: 0, teamSize: 5, connectedHumans: 1, availableSlots: 9, createdMs: 0n, expiryDeadlineMs: 0n });
}
async function readyWorld(session) {
  session.subscriptions.find(sub => Array.isArray(sub.queries) && sub.queries.includes("SELECT * FROM my_match_membership")).apply();
  await flush();
  session.subscriptions.at(-1).apply();
  await flush();
}

await net.selectMatch(4n);
let session = net.connect();
populate(session);
await readyWorld(session);
function controlledRow(s) {
  return {
    id: 42n, matchId: 4n, controller: hex("mine"), connectionId: s.connectionId,
    team: 0, slot: 1, name: "Admission review", ready: false, goals: 0, chat: false,
    emote: 0, downedUntilMs: 0n, slideUntilMs: 0n, yellow: 0, red: false,
    stamina: 1, dashCdMs: 0n, foulCdMs: 0n, serverTimeMs: BigInt(Date.now()),
    x: 0, z: 0, facing: 0, actionKind: 0, actionContactMs: 0n,
  };
}
session.db.player.insert(controlledRow(session));
useGameStore.setState({ phase: 2 });
assert(net.canControl());
const charge = await import("../../src/state/charge");
const actionCalls = [];
const pending = [];
function installActions(s) {
  s.reducers.startCharge = () => deferred("kick");
  s.reducers.startFoul = () => deferred("foul");
  s.reducers.releaseKick = async () => { actionCalls.push("release kick"); };
  s.reducers.releaseFoul = async () => { actionCalls.push("release foul"); };
  s.reducers.cancelActions = async () => { actionCalls.push("cancel"); };
}
function deferred(kind) {
  actionCalls.push(`start ${kind}`);
  return new Promise((yes, no) => pending.push({ kind, yes, no }));
}
function begin(kind) {
  if (kind === "kick") { charge.beginCharge(); net.startCharge(); }
  else { charge.beginFoulCharge(); net.startFoul(); }
}
function release(kind) {
  if (kind === "kick") { charge.endCharge(); net.releaseKick(); }
  else { charge.endFoulCharge(); net.releaseFoul(); }
}
function fraction(kind) { return kind === "kick" ? charge.chargeFrac() : charge.foulChargeFrac(); }
function deny(attempt) { attempt.no(Error("[fluffa:action-rate-limit] too many intents; retry shortly")); }
function reset() { net.cancelActions(); actionCalls.length = 0; pending.length = 0; }
installActions(session);

for (const kind of ["kick", "foul"]) {
  reset(); begin(kind); release(kind); release(kind);
  assert.deepEqual(actionCalls, [`start ${kind}`, `release ${kind}`], "short taps stay ordered without waiting an RTT; duplicate release is suppressed");
  pending[0].yes(); await flush();
  assert.equal(actionCalls.length, 2, "start acknowledgement must not replay the release");

  reset(); begin(kind); deny(pending[0]); await flush(); release(kind);
  assert.deepEqual(actionCalls, [`start ${kind}`], "a known rejected start never becomes a bare release");
  assert.equal(fraction(kind), 0, "rejection clears the visual charge");

  reset(); begin(kind); release(kind); deny(pending[0]); await flush();
  assert.deepEqual(actionCalls, [`start ${kind}`, `release ${kind}`], "a physical release can precede rejection; server must enforce held-state invariant");

  reset(); begin(kind); const old = pending[0]; release(kind); begin(kind);
  const realNow = Date.now;
  const now = realNow(); Date.now = () => now + 100;
  try {
    deny(old); await flush();
    assert(fraction(kind) > 0, "an old rejection cannot erase a later hold's meter");
  } finally { Date.now = realNow; }
  pending[1].yes(); await flush(); release(kind); release(kind);
  assert.deepEqual(actionCalls, [`start ${kind}`, `release ${kind}`, `start ${kind}`, `release ${kind}`]);

  reset(); begin(kind); const cancelled = pending[0]; net.cancelActions();
  cancelled.yes(); await flush(); release(kind);
  assert.deepEqual(actionCalls, [`start ${kind}`, "cancel"], "late acceptance cannot revive canceled input or release it");
}

reset();
net.sendInput(1, 0, true);
begin("foul"); begin("kick");
deny(pending[1]); await flush();
release("kick");
assert.deepEqual(actionCalls, ["start foul", "start kick"], "kick rejection preserves the other action");
pending[0].yes(); await flush(); release("foul");
assert.deepEqual(actionCalls, ["start foul", "start kick", "release foul"]);
assert.deepEqual(lobbyInputs.at(-1), { inX: 1, inZ: 0, sprint: true }, "charge rejection does not clear movement");

reset(); begin("kick"); begin("foul");
const beforeTakeover = [...pending];
const oldRow = session.db.player.rows.find(row => row.id === 42n);
session.db.player.update(oldRow, { ...oldRow, connectionId: hex("other-tab") });
assert(!net.canControl());
assert.equal(useGameStore.getState().myPlayerId, null);
for (const p of beforeTakeover) p.yes(); await flush();
release("kick"); release("foul");
assert.deepEqual(actionCalls, ["start kick", "start foul"], "stale ownership cannot release accepted old attempts");

const otherTab = session.db.player.rows.find(row => row.id === 42n);
session.db.player.update(otherTab, controlledRow(session));
reset(); begin("kick"); begin("foul"); const beforeLoss = [...pending];
session.lost();
assert.equal(fraction("kick"), 0); assert.equal(fraction("foul"), 0);
net.retryConnection();
session = sessions.at(-1); populate(session); await readyWorld(session);
session.db.player.insert(controlledRow(session)); useGameStore.setState({ phase: 2 });
installActions(session); actionCalls.length = 0; pending.length = 0;
begin("kick"); begin("foul");
for (const p of beforeLoss) deny(p); await flush();
for (const p of pending) p.yes(); await flush();
release("kick"); release("foul");
assert.deepEqual(actionCalls, ["start kick", "start foul", "release kick", "release foul"], "old connection rejection cannot disable fresh gestures");
// Control moves to the receiver as a pass is kicked. Word of it can arrive after the next kick has begun.
function handOver(fromId, toId) {
  const rows = session.db.player.rows, from = rows.find(row => row.id === fromId), to = rows.find(row => row.id === toId);
  const now = [[from, { ...from, controller: undefined, connectionId: undefined }],
    [to, { ...to, controller: hex("mine"), connectionId: session.connectionId }]];
  // The SDK applies every row of a transaction before it reports any of them.
  for (const [old, row] of now) rows[rows.indexOf(old)] = row;
  for (const [old, row] of now) for (const fn of session.db.player.handlers.update) fn({}, old, row);
}
session.db.player.insert({ ...controlledRow(session), id: 43n, slot: 2, controller: undefined, connectionId: undefined });
let passed;
session.reducers.pass = () => new Promise(yes => { passed = yes; });
reset(); net.pass(); begin("kick"); net.pass(); handOver(42n, 43n); passed(); await flush();
assert.equal(useGameStore.getState().myPlayerId, 43);
release("kick");
assert.deepEqual(actionCalls, ["start kick", "release kick"], "a shot begun after the pass belongs to the receiver, even if pass is tapped again");
reset(); begin("kick"); net.pass(); handOver(43n, 42n); passed(); await flush(); release("kick");
assert.deepEqual(actionCalls, ["start kick"], "one begun before it does not");
reset(); net.pass(); passed(); await flush(); begin("kick"); handOver(42n, 43n); release("kick");
assert.deepEqual(actionCalls, ["start kick"], "nor one in play when control moves later for another reason");
console.log("action admission net integration: ordered taps, known/pending rejection, cancel, newer holds, ownership and reconnect passed");
process.exit(0);
