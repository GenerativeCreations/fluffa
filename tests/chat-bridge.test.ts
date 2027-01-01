import { test, expect } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import { runChatBridge } from "../services/chat-ingestion/bridge";
import type { VoteSink } from "../services/chat-ingestion/spacetime";

const waitForStop = (signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) resolve(); else signal.addEventListener("abort", () => resolve(), { once: true });
});

test("bridge sends fresh votes and stops provider/sink together on cancellation", async () => {
  const controller = new AbortController(), sent: string[] = [];
  let closed = 0, providerStopped = false;
  const result = await runChatBridge({ channels: { youtube: "live" }, signal: controller.signal,
    connect: async () => ({ connected: true, close: () => { closed++; }, send: async command => { sent.push(command); controller.abort(); } }),
    source: async ({ signal, emit }) => {
      emit({ platform: "youtube", channel: "live", id: "one", author: "viewer", text: "kick", publishedMs: Date.now() });
      await waitForStop(signal); providerStopped = true;
      // A late callback after shutdown must not repopulate the queue.
      emit({ platform: "youtube", channel: "live", id: "two", author: "other", text: "left", publishedMs: Date.now() });
    },
  });
  expect(sent).toEqual(["kick"]); expect(closed).toBe(1); expect(providerStopped).toBe(true);
  expect(result.queued).toBe(1); expect(result.sent).toBe(1);
});

test("match disconnection clears queued votes and aborts the provider without replay", async () => {
  let onDisconnect: () => void = () => {}, connected = true, closed = 0, sends = 0, providerStopped = false;
  const sink: VoteSink = { get connected() { return connected; }, close: () => { closed++; }, send: async () => { sends++; } };
  const run = runChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
    connect: async context => { onDisconnect = context.onDisconnect; return sink; },
    source: async ({ signal, emit }) => {
      emit({ platform: "youtube", channel: "live", id: "one", author: "viewer", text: "right", publishedMs: Date.now() });
      connected = false; onDisconnect();
      await waitForStop(signal); providerStopped = true;
    },
  });
  await expect(run).rejects.toThrow("Match disconnected");
  expect(sends).toBe(0); expect(closed).toBe(1); expect(providerStopped).toBe(true);
});

test("provider failure and an already-cancelled start release resources", async () => {
  let closed = 0, connected = 0;
  const connect = async (): Promise<VoteSink> => { connected++; return { connected: true, close: () => { closed++; }, send: async () => {} }; };
  await expect(runChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal, connect,
    source: async () => { await sleep(1); throw new Error("provider stopped"); },
  })).rejects.toThrow("provider stopped");
  expect(closed).toBe(1);
  const controller = new AbortController(); controller.abort();
  const result = await runChatBridge({ channels: { youtube: "live" }, signal: controller.signal, connect,
    source: async () => { throw new Error("must not start"); },
  });
  expect(connected).toBe(1); expect(result.sent).toBe(0);
});

test("provider completion treats the SDK abort-disconnect callback as expected shutdown", async () => {
  let connected = true, disconnected = 0, closed = 0;
  const result = await runChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
    connect: async ({ signal, onDisconnect }) => {
      signal.addEventListener("abort", () => { connected = false; disconnected++; onDisconnect(); }, { once: true });
      return { get connected() { return connected; }, close: () => { closed++; }, send: async () => {} };
    },
    source: async () => {},
  });
  expect(result.sent).toBe(0); expect(disconnected).toBe(1); expect(closed).toBe(1);
});

import { MatchTransportError, MatchHandshakeError, runRecoveringChatBridge } from "../services/chat-ingestion/bridge";

test("transport recovery starts a fresh source/queue and drops pre-reconnect history", async () => {
  let attempts = 0, closes = 0, sources = 0;
  const sent: string[] = [], delays: number[] = [];
  const oldTimestamp = Date.now() - 100;
  let loseTransport: (reason?: Error) => void = () => {};
  const result = await runRecoveringChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
    wait: async ms => { delays.push(ms); },
    connect: async context => {
      attempts++; loseTransport = context.onDisconnect;
      return { connected: true, close: () => { closes++; }, send: async command => { sent.push(command); },
        disconnect: context.onDisconnect } as VoteSink & { disconnect: (reason?: Error) => void };
    },
    source: async ({ signal, emit }) => {
      sources++;
      emit({ platform: "youtube", channel: "live", id: `old-${sources}`, author: "old-viewer", text: "left", publishedMs: oldTimestamp });
      if (sources === 1) { loseTransport(); await waitForStop(signal); return; }
      emit({ platform: "youtube", channel: "live", id: "new", author: "new-viewer", text: "right", publishedMs: Date.now() });
      await sleep(80);
    },
  });
  expect(attempts).toBe(2); expect(closes).toBe(2); expect(sources).toBe(2);
  expect(delays).toEqual([1000]); expect(sent).toEqual(["right"]); expect(result.stale).toBe(2);
});

test("match recovery budget bounds flapping and never retries fatal provider/connect errors", async () => {
  const delays: number[] = [];
  let attempts = 0;
  const options = { channels: { youtube: "live" } as const, signal: new AbortController().signal,
    source: async () => {}, wait: async (ms: number) => { delays.push(ms); }, now: () => 0,
    connect: async (): Promise<VoteSink> => { attempts++; throw new MatchTransportError("unavailable"); },
  };
  await expect(runRecoveringChatBridge(options)).rejects.toThrow("recovery exhausted");
  expect(attempts).toBe(9); expect(delays).toEqual([1000,2000,4000,8000,16000,30000,30000,30000]);
  attempts = 0;
  await expect(runRecoveringChatBridge({ ...options, connect: async () => { attempts++; throw new Error("authorization rejected"); } }))
    .rejects.toThrow("authorization rejected");
  expect(attempts).toBe(1);
});

test("cancelling backoff stops recovery before another provider or match connection", async () => {
  const controller = new AbortController(); let attempts = 0, sources = 0;
  await runRecoveringChatBridge({ channels: { twitch: "room" }, signal: controller.signal,
    connect: async () => { attempts++; throw new MatchTransportError("unavailable"); },
    source: async () => { sources++; },
    wait: async () => { controller.abort(); throw new Error("aborted"); },
  });
  expect(attempts).toBe(1); expect(sources).toBe(0);
});

test("recent ID dedupe survives accepted future timestamps and a wall-clock rollback across sessions", async () => {
  const originalNow=Date.now;let wall=originalNow(),sessions=0;const sent:string[]=[];
  let disconnect:()=>void=()=>{};const repeated={platform:"youtube" as const,channel:"live",id:"ambiguous",author:"old",text:"left",publishedMs:wall+500};
  Date.now=()=>wall;
  try {
    const result=await runRecoveringChatBridge({channels:{youtube:"live"},signal:new AbortController().signal,
      wait:async()=>{wall-=200;},connect:async context=>{disconnect=context.onDisconnect;return {connected:true,close:()=>{},send:async command=>{sent.push(command);}};},
      source:async({signal,emit})=>{sessions++;emit(repeated);
        if(sessions===1){disconnect();await waitForStop(signal);}
        else {emit({platform:"youtube",channel:"live",id:"fresh",author:"new",text:"kick",publishedMs:wall});await sleep(80);}
      },
    });
    expect(result.queued).toBe(2);expect(result.duplicate).toBe(1);expect(sent).toEqual(["kick"]);
  } finally {Date.now=originalNow;}
});


test("opaque handshakes share a bounded recovery budget only after an established session", async () => {
  let attempts = 0, sources = 0;
  let disconnect: () => void = () => {};
  const delays: number[] = [];
  await expect(runRecoveringChatBridge({ channels: { youtube: "live" }, signal: new AbortController().signal,
    now: () => 0, wait: async ms => { delays.push(ms); },
    connect: async context => {
      if (++attempts > 1) throw new MatchHandshakeError("opaque unavailable");
      disconnect = context.onDisconnect;
      return { connected: true, close: () => {}, send: async () => {} };
    },
    source: async ({signal}) => { sources++; disconnect(); await waitForStop(signal); },
  })).rejects.toThrow("recovery exhausted");
  expect(attempts).toBe(9); expect(sources).toBe(1);
  expect(delays).toEqual([1000,2000,4000,8000,16000,30000,30000,30000]);
});
