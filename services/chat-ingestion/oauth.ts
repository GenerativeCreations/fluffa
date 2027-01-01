import { randomBytes, createHash } from "node:crypto";
import { validateTwitchToken } from "./twitch-auth";
import { parseTwitchGrant, type TwitchGrant } from "./twitch-refresh";
import { parseYoutubeGrant, type YoutubeGrant } from "./youtube-refresh";

export class ChatConsentDeclinedError extends Error {}

export type ChatProvider = "twitch" | "youtube";
export const YOUTUBE_READ_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const invalid = () => new Error("Chat authorization failed; check app, consent, read scope and redirect configuration");
const secret = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 4096 && !/[\s\u0000-\u001f\u007f]/.test(value);

export function validateConsentRedirect(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw invalid(); }
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port
    || Number(url.port) < 1024 || ["3001", "3052"].includes(url.port) || url.pathname !== "/oauth/callback"
    || value !== `http://127.0.0.1:${url.port}/oauth/callback`) throw invalid();
  return url;
}

/** Pure callback validation: no state/code/body is ever included in an error. */
export function parseConsentCallback(target: string, state: string): string {
  try {
    if (!target.startsWith("/oauth/callback?") || target.length > 8192 || /[\u0000-\u0020\u007f#]/.test(target)) throw invalid();
    const url = new URL(target, "http://127.0.0.1");
    if (url.pathname !== "/oauth/callback" || url.searchParams.getAll("state").length !== 1
      || url.searchParams.get("state") !== state) throw invalid();
    if (url.searchParams.has("error")) throw new ChatConsentDeclinedError("Chat consent was declined");
    if (url.searchParams.getAll("code").length !== 1 || !secret(url.searchParams.get("code"))) throw invalid();
    return url.searchParams.get("code")!;
  } catch (error) { if (error instanceof ChatConsentDeclinedError) throw error; throw invalid(); }
}

async function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => { signal.removeEventListener("abort", stop); reject(invalid()); };
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) { stop(); return; }
    work.then(value => { signal.removeEventListener("abort", stop); resolve(value); },
      () => { signal.removeEventListener("abort", stop); reject(invalid()); });
  });
}

/** Construct only. The caller must separately request human browser consent. */
export function createChatConsent(options: {
  provider: ChatProvider; clientId: string; clientSecret?: string; redirectUri: string; userId?: string;
  fetcher?: typeof fetch; now?: () => number;
}) {
  validateConsentRedirect(options.redirectUri);
  if (options.provider !== "twitch" && options.provider !== "youtube") throw invalid();
  if (options.provider === "twitch") {
    if (!/^[A-Za-z0-9]{8,64}$/.test(options.clientId) || !secret(options.clientSecret)
      || !/^[1-9][0-9]{0,24}$/.test(options.userId ?? "")) throw invalid();
  } else if (!/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(options.clientId)
    || (options.clientSecret !== undefined && !secret(options.clientSecret))) throw invalid();
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const authorization = new URL(options.provider === "twitch" ? "https://id.twitch.tv/oauth2/authorize" : "https://accounts.google.com/o/oauth2/v2/auth");
  authorization.search = new URLSearchParams({ client_id: options.clientId, redirect_uri: options.redirectUri,
    response_type: "code", state, scope: options.provider === "twitch" ? "user:read:chat" : YOUTUBE_READ_SCOPE }).toString();
  if (options.provider === "twitch") authorization.searchParams.set("force_verify", "true");
  else {
    authorization.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    authorization.searchParams.set("code_challenge_method", "S256");
    authorization.searchParams.set("access_type", "offline"); authorization.searchParams.set("prompt", "consent");
    authorization.searchParams.set("include_granted_scopes", "false");
  }
  let used = false;
  return {
    // State is a nonce, not an access credential; verifier and tokens stay private.
    authorizationUrl: authorization.href,
    state,
    async exchange(code: string, parentSignal: AbortSignal): Promise<TwitchGrant | YoutubeGrant> {
      if (used || !secret(code)) throw invalid(); used = true;
      const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(10_000)]);
      try {
        const body = new URLSearchParams({ client_id: options.clientId, code, redirect_uri: options.redirectUri, grant_type: "authorization_code" });
        if (options.clientSecret) body.set("client_secret", options.clientSecret);
        if (options.provider === "youtube") body.set("code_verifier", verifier);
        const response = await bounded(Promise.resolve().then(() => (options.fetcher ?? fetch)(
          options.provider === "twitch" ? "https://id.twitch.tv/oauth2/token" : "https://oauth2.googleapis.com/token",
          { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString(), redirect: "error", signal })), signal);
        if (response.status !== 200) throw invalid();
        const reader = response.body?.getReader(); if (!reader) throw invalid();
        let data = "", bytes = 0; const decoder = new TextDecoder("utf-8", { fatal: true });
        try {
          while (true) {
            const part = await bounded(reader.read(), signal); if (part.done) break;
            bytes += part.value.byteLength; if (bytes > 16_384) throw invalid();
            data += decoder.decode(part.value, { stream: true });
          }
          data += decoder.decode();
        } finally { void reader.cancel().catch(() => {}); }
        const raw = JSON.parse(data);
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || !secret(raw.access_token) || !secret(raw.refresh_token)
          || !Number.isSafeInteger(raw.expires_in) || raw.expires_in <= 0 || raw.token_type?.toLowerCase() !== "bearer") throw invalid();
        if (options.provider === "twitch") {
          if (!Array.isArray(raw.scope) || raw.scope.length !== 1 || raw.scope[0] !== "user:read:chat") throw invalid();
          const grant = parseTwitchGrant({ accessToken: raw.access_token, refreshToken: raw.refresh_token });
          await bounded(validateTwitchToken({ accessToken: grant.accessToken, clientId: options.clientId, userId: options.userId!, signal, fetcher: options.fetcher }), signal);
          return grant;
        }
        if (raw.scope !== YOUTUBE_READ_SCOPE) throw invalid();
        return parseYoutubeGrant({ accessToken: raw.access_token, refreshToken: raw.refresh_token,
          expiresAtMs: (options.now ?? Date.now)() + raw.expires_in * 1000 });
      } catch { throw invalid(); }
    },
  };
}
