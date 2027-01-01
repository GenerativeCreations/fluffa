import { setTimeout as sleep } from "node:timers/promises";
import { VoteQueue, createVoteHistory, type VoteHistory, type ChatMessage, type Platform } from "./core";
import type { VoteSink } from "./spacetime";

export class MatchTransportError extends Error {}
/** SDK handshake errors do not expose reliable network/authentication classification. */
export class MatchHandshakeError extends Error {}

export type ChatSource = (context: {
  signal: AbortSignal;
  emit: (message: ChatMessage) => void;
}) => Promise<void>;

/** One fresh session. Stop both sides if either ends; never replay across reconnects. */
export async function runChatBridge(options: {
  channels: Partial<Record<Platform, string>>;
  history?: VoteHistory;
  signal: AbortSignal;
  connect: (context: { signal: AbortSignal; onDisconnect: (reason?: Error) => void }) => Promise<VoteSink>;
  source: ChatSource;
  stopped?: (counters: VoteQueue["counters"]) => void;
}): Promise<VoteQueue["counters"]> {
  const controller = new AbortController();
  const queue = new VoteQueue(options.channels, Date.now(), Date.now, options.history);
  let disconnected = false;
  let disconnectReason: Error | undefined;
  let sink: VoteSink | undefined;
  let pump: Promise<void> | undefined;
  let source: Promise<void> | undefined;
  const stop = () => { queue.clear(); controller.abort(); };
  const disconnect = (reason?: Error) => {
    // Aborting after provider completion deliberately closes the SDK connection.
    if (controller.signal.aborted) return;
    disconnected = true;
    disconnectReason = reason ?? new MatchTransportError("Match disconnected; bridge stopped without replay");
    stop();
  };
  options.signal.addEventListener("abort", stop, { once: true });
  if (options.signal.aborted) stop();
  try {
    if (controller.signal.aborted) return { ...queue.counters };
    sink = await options.connect({ signal: controller.signal, onDisconnect: disconnect });
    if (!sink.connected || controller.signal.aborted) {
      if (disconnected) throw disconnectReason!;
      return { ...queue.counters };
    }
    pump = (async () => {
      try {
        while (!controller.signal.aborted) {
          await queue.flush(command => sink!.send(command));
          if (!sink!.connected) { disconnect(); return; }
          await sleep(40, undefined, { signal: controller.signal });
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      }
    })();
    // Joining both promises ensures a pump failure also stops the provider instead of
    // silently leaving its connection alive. A normal provider ending stops the pump.
    source = options.source({
      signal: controller.signal,
      emit: message => { if (!controller.signal.aborted) queue.accept(message); },
    }).finally(stop);
    await Promise.all([source, pump.catch(error => { stop(); throw error; })]);
    if (disconnected && !options.signal.aborted)
      throw disconnectReason!;
    return { ...queue.counters };
  } catch (error) {
    if (options.signal.aborted) return { ...queue.counters };
    throw error;
  } finally {
    stop();
    sink?.close();
    await pump?.catch(() => {});
    await source?.catch(() => {});
    options.signal.removeEventListener("abort", stop);
    options.stopped?.({ ...queue.counters });
  }
}

/** Recover transport loss with an entirely new source, queue and history cutoff. */
export async function runRecoveringChatBridge(options: Parameters<typeof runChatBridge>[0] & {
  status?: (value: "match_retrying") => void;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}): Promise<Awaited<ReturnType<typeof runChatBridge>>> {
  const wait = options.wait ?? (async (ms, signal) => { await sleep(ms, undefined, { signal }); });
  const now = options.now ?? Date.now;
  const history = createVoteHistory();
  let failures = 0;
  let established = false;
  const totals = { queued: 0, sent: 0, stale: 0, duplicate: 0, limited: 0, failed: 0 };
  while (!options.signal.aborted) {
    const started = now();
    try {
      await runChatBridge({ ...options, history, connect: async context => {
        const sink = await options.connect(context);
        if (sink.connected) established = true;
        return sink;
      }, stopped: counters => {
        for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += counters[key];
        options.stopped?.(counters);
      } });
      return totals;
    }
    catch (error) {
      if (options.signal.aborted) break;
      // Reducer rejection, unconfirmed timeout and provider/auth failures are terminal.
      // A transport close may interrupt a pending vote: that uncertain vote is dropped,
      // while only subsequent fresh votes can be admitted by the replacement session.
      // Unknown handshakes are retried only after a successful session, without changing
      // credentials/target. Revoked authentication may exhaust this same bounded budget.
      if (!(error instanceof MatchTransportError) && !(established && error instanceof MatchHandshakeError)) throw error;
      if (now() - started >= 60_000) failures = 0;
      if (++failures > 8) throw new Error("Match recovery exhausted; operator intervention required");
      options.status?.("match_retrying");
      try { await wait(Math.min(1_000 * 2 ** (failures - 1), 30_000), options.signal); }
      catch { if (!options.signal.aborted) throw new Error("Match recovery wait failed"); }
    }
  }
  return totals;
}
