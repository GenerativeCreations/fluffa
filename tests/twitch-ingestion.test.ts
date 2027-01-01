import { describe, expect, test } from "bun:test";
import { VoteQueue, type Admission, type ChatMessage } from "../services/chat-ingestion/core";
import { runTwitchChat, validateTwitchReconnectUrl, type TwitchSocket } from "../services/chat-ingestion/twitch";

const NOW = 1_800_000_000_000;
const IDS = { broadcasterUserId: "123", userId: "456", clientId: "abcdefgh" };
type Listener = (event: { data?: unknown }) => void;

class FakeSocket implements TwitchSocket {
  private readonly listeners = new Map<string, Set<Listener>>();
  closeCount = 0;

  addEventListener(type: "message" | "close" | "error", listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener); this.listeners.set(type, set);
  }
  removeEventListener(type: "message" | "close" | "error", listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  close(): void { this.closeCount++; this.dispatch("close", {}); }
  message(value: unknown): void { this.dispatch("message", { data: JSON.stringify(value) }); }
  serverClose(): void { this.dispatch("close", {}); }
  fail(): void { this.dispatch("error", {}); }
  private dispatch(type: string, event: {data?:unknown}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

class Scheduler {
  readonly jobs: Array<{ milliseconds: number; active: boolean; run: () => void }> = [];
  schedule = (run: () => void, milliseconds: number): (() => void) => {
    const job = { milliseconds, active: true, run };
    this.jobs.push(job);
    return () => { job.active = false; };
  };
  active(milliseconds?: number) {
    return this.jobs.filter(job => job.active && (milliseconds === undefined || job.milliseconds === milliseconds));
  }
}

const welcome = (sessionId: string) => ({
  metadata: { message_type: "session_welcome" },
  payload: { session: { id: sessionId, keepalive_timeout_seconds: 10 } },
});
const keepalive = () => ({ metadata: { message_type: "session_keepalive" }, payload: {} });
const notification = (id = "message-one") => ({
  metadata: {
    message_type: "notification", subscription_type: "channel.chat.message",
    subscription_version: "1", message_timestamp: new Date(NOW).toISOString(),
  },
  payload: { event: {
    broadcaster_user_id: IDS.broadcasterUserId, source_broadcaster_user_id: null,
    message_id: id, chatter_user_id: "789", message: { text: "kick" },
  } },
});
const reconnect = (url: string) => ({
  metadata: { message_type: "session_reconnect" }, payload: { session: { reconnect_url: url } },
});
const revocation = () => ({
  metadata: {
    message_type: "revocation", subscription_type: "channel.chat.message", subscription_version: "1",
  },
  payload: { subscription: { status: "authorization_revoked" } },
});

function acceptedSubscription(sessionId: string): Response {
  return Response.json({ data: [{
    status: "enabled", type: "channel.chat.message", version: "1",
    condition: { broadcaster_user_id: IDS.broadcasterUserId, user_id: IDS.userId },
    transport: { method: "websocket", session_id: sessionId },
  }] }, { status: 202 });
}

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe("Twitch EventSub ingestion", () => {
  test("cancellation before welcome does not wait for a WebSocket close acknowledgement", async () => {
    class SilentCloseSocket extends FakeSocket { close(): void { this.closeCount++; } }
    const socket = new SilentCloseSocket(), controller = new AbortController(), scheduler = new Scheduler();
    let finished = false;
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      socketFactory: () => socket, getAccessToken: async () => "unused", emit: () => {},
    }).then(() => { finished = true; });
    controller.abort();
    await until(() => finished, "cancellation without close acknowledgement");
    await provider;
    expect(socket.closeCount).toBe(1);
    expect(scheduler.active()).toHaveLength(0);
  });

  test("a lost socket or subscription deadline interrupts a pending token provider", async () => {
    for (const trigger of ["closed", "deadline"] as const) {
      const controller = new AbortController(), scheduler = new Scheduler(), socket = new FakeSocket();
      let tokenRequested = false, requests = 0, retried = false;
      const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
        getAccessToken: async () => { tokenRequested = true; return new Promise<string>(() => {}); },
        socketFactory: () => socket, emit: () => {},
        fetcher: (async () => { requests++; return acceptedSubscription("late"); }) as typeof fetch,
        wait: async () => { retried = true; controller.abort(); },
      });
      try {
        socket.message(welcome("token-pending"));
        await until(() => tokenRequested, "pending token provider");
        if (trigger === "closed") socket.serverClose();
        else {
          const deadline = scheduler.active(9_000)[0];
          expect(deadline).toBeDefined(); deadline.run();
        }
        await until(() => retried, `${trigger} interrupts pending subscription`);
        expect(requests).toBe(0);
      } finally { controller.abort(); await provider; }
    }
  });

  test("welcome creates one explicit read-only subscription and duplicates reach the shared queue", async () => {
    const controller = new AbortController(), scheduler = new Scheduler(), socket = new FakeSocket();
    const requests: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const admissions: Admission[] = [];
    const queue = new VoteQueue({ twitch: IDS.broadcasterUserId }, NOW - 1, () => NOW);
    const statuses: string[] = [];
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "test-secret-token", socketFactory: () => socket,
      fetcher: (async (input, init) => { requests.push({ input, init }); return acceptedSubscription("session-one"); }) as typeof fetch,
      emit: message => admissions.push(queue.accept(message)), status: value => statuses.push(value),
    });

    socket.message(welcome("session-one"));
    await until(() => requests.length === 1, "EventSub subscription");
    const request = requests[0];
    expect(String(request.input)).toBe("https://api.twitch.tv/helix/eventsub/subscriptions");
    expect(request.init?.method).toBe("POST");
    expect(request.init?.redirect).toBe("error");
    expect(request.init?.headers).toEqual({
      Authorization: "Bearer test-secret-token", "Client-Id": IDS.clientId, "Content-Type": "application/json",
    });
    expect(JSON.parse(String(request.init?.body))).toEqual({
      type: "channel.chat.message", version: "1",
      condition: { broadcaster_user_id: IDS.broadcasterUserId, user_id: IDS.userId },
      transport: { method: "websocket", session_id: "session-one" },
    });
    socket.message(notification()); socket.message(notification());
    expect(admissions).toEqual(["queued", "duplicate"]);
    expect(statuses).toEqual(["connecting", "connected"]);

    controller.abort(); await provider;
    expect(socket.closeCount).toBe(1);
  });

  test("keepalives re-arm the watchdog and silence reconnects with bounded exponential backoff", async () => {
    const controller = new AbortController(), scheduler = new Scheduler();
    const sockets: FakeSocket[] = [], waits: number[] = [], statuses: string[] = [];
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "token", socketFactory: () => { const socket = new FakeSocket(); sockets.push(socket); return socket; },
      fetcher: (async () => acceptedSubscription(`session-${sockets.length}`)) as typeof fetch,
      emit: () => {}, status: value => statuses.push(value),
      wait: async milliseconds => { waits.push(milliseconds); },
    });
    sockets[0].message(welcome("session-1"));
    await until(() => statuses.includes("connected"), "first connection");
    const firstWatchdog = scheduler.active(11_000)[0];
    expect(firstWatchdog).toBeDefined();
    sockets[0].message(keepalive());
    expect(firstWatchdog.active).toBeFalse();
    const secondWatchdog = scheduler.active(11_000)[0];
    secondWatchdog.run();
    await until(() => sockets.length === 2, "watchdog reconnect");
    expect(waits).toEqual([1_000]);

    sockets[1].message(welcome("session-2"));
    await until(() => statuses.filter(value => value === "connected").length === 2, "second connection");
    sockets[1].serverClose();
    await until(() => sockets.length === 3, "second reconnect");
    expect(waits).toEqual([1_000, 2_000]);
    expect(statuses.filter(value => value === "retrying")).toHaveLength(2);
    controller.abort(); await provider;
  });

  test("reconnect handoff keeps the old socket live until welcome and transfers without a second POST", async () => {
    const controller = new AbortController(), scheduler = new Scheduler();
    const sockets: FakeSocket[] = [], urls: string[] = [], admissions: Admission[] = [];
    let requests = 0;
    const queue = new VoteQueue({ twitch: IDS.broadcasterUserId }, NOW - 1, () => NOW);
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "token", socketFactory: url => { urls.push(url); const socket = new FakeSocket(); sockets.push(socket); return socket; },
      fetcher: (async () => { requests++; return acceptedSubscription("session-old"); }) as typeof fetch,
      emit: (message: ChatMessage) => admissions.push(queue.accept(message)),
    });
    sockets[0].message(welcome("session-old"));
    await until(() => requests === 1, "initial subscription");
    const reconnectUrl = "wss://eventsub.wss.twitch.tv/ws?session_id=session-new";
    sockets[0].message(reconnect(reconnectUrl));
    await until(() => sockets.length === 2, "replacement socket");
    expect(urls).toEqual(["wss://eventsub.wss.twitch.tv/ws", reconnectUrl]);
    expect(sockets[0].closeCount).toBe(0);
    sockets[0].message(notification("handoff-message"));
    sockets[1].message(welcome("session-new"));
    await until(() => sockets[0].closeCount === 1, "old socket closure");
    sockets[1].message(notification("handoff-message"));
    expect(admissions).toEqual(["queued", "duplicate"]);
    expect(requests).toBe(1);
    controller.abort(); await provider;
  });

  test("revocation is terminal and cancellation interrupts welcome or token acquisition", async () => {
    const controller = new AbortController(), scheduler = new Scheduler(), socket = new FakeSocket();
    let requests = 0;
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "token", socketFactory: () => socket,
      fetcher: (async () => { requests++; return acceptedSubscription("session"); }) as typeof fetch, emit: () => {},
    });
    socket.message(welcome("session")); await until(() => requests === 1, "subscription");
    socket.message(revocation());
    await expect(provider).rejects.toThrow("Twitch chat subscription was revoked");
    expect(socket.closeCount).toBe(1);

    const cancelled = new AbortController(), cancelledSocket = new FakeSocket();
    const stopped = runTwitchChat({ ...IDS, signal: cancelled.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "token", socketFactory: () => cancelledSocket,
      fetcher: (async () => { requests++; return acceptedSubscription("never"); }) as typeof fetch, emit: () => {},
    });
    cancelled.abort(); await stopped;
    expect(requests).toBe(1);
    expect(cancelledSocket.closeCount).toBe(1);

    const tokenCancelled = new AbortController(), tokenSocket = new FakeSocket();
    let tokenRequested = false;
    const stoppedDuringToken = runTwitchChat({ ...IDS, signal: tokenCancelled.signal, schedule: scheduler.schedule,
      getAccessToken: async () => { tokenRequested = true; return new Promise<string>(() => {}); },
      socketFactory: () => tokenSocket,
      fetcher: (async () => { requests++; return acceptedSubscription("never"); }) as typeof fetch, emit: () => {},
    });
    tokenSocket.message(welcome("token-pending"));
    await until(() => tokenRequested, "token callback");
    tokenCancelled.abort(); await stoppedDuringToken;
    expect(requests).toBe(1);
    expect(tokenSocket.closeCount).toBe(1);
  });

  test("subscription 401 refreshes once and a rejected replacement stops without looping", async () => {
    const controller = new AbortController(), scheduler = new Scheduler(), socket = new FakeSocket();
    const tokens: string[] = [];
    let refreshes = 0;
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "expired-token",
      refreshAccessToken: async rejected => { expect(rejected).toBe("expired-token"); refreshes++; return "fresh-token"; },
      socketFactory: () => socket, emit: () => {},
      fetcher: (async (_input, init) => {
        const token = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "") ?? "";
        tokens.push(token);
        return token === "expired-token" ? Response.json({}, { status: 401 }) : acceptedSubscription("refresh-session");
      }) as typeof fetch,
    });
    socket.message(welcome("refresh-session"));
    await until(() => tokens.length === 2, "refreshed EventSub subscription");
    expect(tokens).toEqual(["expired-token", "fresh-token"]); expect(refreshes).toBe(1);
    controller.abort(); await provider;

    const rejected = new AbortController(), rejectedSocket = new FakeSocket();
    let rejectedRequests = 0, rejectedRefreshes = 0;
    const stopped = runTwitchChat({ ...IDS, signal: rejected.signal, schedule: scheduler.schedule,
      getAccessToken: async () => "expired-token",
      refreshAccessToken: async () => { rejectedRefreshes++; return "still-rejected"; },
      socketFactory: () => rejectedSocket, emit: () => {},
      fetcher: (async () => { rejectedRequests++; return Response.json({}, { status: 401 }); }) as typeof fetch,
    });
    rejectedSocket.message(welcome("rejected-session"));
    await expect(stopped).rejects.toThrow("refresh or reauthorize");
    expect({ rejectedRequests, rejectedRefreshes }).toEqual({ rejectedRequests: 2, rejectedRefreshes: 1 });
  });

  test("validates reconnect destinations and fails authorization without exposing credentials", async () => {
    const valid = "wss://eventsub.wss.twitch.tv/ws?session_id=opaque";
    expect(validateTwitchReconnectUrl(valid)).toBe(valid);
    const documentedReconnectShape = "wss://eventsub.wss.twitch.tv?session_id=opaque";
    expect(validateTwitchReconnectUrl(documentedReconnectShape)).toBe(documentedReconnectShape);
    for (const bad of [
      "ws://eventsub.wss.twitch.tv/ws", "wss://eventsub.wss.twitch.tv.evil.test/ws",
      "wss://user:eventsub-secret@eventsub.wss.twitch.tv/ws", "wss://eventsub.wss.twitch.tv/other",
      "wss://eventsub.wss.twitch.tv/ws#fragment",
    ]) expect(() => validateTwitchReconnectUrl(bad)).toThrow("invalid reconnect destination");

    const controller = new AbortController(), socket = new FakeSocket(), secret = "never-report-this-token";
    const provider = runTwitchChat({ ...IDS, signal: controller.signal, getAccessToken: async () => secret,
      socketFactory: () => socket, fetcher: (async () => Response.json({ message: `echo ${secret}` }, { status: 401 })) as typeof fetch,
      emit: () => {},
    });
    socket.message(welcome("unauthorized"));
    let reason = "";
    try { await provider; } catch (error) { reason = String(error); }
    expect(reason).toContain("refresh or reauthorize");
    expect(reason).not.toContain(secret);
    expect(() => runTwitchChat({ ...IDS, userId: "channel-name", signal: controller.signal,
      getAccessToken: async () => secret, emit: () => {} })).toThrow("explicit Twitch authorized user ID");
  });
});
