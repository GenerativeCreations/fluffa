import { describe, expect, test } from "bun:test";
import { commandFromText, twitchMessage, youtubeMessages, VoteQueue, type ChatMessage } from "../services/chat-ingestion/core";

const START = 1_800_000_000_000;
const message = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  platform: "twitch", channel: "room", id: "one", author: "viewer", text: "up", publishedMs: START, ...overrides,
});

describe("external chat boundaries", () => {
  test("matches existing reducer vocabulary without executing text or accepting prose", () => {
    expect([" UP ", "north", "w", "shoot", "K"].map(commandFromText)).toEqual(["up", "up", "up", "kick", "kick"]);
    for (const text of ["please go up", "up; kick", "__proto__", "constructor", "!up", "a".repeat(81), "$(echo up)"])
      expect(commandFromText(text)).toBeNull();
  });

  test("Twitch requires the subscribed event and actual source room", () => {
    const raw = {
      metadata: { message_type: "notification", subscription_type: "channel.chat.message", subscription_version: "1", message_timestamp: new Date(START).toISOString() },
      payload: { event: { broadcaster_user_id: "room", message_id: "msg", chatter_user_id: "viewer", message: { text: "right" }, source_broadcaster_user_id: null as string | null } },
    };
    expect(twitchMessage(raw, "room")?.text).toBe("right");
    expect(twitchMessage(raw, "other")).toBeNull();
    raw.payload.event.source_broadcaster_user_id = "other";
    expect(twitchMessage(raw, "room")).toBeNull();
    expect(twitchMessage({ metadata: { message_type: "session_keepalive" } }, "room")).toBeNull();
  });

  test("YouTube accepts text events only from the exact live chat", () => {
    const row = { id: "msg", snippet: { type: "textMessageEvent", liveChatId: "live", authorChannelId: "viewer", publishedAt: new Date(START).toISOString(), textMessageDetails: { messageText: "kick" } } };
    expect(youtubeMessages({ items: [row, { ...row, snippet: { ...row.snippet, type: "messageDeletedEvent" } }] }, "live")).toHaveLength(1);
    expect(youtubeMessages({ items: [row] }, "other")).toEqual([]);
    expect(youtubeMessages({ items: [null, {}, { snippet: {} }] }, "live")).toEqual([]);
  });
});

describe("fresh vote delivery", () => {
  test("rejects history, future timestamps, duplicates and wrong channels", () => {
    const queue = new VoteQueue({ twitch: "room" }, START, () => START + 100);
    expect(queue.accept(message({ publishedMs: START - 1 }))).toBe("stale");
    expect(queue.accept(message({ publishedMs: START + 2_000 }))).toBe("stale");
    expect(queue.accept(message({ channel: "other" }))).toBe("wrong_channel");
    expect(queue.accept(message())).toBe("queued");
    expect(queue.accept(message())).toBe("duplicate");
    expect(queue.accept(message({ id: "two" }))).toBe("limited");
  });

  test("expires queued votes and bounds bursts without growing an unbounded backlog", async () => {
    let now = START;
    const queue = new VoteQueue({ twitch: "room" }, START, () => now);
    for (let i = 0; i < 100; i++) expect(queue.accept(message({ id: String(i), author: String(i) }))).toBe("queued");
    expect(queue.accept(message({ id: "overflow", author: "extra" }))).toBe("limited");
    now += 5_001;
    let sent = 0;
    await queue.flush(async () => { sent++; });
    expect(sent).toBe(0);
    expect(queue.size).toBe(0);
    expect(queue.counters.stale).toBe(100);
  });

  test("serializes sends, limits cadence and does not retry ambiguous failure", async () => {
    let now = START;
    const queue = new VoteQueue({ twitch: "room" }, START, () => now);
    queue.accept(message());
    queue.accept(message({ id: "two", author: "other", text: "kick" }));
    let finish!: () => void;
    const delivered: string[] = [];
    const first = queue.flush(async command => { delivered.push(command); await new Promise<void>(resolve => { finish = resolve; }); });
    now += 100;
    await queue.flush(async command => { delivered.push(command); });
    expect(delivered).toEqual(["up"]);
    finish(); await first;
    await queue.flush(async command => { delivered.push(command); throw new Error("uncertain delivery"); });
    now += 100;
    await queue.flush(async command => { delivered.push(command); });
    expect(delivered).toEqual(["up", "kick"]);
    expect(queue.counters.failed).toBe(1);
    expect(queue.accept(message({ id: "two", author: "other", text: "kick" }))).toBe("duplicate");
    expect(queue.size).toBe(0);
  });

  test("platform IDs are independent and disconnect clearing drops pending commands", async () => {
    const queue = new VoteQueue({ twitch: "room", youtube: "room" }, START, () => START);
    expect(queue.accept(message())).toBe("queued");
    expect(queue.accept(message({ platform: "youtube" }))).toBe("queued");
    queue.clear();
    await queue.flush(async () => { throw new Error("must not send"); });
    expect(queue.counters.failed).toBe(0);
    expect(queue.size).toBe(0);
  });
});
