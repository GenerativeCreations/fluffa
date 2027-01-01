import { setTimeout as sleep } from "node:timers/promises";

const VALIDATE_URL = "https://id.twitch.tv/oauth2/validate";
const HOUR_MS = 60 * 60 * 1_000;
const INVALID_TOKEN = "Twitch authorization could not be validated for the configured app, user and chat-read scope";
type RefreshAccessToken = (rejectedAccessToken: string, signal: AbortSignal) => Promise<string>;

class RejectedTwitchTokenError extends Error {}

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

export async function validateTwitchToken(options: {
  accessToken: string;
  clientId: string;
  userId: string;
  signal: AbortSignal;
  fetcher?: typeof fetch;
}): Promise<void> {
  options.signal.throwIfAborted();
  if (!options.accessToken || options.accessToken.length > 4_096)
    throw new Error("Twitch user authorization is required");
  try {
    const response = await (options.fetcher ?? fetch)(VALIDATE_URL, {
      headers: { Authorization: `OAuth ${options.accessToken}` },
      redirect: "error",
      signal: AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]),
    });
    if (response.status === 401) throw new RejectedTwitchTokenError(INVALID_TOKEN);
    if (response.status !== 200) throw new Error("Invalid authorization response");
    const grant: unknown = await response.json();
    if (grant === null || typeof grant !== "object" || Array.isArray(grant))
      throw new Error("Invalid authorization response");
    const row = grant as Record<string, unknown>;
    if (row.client_id !== options.clientId || row.user_id !== options.userId
      || !Array.isArray(row.scopes) || !row.scopes.includes("user:read:chat")
      || typeof row.expires_in !== "number" || !Number.isInteger(row.expires_in) || row.expires_in <= 0)
      throw new Error("Invalid authorization response");
  } catch (error) {
    options.signal.throwIfAborted();
    // Provider responses can echo credentials. Never forward their body or exception.
    if (error instanceof RejectedTwitchTokenError) throw error;
    throw new Error(INVALID_TOKEN);
  }
}

export async function runValidatedTwitchSession<T>(options: {
  clientId: string;
  userId: string;
  signal: AbortSignal;
  getAccessToken: (signal: AbortSignal) => Promise<string>;
  refreshAccessToken?: RefreshAccessToken;
  work: (context: {
    signal: AbortSignal;
    getAccessToken: (signal: AbortSignal) => Promise<string>;
    refreshAccessToken?: RefreshAccessToken;
  }) => Promise<T>;
  fetcher?: typeof fetch;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}): Promise<T | undefined> {
  if (options.signal.aborted) return undefined;
  const controller = new AbortController();
  const signal = AbortSignal.any([options.signal, controller.signal]);
  const wait = options.wait ?? (async (milliseconds, stop) => { await sleep(milliseconds, undefined, { signal: stop }); });
  let validatedToken = "";
  let validationGeneration = 0;
  async function refreshAndValidate(rejectedToken: string, requestSignal: AbortSignal): Promise<string> {
    if (!options.refreshAccessToken) throw new Error(INVALID_TOKEN);
    try {
      const token = await withCancellation(
        Promise.resolve().then(() => options.refreshAccessToken!(rejectedToken, requestSignal)),
        requestSignal,
      );
      const candidateGeneration = ++validationGeneration;
      await validateTwitchToken({ ...options, accessToken: token, signal: requestSignal });
      if (validationGeneration === candidateGeneration) validatedToken = token;
      return token;
    } catch {
      requestSignal.throwIfAborted();
      throw new Error("Twitch authorization refresh failed; ingestion has stopped");
    }
  }
  async function validate(): Promise<void> {
    // A supplied credential callback receives a finite lifetime too.
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    let removeAbort = () => {};
    const aborted = new Promise<never>((_resolve, reject) => {
      const stop = () => reject(new Error("Twitch credential validation was cancelled or timed out"));
      requestSignal.addEventListener("abort", stop, { once: true });
      removeAbort = () => requestSignal.removeEventListener("abort", stop);
      if (requestSignal.aborted) stop();
    });
    try {
      const observedGeneration = validationGeneration;
      let token = await Promise.race([
        Promise.resolve().then(() => options.getAccessToken(requestSignal)), aborted,
      ]);
      try {
        await validateTwitchToken({ ...options, accessToken: token, signal: requestSignal });
      } catch (error) {
        if (!(error instanceof RejectedTwitchTokenError) || !options.refreshAccessToken) throw error;
        token = await refreshAndValidate(token, requestSignal);
      }
      // A slower validation of an older token cannot overwrite a newer completed refresh.
      if (validationGeneration === observedGeneration) {
        validatedToken = token;
        validationGeneration++;
      }
    } catch {
      if (signal.aborted) signal.throwIfAborted();
      throw new Error("Twitch authorization validation failed; ingestion has stopped");
    } finally { removeAbort(); }
  }
  let work: Promise<T> | undefined;
  let monitor: Promise<never> | undefined;
  try {
    await validate();
    if (signal.aborted) return undefined;
    work = Promise.resolve().then(() => options.work({
      signal,
      getAccessToken: async caller => {
        caller.throwIfAborted(); signal.throwIfAborted();
        return validatedToken;
      },
      refreshAccessToken: options.refreshAccessToken
        ? (rejectedToken, caller) => refreshAndValidate(rejectedToken,
          AbortSignal.any([signal, caller, AbortSignal.timeout(10_000)]))
        : undefined,
    }));
    monitor = (async (): Promise<never> => {
      while (!signal.aborted) {
        await wait(HOUR_MS, signal);
        signal.throwIfAborted();
        await validate();
      }
      throw new Error("Twitch authorization monitor stopped");
    })();
    return await Promise.race([work, monitor]);
  } catch (error) {
    if (options.signal.aborted) return undefined;
    throw error;
  } finally {
    controller.abort();
    // Both branches must observe the signal; never leave the bridge alive after revocation.
    await Promise.allSettled([...(work ? [work] : []), ...(monitor ? [monitor] : [])]);
  }
}
