import { DbConnection } from "../../client/src/module_bindings";
import type { Command } from "./core";
import { MatchTransportError, MatchHandshakeError } from "./bridge";
import { validateChatServerUri } from "./configuration";
import { validateChatMatchId } from "./match-target";

export type VoteSink = { send(command: Command): Promise<void>; close(): void; readonly connected: boolean };

const CHAT_RATE_LIMIT_MARKER = "[fluffa:chat-rate-limit]";
const CHAT_RATE_LIMIT_BACKOFF_MS = 1_000;

function isChatRateLimit(error: unknown): boolean {
  // SpacetimeDB exposes reducer-returned errors as SenderError. Require both that SDK classification
  // and Fluffa's stable marker so transport, auth, destination and internal errors remain fatal.
  return error instanceof Error && error.name === "SenderError"
    && error.message.startsWith(CHAT_RATE_LIMIT_MARKER);
}

/** One operator-selected destination. Omitted matchId preserves the legacy match-0 adapter. */
export function connectVoteSink(config: {
  uri: string;
  database: string;
  matchId?: bigint;
  token?: string;
  signal?: AbortSignal;
  onDisconnect?: (reason?: Error) => void;
}): Promise<VoteSink> {
  validateChatServerUri(config.uri);
  if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(config.database)) throw new Error("Supply one explicit database name or identity");
  const matchId = config.matchId === undefined ? undefined : validateChatMatchId(config.matchId);
  if (config.signal?.aborted) return Promise.reject(new Error("Chat bridge stopped"));

  return new Promise((resolve, reject) => {
    let connection: DbConnection | undefined;
    let connected = false;
    let settled = false;
    let closed = false;
    let intentionalClose = false;
    let rateLimitedUntilMs = 0;
    const pending = new Set<() => void>();
    const close = () => {
      if (closed) return;
      closed = true;
      intentionalClose = true;
      connected = false;
      clearTimeout(timer);
      config.signal?.removeEventListener("abort", abort);
      for (const fail of pending) fail();
      pending.clear();
      connection?.disconnect();
    };
    const abort = () => {
      if (!settled) { settled = true; clearTimeout(timer); reject(new Error("Chat bridge stopped")); }
      close();
    };
    const timer = setTimeout(() => {
      if (!settled) { settled = true; reject(new MatchTransportError("Match connection timed out")); }
      close();
    }, 15_000);
    config.signal?.addEventListener("abort", abort, { once: true });

    const sink: VoteSink = {
      get connected() { return connected; },
      close,
      send(command) {
        if (!connected || !connection) return Promise.reject(new Error("Match disconnected"));
        // Votes are at-most-once. During an explicit server quota backoff, discard new votes rather
        // than queueing/replaying them into a later game state or tearing down a healthy connection.
        if (Date.now() < rateLimitedUntilMs) return Promise.resolve();
        return new Promise<void>((done, fail) => {
          let finished = false;
          const finish = (ok: boolean) => {
            if (finished) return;
            finished = true; clearTimeout(timeout); pending.delete(disconnected);
            if (ok) done(); else fail(new Error("Vote delivery failed or is uncertain; do not replay"));
          };
          const disconnected = () => finish(false);
          const fatalDelivery = () => {
            config.onDisconnect?.(new Error("Match disconnected; bridge stopped without replay"));
            close();
          };
          const timeout = setTimeout(() => { finish(false); fatalDelivery(); }, 2_000);
          pending.add(disconnected);
          // Every reducer rejection except the stable quota result stops ingestion.
          const rejected = (error: unknown) => {
            if (isChatRateLimit(error)) {
              rateLimitedUntilMs = Date.now() + CHAT_RATE_LIMIT_BACKOFF_MS;
              finish(true);
              return;
            }
            finish(false); fatalDelivery();
          };
          // Reducer rejections are intentionally sanitized; never log raw server/credential payloads.
          try {
            const delivery = matchId === undefined
              ? connection!.reducers.chat({ text: command })
              : connection!.reducers.chatMatch({ matchId, text: command });
            delivery.then(() => finish(true), rejected);
          } catch (error) { rejected(error); }
        });
      },
    };

    try { connection = DbConnection.builder().withUri(config.uri).withDatabaseName(config.database)
      .withToken(config.token).withCompression("none")
      .onConnect(c => {
        if (settled || config.signal?.aborted) { c.disconnect(); return; }
        connected = true; settled = true; clearTimeout(timer); resolve(sink);
      })
      .onConnectError(() => {
        if (settled && !closed) config.onDisconnect?.(new MatchHandshakeError("Match connection failed"));
        if (!settled) { settled = true; clearTimeout(timer); reject(new MatchHandshakeError("Match connection failed")); }
        close(); config.signal?.removeEventListener("abort", abort);
      })
      .onDisconnect(() => {
        connected = false; clearTimeout(timer);
        for (const fail of pending) fail();
        pending.clear();
        config.signal?.removeEventListener("abort", abort);
        if (!settled) { settled = true; reject(new MatchTransportError("Match disconnected before ready")); }
        if (!intentionalClose) config.onDisconnect?.(new MatchTransportError("Match disconnected; bridge stopped without replay"));
      }).build(); }
    catch {
      settled = true; close(); reject(new Error("Could not initialize match connection"));
    }
  });
}
