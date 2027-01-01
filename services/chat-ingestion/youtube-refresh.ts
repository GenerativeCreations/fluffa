const TOKEN_URL = "https://oauth2.googleapis.com/token";
const MAX_CREDENTIAL_LENGTH = 4_096;
const READ_SCOPES = new Set([
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/youtube",
]);
class YoutubeRefreshError extends Error {}

export type YoutubeGrant = {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
};
export type PersistYoutubeGrant = (grant: YoutubeGrant, signal: AbortSignal) => Promise<void>;

const validSecret = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_CREDENTIAL_LENGTH;

export function parseYoutubeGrant(value: unknown): YoutubeGrant {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("A valid YouTube authorization grant is required");
  const row = value as Record<string, unknown>;
  if (!validSecret(row.accessToken) || !validSecret(row.refreshToken)
    || typeof row.expiresAtMs !== "number" || !Number.isSafeInteger(row.expiresAtMs) || row.expiresAtMs <= 0)
    throw new Error("A valid YouTube authorization grant is required");
  return { accessToken: row.accessToken, refreshToken: row.refreshToken, expiresAtMs: row.expiresAtMs };
}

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

export function createYoutubeGrantManager(options: {
  clientId: string;
  clientSecret?: string;
  initialGrant: YoutubeGrant;
  persistGrant: PersistYoutubeGrant;
  signal: AbortSignal;
  fetcher?: typeof fetch;
  now?: () => number;
}) {
  if (!validSecret(options.clientId)
    || (options.clientSecret !== undefined && !validSecret(options.clientSecret)))
    throw new Error("Supply valid YouTube application credentials");
  let grant = parseYoutubeGrant(options.initialGrant);
  let inFlight: Promise<string> | undefined;
  let terminal = false;
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;

  async function rotate(rejectedAccessToken: string): Promise<string> {
    const signal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]);
    signal.throwIfAborted();
    const current = grant;
    if (current.accessToken !== rejectedAccessToken && current.expiresAtMs > now()) return current.accessToken;
    const body = new URLSearchParams({ client_id: options.clientId, grant_type: "refresh_token",
      refresh_token: current.refreshToken });
    if (options.clientSecret) body.set("client_secret", options.clientSecret);
    let response: Response;
    try {
      response = await withCancellation(Promise.resolve().then(() => fetcher(TOKEN_URL, {
        method: "POST", redirect: "error",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(), signal,
      })), signal);
    } catch {
      terminal = true; signal.throwIfAborted();
      throw new YoutubeRefreshError("YouTube authorization refresh failed; ingestion has stopped");
    }
    if (response.status >= 400 && response.status < 500) {
      terminal = true;
      throw new YoutubeRefreshError("YouTube authorization is no longer refreshable; user consent is required");
    }
    if (response.status !== 200) {
      terminal = true;
      throw new YoutubeRefreshError("YouTube authorization refresh failed; ingestion has stopped");
    }
    let raw: unknown;
    try { raw = await withCancellation(Promise.resolve().then(() => response.json()), signal); }
    catch {
      terminal = true; signal.throwIfAborted();
      throw new YoutubeRefreshError("YouTube returned an invalid refreshed authorization; ingestion has stopped");
    }
    const row = raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? raw as Record<string, unknown> : {};
    const expiresIn = row.expires_in;
    const refreshedToken = row.refresh_token === undefined ? current.refreshToken : row.refresh_token;
    const scopes = typeof row.scope === "string" ? row.scope.split(" ").filter(Boolean) : undefined;
    if (!validSecret(row.access_token) || !validSecret(refreshedToken)
      || row.access_token === current.accessToken
      || typeof expiresIn !== "number" || !Number.isSafeInteger(expiresIn) || expiresIn <= 0
      || typeof row.token_type !== "string" || row.token_type.toLowerCase() !== "bearer"
      || (row.scope !== undefined && (!scopes || !scopes.some(scope => READ_SCOPES.has(scope))))) {
      terminal = true;
      throw new YoutubeRefreshError("YouTube returned an invalid refreshed authorization; ingestion has stopped");
    }
    const expiresAtMs = now() + expiresIn * 1_000;
    if (!Number.isSafeInteger(expiresAtMs)) {
      terminal = true;
      throw new YoutubeRefreshError("YouTube returned an invalid refreshed authorization; ingestion has stopped");
    }
    const next = { accessToken: row.access_token, refreshToken: refreshedToken, expiresAtMs };
    try {
      await withCancellation(Promise.resolve().then(() => options.persistGrant(next, signal)), signal);
    } catch {
      terminal = true; signal.throwIfAborted();
      throw new YoutubeRefreshError("YouTube refreshed authorization could not be stored; ingestion has stopped");
    }
    grant = next;
    return next.accessToken;
  }

  async function refreshAccessToken(rejectedAccessToken: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted(); options.signal.throwIfAborted();
    if (terminal) throw new Error("YouTube authorization is unavailable; ingestion has stopped");
    if (grant.accessToken !== rejectedAccessToken && grant.expiresAtMs > now()) return grant.accessToken;
    if (!inFlight) {
      const pending = rotate(rejectedAccessToken).catch(error => {
        terminal = true;
        if (error instanceof YoutubeRefreshError) throw error;
        throw new YoutubeRefreshError("YouTube authorization refresh failed; ingestion has stopped");
      });
      inFlight = pending;
      void pending.then(
        () => { if (inFlight === pending) inFlight = undefined; },
        () => { if (inFlight === pending) inFlight = undefined; },
      );
      pending.catch(() => {});
    }
    return withCancellation(inFlight, signal);
  }

  return {
    getAccessToken: async (signal: AbortSignal): Promise<string> => {
      signal.throwIfAborted(); options.signal.throwIfAborted();
      if (terminal) throw new Error("YouTube authorization is unavailable; ingestion has stopped");
      return grant.expiresAtMs <= now() ? refreshAccessToken(grant.accessToken, signal) : grant.accessToken;
    },
    refreshAccessToken,
  };
}
