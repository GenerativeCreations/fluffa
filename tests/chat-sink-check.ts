import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mock } from "bun:test";
import { fake, DbConnection } from "./fixtures/chat-sink-sdk";
import { runChatBridge, runRecoveringChatBridge } from "../services/chat-ingestion/bridge";

mock.module(fileURLToPath(new URL("../client/src/module_bindings/index.ts", import.meta.url)), () => ({ DbConnection }));
const { connectVoteSink } = await import("../services/chat-ingestion/spacetime");
const config = { uri: "ws://127.0.0.1:3001", database: "fluffa-e2e-chat-fake", matchId: 9007199254740993n };
const reset = () => { fake.mode = "ok"; fake.calls.length = 0; fake.closes = 0; fake.failNextConnections = 0; };
reset();
for (const uri of [
  "ws://127.0.0.1:3001/path", "ws://127.0.0.1:3001?route=other",
  "ws://127.0.0.1:3001#fragment", " ws://127.0.0.1:3001",
  "ws://127.0.0.1:3001\n", "ws://127.0.0.1:3001\u0000",
]) {
  assert.throws(() => connectVoteSink({ ...config, uri }), /exact WebSocket origin/);
}
assert.throws(() => connectVoteSink({ ...config, uri: "ws://db.example.com" }), /Use wss:\/\//);
const exact = await connectVoteSink(config);
config.matchId = 2n;
await exact.send("right"); exact.close();
assert.deepEqual(fake.calls, [{ reducer: "chatMatch", args: { matchId: 9007199254740993n, text: "right" } }]);
reset();
const legacy = await connectVoteSink({ uri: config.uri, database: config.database });
await legacy.send("left"); legacy.close();
assert.deepEqual(fake.calls, [{ reducer: "chat", args: { text: "left" } }]);

reset(); fake.mode = "rate_limit_once";
const limited = await connectVoteSink(config);
await limited.send("up");
assert.equal(limited.connected, true); assert.equal(fake.closes, 0); assert.equal(fake.calls.length, 1);
await limited.send("down");
assert.equal(fake.calls.length, 1, "known quota backoff drops rather than replaying a later vote");
await Bun.sleep(1_050);
await limited.send("kick");
assert.equal(limited.connected, true); assert.equal(fake.calls.length, 2);
assert.deepEqual(fake.calls[1], { reducer: "chatMatch", args: { matchId: 2n, text: "kick" } });
limited.close();

reset(); fake.mode = "rate_limit_once";
const limitedLegacy = await connectVoteSink({ uri: config.uri, database: config.database });
await limitedLegacy.send("up");
assert.equal(limitedLegacy.connected, true); assert.equal(fake.closes, 0); assert.equal(fake.calls.length, 1);
assert.deepEqual(fake.calls[0], { reducer: "chat", args: { text: "up" } });
await limitedLegacy.send("down");
assert.equal(fake.calls.length, 1, "legacy quota backoff drops rather than replaying a later vote");
await Bun.sleep(1_050);
await limitedLegacy.send("kick");
assert.equal(limitedLegacy.connected, true); assert.equal(fake.calls.length, 2);
assert.deepEqual(fake.calls[1], { reducer: "chat", args: { text: "kick" } });
limitedLegacy.close();

for (const mode of ["sync", "async", "sender", "internal_marker"]) {
  reset(); fake.mode = mode;
  let providerStopped = false;
  const run = runRecoveringChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
    connect: context => connectVoteSink({ ...config, ...context }),
    source: async ({ signal, emit }) => {
      for (const id of ["one", "two"]) emit({ platform: "youtube", channel: "live", id,
        author: id, text: "right", publishedMs: Date.now() });
      await new Promise<void>(resolve => {
        if (signal.aborted) resolve(); else signal.addEventListener("abort", () => resolve(), { once: true });
      });
      providerStopped = true;
    },
  });
  await assert.rejects(run, /Match disconnected; bridge stopped without replay/);
  assert.equal(providerStopped, true); assert.equal(fake.calls.length, 1); assert.equal(fake.closes, 1);
}

reset(); fake.mode = "pending";
const controller = new AbortController();
const pending = await connectVoteSink({ ...config, signal: controller.signal });
const send = pending.send("right"); controller.abort();
await assert.rejects(send, /Vote delivery failed or is uncertain; do not replay/);
assert.equal(pending.connected, false); assert.equal(fake.closes, 1);
reset(); fake.mode = "pending_remote_once";
let sessions = 0, retries = 0;
const ambiguousVoteTime = Date.now() + 900;
const recoveryCounters = await runRecoveringChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
  wait: async () => { retries++; },
  connect: context => connectVoteSink({ ...config, ...context }),
  source: async ({ signal, emit }) => {
    sessions++;
    if (sessions === 1) {
      emit({ platform:"youtube",channel:"live",id:"uncertain",author:"first",text:"left",publishedMs:ambiguousVoteTime });
      await new Promise<void>(resolve => signal.aborted ? resolve() : signal.addEventListener("abort",()=>resolve(),{once:true}));
    } else {
      emit({ platform:"youtube",channel:"live",id:"uncertain",author:"first",text:"left",publishedMs:ambiguousVoteTime });
      emit({ platform:"youtube",channel:"live",id:"fresh",author:"next",text:"kick",publishedMs:Date.now() });
      await Bun.sleep(100);
    }
  },
});
assert.equal(recoveryCounters.duplicate,1); assert.equal(recoveryCounters.failed,1); assert.equal(recoveryCounters.sent,1);
assert.equal(sessions,2); assert.equal(retries,3);
assert.deepEqual(fake.calls, [
  {reducer:"chatMatch",args:{matchId:2n,text:"left"}},
  {reducer:"chatMatch",args:{matchId:2n,text:"kick"}},
]);
reset(); fake.failNextConnections = 1;
let initialRetries = 0;
await assert.rejects(runRecoveringChatBridge({ channels: {youtube:"live"}, signal:new AbortController().signal,
  wait:async()=>{initialRetries++;}, connect:context=>connectVoteSink({...config,...context}),
  source:async()=>{throw new Error("initial failed connection must not start provider");},
}), /Match connection failed/);
assert.equal(initialRetries,0); assert.equal(fake.closes,1);
console.log("PASS immutable exact ID, exact origin, scoped+legacy quota recovery, fatal rejection shutdown, pending-send cancellation");
