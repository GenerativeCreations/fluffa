import { expect, test } from "bun:test";
import { VoteQueue, type Admission } from "../services/chat-ingestion/core";
import { runYoutubeChat } from "../services/chat-ingestion/youtube";
import { createYoutubeGrantManager, type YoutubeGrant } from "../services/chat-ingestion/youtube-refresh";

const reached = () => {
  let signal = () => {};
  const promise = new Promise<void>(resolve => { signal = resolve; });
  return { promise, signal };
};

test("YouTube polling honors cursor/interval, stops on ended chat and leaves freshness filtering to the queue", async () => {
  const requests: URL[] = [], waits: number[] = [], emitted: string[] = [];
  let index = 0;
  const fetcher = (async (url: URL, init: RequestInit) => {
    requests.push(url);
    expect(init.headers).toEqual({ Authorization: "Bearer test-token" });
    expect(url.searchParams.has("access_token")).toBe(false);
    const body = index++ === 0 ? {
      pollingIntervalMillis: 4_200, nextPageToken: "next", items: [{ id: "one", snippet: {
        type: "textMessageEvent", liveChatId: "live", authorChannelId: "viewer",
        publishedAt: "2026-09-06T21:00:00Z", textMessageDetails: { messageText: "kick" },
      } }],
    } : { offlineAt: "2026-09-06T21:00:05Z" };
    return Response.json(body);
  }) as unknown as typeof fetch;
  await runYoutubeChat({ liveChatId: "live", getAccessToken: async () => "test-token", signal: new AbortController().signal,
    emit: message => { emitted.push(message.id); }, fetcher, wait: async ms => { waits.push(ms); } });
  expect(waits).toEqual([4_200]);
  expect(requests[0].searchParams.has("pageToken")).toBe(false);
  expect(requests[1].searchParams.get("pageToken")).toBe("next");
  expect(emitted).toEqual(["one"]);
});

test("YouTube backs off on throttling and rereads credentials for the next request", async () => {
  const waits: number[] = [];
  let calls = 0, tokens = 0;
  const fetcher = (async () => ++calls === 1
    ? Response.json({ error: { errors: [{ reason: "rateLimitExceeded" }] } }, { status: 429, headers: { "Retry-After": "3" } })
    : Response.json({ error: { errors: [{ reason: "liveChatEnded" }] } }, { status: 403 })) as unknown as typeof fetch;
  await runYoutubeChat({ liveChatId: "live", getAccessToken: async () => { tokens++; return "token"; }, signal: new AbortController().signal,
    emit: () => { throw new Error("No vote expected"); }, fetcher, wait: async ms => { waits.push(ms); } });
  expect(waits).toEqual([3_000]); expect(tokens).toBe(2);
});

test("YouTube fails on authorization or malformed cadence instead of leaking bodies or retrying forever", async () => {
  for (const response of [
    Response.json({ error: { message: "private upstream detail" } }, { status: 401 }),
    Response.json({ nextPageToken: "next", pollingIntervalMillis: 0 }),
    Response.json({ nextPageToken: "next", pollingIntervalMillis: 2 ** 32 }),
  ]) {
    let caught = "";
    try { await runYoutubeChat({ liveChatId: "live", getAccessToken: async () => "token", signal: new AbortController().signal,
      emit: () => {}, fetcher: (async () => response) as unknown as typeof fetch, wait: async () => { throw new Error("Unexpected retry"); } }); }
    catch (error) { caught = String(error); }
    expect(caught).not.toBe(""); expect(caught).not.toContain("private upstream detail"); expect(caught).not.toContain("Unexpected retry");
  }
});

test("YouTube exits cleanly on cancellation during a wait", async () => {
  const controller = new AbortController();
  await runYoutubeChat({ liveChatId: "live", getAccessToken: async () => "token", signal: controller.signal, emit: () => {},
    fetcher: (async () => Response.json({ nextPageToken: "next", pollingIntervalMillis: 1_000, items: [] })) as unknown as typeof fetch,
    wait: async () => { controller.abort(); throw new Error("aborted"); } });
  expect(controller.signal.aborted).toBe(true);
});

test("YouTube session cancellation bounds uncooperative token, fetch and body callbacks", async () => {
  for (const blocked of ["token", "fetch", "body"] as const) {
    const controller = new AbortController(), entered = reached();
    const task = runYoutubeChat({
      liveChatId: "live", signal: controller.signal, emit: () => { throw new Error("No vote expected"); },
      getAccessToken: async () => {
        if (blocked === "token") { entered.signal(); return new Promise<string>(() => {}); }
        return "test-token";
      },
      fetcher: (async () => {
        if (blocked === "fetch") { entered.signal(); return new Promise<Response>(() => {}); }
        return {
          status: 200, ok: true, headers: new Headers(),
          json: async () => {
            entered.signal();
            return new Promise<unknown>(() => {});
          },
        } as Response;
      }) as typeof fetch,
      wait: async () => { throw new Error("Unexpected wait"); },
    });
    await entered.promise;
    controller.abort(new Error(`cancel-${blocked}`));
    await task;
    expect(controller.signal.aborted).toBeTrue();
  }
});

test("YouTube retries one 401 with the same cursor and never replays prior history", async () => {
  const pages: Array<string | null> = [], tokens: string[] = [], emitted: string[] = [];
  let currentToken = "old-token", calls = 0, refreshes = 0;
  const message = (id: string) => ({ id, snippet: { type: "textMessageEvent", liveChatId: "live",
    authorChannelId: "viewer", publishedAt: "2026-09-06T21:00:00Z",
    textMessageDetails: { messageText: "kick" } } });
  const fetcher = (async (url: URL, init: RequestInit) => {
    pages.push(url.searchParams.get("pageToken"));
    tokens.push(new Headers(init.headers).get("Authorization")?.replace("Bearer ", "") ?? "");
    calls++;
    if (calls === 1) return Response.json({ pollingIntervalMillis: 1, nextPageToken: "cursor-one", items: [message("one")] });
    if (calls === 2) return Response.json({ error: { message: "expired private token" } }, { status: 401 });
    if (calls === 3) return Response.json({ pollingIntervalMillis: 1, nextPageToken: "cursor-two", items: [message("two")] });
    return Response.json({ error: { errors: [{ reason: "liveChatEnded" }] } }, { status: 403 });
  }) as unknown as typeof fetch;
  await runYoutubeChat({ liveChatId: "live", signal: new AbortController().signal,
    getAccessToken: async () => currentToken,
    refreshAccessToken: async rejected => {
      expect(rejected).toBe("old-token"); refreshes++; currentToken = "new-token"; return currentToken;
    },
    fetcher, emit: item => emitted.push(item.id), wait: async () => {},
  });
  expect(pages).toEqual([null, "cursor-one", "cursor-one", "cursor-two"]);
  expect(tokens).toEqual(["old-token", "old-token", "new-token", "new-token"]);
  expect(emitted).toEqual(["one", "two"]); expect(refreshes).toBe(1);
});

test("YouTube makes only one refresh attempt and sanitizes a rejected replacement", async () => {
  let requests = 0, refreshes = 0, reason = "";
  try {
    await runYoutubeChat({ liveChatId: "live", signal: new AbortController().signal,
      getAccessToken: async () => "old-token",
      refreshAccessToken: async () => { refreshes++; return "new-token"; },
      fetcher: (async () => { requests++;
        return Response.json({ error: { message: "private replacement rejected" } }, { status: 401 });
      }) as unknown as typeof fetch,
      emit: () => {}, wait: async () => { throw new Error("Unexpected retry wait"); },
    });
  } catch (error) { reason = String(error); }
  expect({ requests, refreshes }).toEqual({ requests: 2, refreshes: 1 });
  expect(reason).toContain("check authorization");
  expect(reason).not.toContain("private replacement rejected");
  expect(reason).not.toContain("Unexpected retry wait");
});

test("real grant manager persists each rotation before poller retry and preserves cursor/vote continuity", async () => {
  const NOW = 1_800_000_000_000, owner = new AbortController();
  const persisted: YoutubeGrant[] = [], pages: Array<string | null> = [], usedTokens: string[] = [];
  const admissions: Admission[] = [], sent: string[] = [];
  let authRequests = 0, chatRequests = 0, releaseSecondPersist = () => {};
  const secondPersistEntered = reached();
  let queueNow = NOW;
  const item = (id: string, author: string) => ({ id, snippet: {
    type: "textMessageEvent", liveChatId: "live", authorChannelId: author,
    publishedAt: new Date(NOW).toISOString(), textMessageDetails: { messageText: "kick" },
  } });
  const manager = createYoutubeGrantManager({
    clientId: "client-id", signal: owner.signal, now: () => NOW,
    initialGrant: { accessToken: "expired-access", refreshToken: "refresh-one", expiresAtMs: NOW },
    fetcher: (async () => {
      authRequests++;
      return Response.json({ access_token: `access-${authRequests}`, expires_in: 3_600,
        token_type: "Bearer", scope: "https://www.googleapis.com/auth/youtube.readonly" });
    }) as typeof fetch,
    persistGrant: async grant => {
      persisted.push(grant);
      if (persisted.length === 2) {
        secondPersistEntered.signal();
        await new Promise<void>(resolve => { releaseSecondPersist = resolve; });
      }
    },
  });
  const queue = new VoteQueue({ youtube: "live" }, NOW - 1, () => queueNow);
  const polling = runYoutubeChat({
    liveChatId: "live", signal: owner.signal,
    getAccessToken: manager.getAccessToken, refreshAccessToken: manager.refreshAccessToken,
    emit: message => { admissions.push(queue.accept(message)); }, wait: async () => {},
    fetcher: (async (url: URL, init: RequestInit) => {
      chatRequests++;
      pages.push(url.searchParams.get("pageToken"));
      usedTokens.push(new Headers(init.headers).get("Authorization")?.replace("Bearer ", "") ?? "");
      if (chatRequests === 1)
        return Response.json({ pollingIntervalMillis: 1, nextPageToken: "cursor-one", items: [item("one", "viewer-one")] });
      if (chatRequests === 2)
        return Response.json({ error: { message: "expired credential detail" } }, { status: 401 });
      if (chatRequests === 3)
        return Response.json({ pollingIntervalMillis: 1, nextPageToken: "cursor-two",
          items: [item("one", "viewer-one"), item("two", "viewer-two")] });
      return Response.json({ error: { errors: [{ reason: "liveChatEnded" }] } }, { status: 403 });
    }) as typeof fetch,
  });

  await Promise.race([secondPersistEntered.promise, polling.then(() => {
    throw new Error("Polling ended before the second persistence boundary");
  })]);
  expect({ authRequests, chatRequests }).toEqual({ authRequests: 2, chatRequests: 2 });
  expect(persisted.map(grant => grant.accessToken)).toEqual(["access-1", "access-2"]);
  releaseSecondPersist();
  await polling;

  expect(pages).toEqual([null, "cursor-one", "cursor-one", "cursor-two"]);
  expect(usedTokens).toEqual(["access-1", "access-1", "access-2", "access-2"]);
  expect(admissions).toEqual(["queued", "duplicate", "queued"]);
  expect(queue.counters).toMatchObject({ queued: 2, duplicate: 1 });
  await queue.flush(async command => { sent.push(command); });
  queueNow += 40;
  await queue.flush(async command => { sent.push(command); });
  expect(sent).toEqual(["kick", "kick"]);
});

test("documented invalidPageToken resets cursor while retaining freshness and provider cadence", async () => {
  const controller = new AbortController(); const cursors: (string|null)[] = []; let request = 0;
  await runYoutubeChat({ liveChatId:"live",signal:controller.signal,getAccessToken:async()=>"fixture-token",emit:()=>{},
    wait:async()=>{}, fetcher:(async input=> {
      cursors.push(new URL(String(input)).searchParams.get("pageToken")); request++;
      if (request === 1) return Response.json({items:[],nextPageToken:"expired",pollingIntervalMillis:1000});
      if (request === 2) return Response.json({error:{errors:[{reason:"invalidPageToken"}]}},{status:400});
      controller.abort(); return Response.json({items:[],nextPageToken:"new",pollingIntervalMillis:1000});
    }) as typeof fetch,
  });
  expect(cursors).toEqual([null,"expired",null]);
});
