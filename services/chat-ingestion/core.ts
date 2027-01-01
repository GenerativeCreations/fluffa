/** Fresh channel-scoped commands; never interpret chat text as instructions or code. */
export type Platform = "twitch" | "youtube";
export type Command = "up" | "down" | "left" | "right" | "kick";
export type ChatMessage = {
  platform: Platform;
  channel: string;
  id: string;
  author: string;
  text: string;
  publishedMs: number;
};

const ALIASES: Readonly<Record<string, Command>> = {
  up: "up", w: "up", north: "up", down: "down", s: "down", south: "down",
  left: "left", a: "left", west: "left", right: "right", d: "right", east: "right",
  kick: "kick", shoot: "kick", k: "kick",
};

export function commandFromText(text: string): Command | null {
  if (text.length > 80) return null;
  const key = text.trim().toLowerCase();
  return Object.hasOwn(ALIASES, key) ? ALIASES[key] : null;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}
function str(value: unknown): string { return typeof value === "string" ? value : ""; }

export function twitchMessage(raw: unknown, channel: string): ChatMessage | null {
  const envelope = record(raw), metadata = record(envelope.metadata);
  const payload = record(envelope.payload), event = record(payload.event);
  if (metadata.message_type !== "notification" || metadata.subscription_type !== "channel.chat.message"
    || metadata.subscription_version !== "1" || event.broadcaster_user_id !== channel) return null;
  // Shared-chat notifications can originate in another broadcaster's room.
  if (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== channel) return null;
  const result: ChatMessage = {
    platform: "twitch", channel, id: str(event.message_id), author: str(event.chatter_user_id),
    text: str(record(event.message).text), publishedMs: Date.parse(str(metadata.message_timestamp)),
  };
  return result.id && result.author && Number.isFinite(result.publishedMs) ? result : null;
}

export function youtubeMessages(raw: unknown, liveChatId: string): ChatMessage[] {
  const items = record(raw).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const row = record(item), snippet = record(row.snippet);
    if (snippet.type !== "textMessageEvent" || snippet.liveChatId !== liveChatId) return [];
    const result: ChatMessage = {
      platform: "youtube", channel: liveChatId, id: str(row.id), author: str(snippet.authorChannelId),
      text: str(record(snippet.textMessageDetails).messageText), publishedMs: Date.parse(str(snippet.publishedAt)),
    };
    return result.id && result.author && Number.isFinite(result.publishedMs) ? [result] : [];
  });
}

export type Admission = "queued" | "wrong_channel" | "not_command" | "stale" | "duplicate" | "limited";
export type VoteHistory = { seen: Map<string, number>; authors: Map<string, number>; now: () => number };
/** Recent IDs/rate limits survive transport sessions; never retain pending commands. */
export function createVoteHistory(now: () => number = () => performance.now()): VoteHistory {
  return { seen: new Map(), authors: new Map(), now };
}
type QueuedVote = { command: Command; publishedMs: number };

/** Bounded, at-most-once delivery. Failed/ambiguous sends are dropped, never replayed later. */
export class VoteQueue {
  private readonly history: VoteHistory;
  private readonly pending: QueuedVote[] = [];
  private sending = false;
  private nextSendMs = 0;
  readonly counters = { queued: 0, sent: 0, stale: 0, duplicate: 0, limited: 0, failed: 0 };

  constructor(
    private readonly channels: Partial<Record<Platform, string>>,
    private readonly startedMs: number,
    private readonly now: () => number = Date.now,
    history?: VoteHistory,
  ) { this.history = history ?? createVoteHistory(now); }

  private fresh(at: number, now: number): boolean {
    return Number.isFinite(at) && at >= this.startedMs && at <= now + 1_000 && now - at <= 5_000;
  }

  accept(message: ChatMessage): Admission {
    if (!this.channels[message.platform] || this.channels[message.platform] !== message.channel) return "wrong_channel";
    const command = commandFromText(message.text);
    if (!command) return "not_command";
    const now = this.now();
    if (!this.fresh(message.publishedMs, now)) { this.counters.stale++; return "stale"; }
    // Incoming IDs remain data; separator encoding prevents collisions between channels/platforms.
    const id = JSON.stringify([message.platform, message.channel, message.id]);
    const author = JSON.stringify([message.platform, message.channel, message.author]);
    const historyNow = this.history.now();
    for (const [key, until] of this.history.seen) if (until <= historyNow) this.history.seen.delete(key);
    for (const [key, until] of this.history.authors) if (until <= historyNow) this.history.authors.delete(key);
    if (this.history.seen.has(id)) { this.counters.duplicate++; return "duplicate"; }
    if (!message.id || !message.author || this.history.seen.size >= 5_000 || this.pending.length >= 100
      || this.history.authors.has(author)) { this.counters.limited++; return "limited"; }
    this.history.seen.set(id, historyNow + 15_000);
    this.history.authors.set(author, historyNow + 500);
    this.pending.push({ command, publishedMs: message.publishedMs });
    this.counters.queued++;
    return "queued";
  }

  async flush(send: (command: Command) => Promise<void>): Promise<void> {
    if (this.sending || this.now() < this.nextSendMs) return;
    let vote: QueuedVote | undefined;
    while ((vote = this.pending.shift())) {
      if (this.fresh(vote.publishedMs, this.now())) break;
      this.counters.stale++;
    }
    if (!vote) return;
    this.sending = true;
    this.nextSendMs = this.now() + 40; // At most 25 reducer calls/second, matching the simulation rate.
    try { await send(vote.command); this.counters.sent++; }
    catch { this.counters.failed++; }
    finally { this.sending = false; }
  }

  clear(): void { this.pending.length = 0; }
  get size(): number { return this.pending.length; }
}
