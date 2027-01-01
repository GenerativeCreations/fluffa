const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const MAX_CREDENTIAL_LENGTH = 4_096;
class TwitchRefreshError extends Error {}

export type TwitchGrant = {
  accessToken: string;
  refreshToken: string;
};

export type PersistTwitchGrant = (grant: TwitchGrant, signal: AbortSignal) => Promise<void>;

const validSecret = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_CREDENTIAL_LENGTH;

export function parseTwitchGrant(value: unknown): TwitchGrant {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("A valid Twitch authorization grant is required");
  const row = value as Record<string, unknown>;
  if (!validSecret(row.accessToken) || !validSecret(row.refreshToken))
    throw new Error("A valid Twitch authorization grant is required");
  return { accessToken: row.accessToken, refreshToken: row.refreshToken };
}

function cancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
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

export function createTwitchGrantManager(options: {
  clientId: string;
  clientSecret?: string;
  initialGrant: TwitchGrant;
  persistGrant: PersistTwitchGrant;
  signal: AbortSignal;
  fetcher?: typeof fetch;
}) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(options.clientId)
    || (options.clientSecret !== undefined && !validSecret(options.clientSecret)))
    throw new Error("Supply valid Twitch application credentials");
  let grant = parseTwitchGrant(options.initialGrant);
  let inFlight: Promise<string> | undefined;
  let terminal = false;
  const fetcher = options.fetcher ?? fetch;

  async function rotate(rejectedAccessToken: string): Promise<string> {
    const signal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]);
    signal.throwIfAborted();
    const current = grant;
    if (current.accessToken !== rejectedAccessToken) return current.accessToken;
    const body = new URLSearchParams({
      client_id: options.clientId,
      grant_type: "refresh_token",
      refresh_token: current.refreshToken,
    });
    if (options.clientSecret) body.set("client_secret", options.clientSecret);
    let response: Response;
    try {
      response = await cancelled(Promise.resolve().then(() => fetcher(TOKEN_URL, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal,
      })), signal);
    } catch {
      terminal = true;
      signal.throwIfAborted();
      throw new TwitchRefreshError("Twitch authorization refresh failed; ingestion has stopped");
    }
    if (response.status >= 400 && response.status < 500) {
      terminal = true;
      throw new TwitchRefreshError("Twitch authorization is no longer refreshable; user consent is required");
    }
    if (response.status !== 200) {
      terminal = true;
      throw new TwitchRefreshError("Twitch authorization refresh failed; ingestion has stopped");
    }
    let raw: unknown;
    try { raw = await cancelled(Promise.resolve().then(() => response.json()), signal); }
    catch {
      terminal = true;
      signal.throwIfAborted();
      throw new TwitchRefreshError("Twitch returned an invalid refreshed authorization; ingestion has stopped");
    }
    const row = raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? raw as Record<string, unknown> : {};
    if (!validSecret(row.access_token) || !validSecret(row.refresh_token)
      || row.access_token === current.accessToken
      || !Array.isArray(row.scope) || !row.scope.includes("user:read:chat")
      || typeof row.expires_in !== "number" || !Number.isInteger(row.expires_in) || row.expires_in <= 0
      || typeof row.token_type !== "string" || row.token_type.toLowerCase() !== "bearer") {
      terminal = true;
      throw new TwitchRefreshError("Twitch returned an invalid refreshed authorization; ingestion has stopped");
    }
    const next = { accessToken: row.access_token, refreshToken: row.refresh_token };
    try {
      // The rotated refresh token may invalidate the old one. Commit it before publishing access.
      await cancelled(Promise.resolve().then(() => options.persistGrant(next, signal)), signal);
    } catch {
      terminal = true;
      signal.throwIfAborted();
      throw new TwitchRefreshError("Twitch refreshed authorization could not be stored; ingestion has stopped");
    }
    grant = next;
    return next.accessToken;
  }

  return {
    getAccessToken: async (signal: AbortSignal): Promise<string> => {
      signal.throwIfAborted(); options.signal.throwIfAborted();
      if (terminal) throw new Error("Twitch authorization is unavailable; ingestion has stopped");
      return grant.accessToken;
    },
    refreshAccessToken: async (rejectedAccessToken: string, signal: AbortSignal): Promise<string> => {
      signal.throwIfAborted(); options.signal.throwIfAborted();
      if (terminal) throw new Error("Twitch authorization is unavailable; ingestion has stopped");
      if (grant.accessToken !== rejectedAccessToken) return grant.accessToken;
      if (!inFlight) {
        const pending = rotate(rejectedAccessToken).catch(error => {
          terminal = true;
          if (error instanceof TwitchRefreshError) throw error;
          throw new TwitchRefreshError("Twitch authorization refresh failed; ingestion has stopped");
        });
        inFlight = pending;
        void pending.then(
          () => { if (inFlight === pending) inFlight = undefined; },
          () => { if (inFlight === pending) inFlight = undefined; },
        );
        // A cancelled caller may stop awaiting; retain a handler for the shared operation.
        inFlight.catch(() => {});
      }
      return cancelled(inFlight, signal);
    },
  };
}
