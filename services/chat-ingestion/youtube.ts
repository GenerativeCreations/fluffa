import { setTimeout as sleep } from "node:timers/promises";
import { youtubeMessages, type ChatMessage } from "./core";

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject => value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};

function withCancellation<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => { signal.removeEventListener("abort", stop); reject(signal.reason); };
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) { stop(); return; }
    work.then(
      value => { signal.removeEventListener("abort", stop); resolve(value); },
      error => { signal.removeEventListener("abort", stop); reject(error); },
    );
  });
}

/** REST fallback for an explicitly selected live chat; streamList remains the preferred low-latency path. */
export async function runYoutubeChat(options: {
  liveChatId: string;
  getAccessToken: (signal: AbortSignal) => Promise<string>;
  refreshAccessToken?: (rejectedAccessToken: string, signal: AbortSignal) => Promise<string>;
  signal: AbortSignal;
  emit: (message: ChatMessage) => void;
  status?: (value: "connected" | "retrying" | "ended") => void;
  fetcher?: typeof fetch;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  if (!options.liveChatId) throw new Error("Supply one YouTube live chat ID");
  const fetcher = options.fetcher ?? fetch;
  const wait = options.wait ?? (async (ms, signal) => { await sleep(ms, undefined, { signal }); });
  let pageToken: string | undefined;
  let backoffMs = 1_000;
  try {
    while (!options.signal.aborted) {
      const requestSignal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]);
      let token: string;
      try {
        token = await withCancellation(Promise.resolve().then(() => options.getAccessToken(requestSignal)), requestSignal);
      } catch {
        if (options.signal.aborted) return;
        throw new Error("YouTube authorization is unavailable; ingestion has stopped");
      }
      if (!token || token.length > 4_096) throw new Error("YouTube access token is required");
      const url = new URL("https://www.googleapis.com/youtube/v3/liveChat/messages");
      url.searchParams.set("liveChatId", options.liveChatId);
      url.searchParams.set("part", "id,snippet");
      url.searchParams.set("maxResults", "2000");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      let response: Response | undefined, refreshed = false;
      while (true) {
        try {
          response = await withCancellation(Promise.resolve().then(() => fetcher(url, {
            headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: requestSignal,
          })), requestSignal);
        } catch {
          if (options.signal.aborted) return;
          options.status?.("retrying");
          await wait(backoffMs, options.signal); backoffMs = Math.min(backoffMs * 2, 60_000);
          response = undefined;
          break;
        }
        if (!response) break;
        if (response.status === 401 && options.refreshAccessToken && !refreshed) {
          let replacement: string;
          try {
            replacement = await withCancellation(
              Promise.resolve().then(() => options.refreshAccessToken!(token, requestSignal)), requestSignal);
          } catch {
            if (options.signal.aborted) return;
            throw new Error("YouTube authorization could not be refreshed; ingestion has stopped");
          }
          if (!replacement || replacement.length > 4_096 || replacement === token)
            throw new Error("YouTube authorization could not be refreshed; ingestion has stopped");
          token = replacement; refreshed = true; continue;
        }
        break;
      }
      if (!response) continue;
      const raw = await withCancellation(Promise.resolve().then(() => response.json()), requestSignal).catch(() => null);
      const body = object(raw), error = object(body.error);
      const errors = Array.isArray(error.errors) ? error.errors : [];
      const reason = object(errors[0]).reason;
      if (!response.ok) {
        if (reason === "liveChatEnded" || reason === "liveChatDisabled") { options.status?.("ended"); return; }
        if (response.status === 400 && (reason === "invalidPageToken" || reason === "pageTokenInvalid")) { pageToken = undefined; }
        else if (response.status !== 429 && response.status < 500 && reason !== "rateLimitExceeded") {
          // No response body, URL or credential is included in operational errors.
          throw new Error(`YouTube chat rejected the request (${response.status}); check authorization, live chat and quota`);
        }
        const retry = response.headers.get("Retry-After");
        const seconds = retry ? Number(retry) : NaN;
        const retryMs = Number.isFinite(seconds) ? seconds * 1_000 : retry ? Date.parse(retry) - Date.now() : 0;
        if (retryMs > 3_600_000) throw new Error("YouTube requested a long retry delay; stop and retry after the provider's limit resets");
        options.status?.("retrying");
        await wait(Math.max(backoffMs, Number.isFinite(retryMs) ? retryMs : 0), options.signal);
        backoffMs = Math.min(backoffMs * 2, 60_000);
        continue;
      }
      if (typeof body.offlineAt === "string") { options.status?.("ended"); return; }
      const interval = body.pollingIntervalMillis;
      if (!Number.isSafeInteger(interval) || Number(interval) < 1 || Number(interval) > 3_600_000)
        throw new Error("YouTube omitted a valid polling interval; refusing to poll rapidly");
      if (typeof body.nextPageToken !== "string" || !body.nextPageToken)
        throw new Error("YouTube omitted the continuation token");
      // The queue owns history/age and duplicate filtering, including after an invalid cursor reset.
      for (const message of youtubeMessages(raw, options.liveChatId)) options.emit(message);
      pageToken = body.nextPageToken;
      backoffMs = 1_000;
      options.status?.("connected");
      await wait(Number(interval), options.signal);
    }
  } catch (error) {
    if (!options.signal.aborted) throw error;
  }
}
