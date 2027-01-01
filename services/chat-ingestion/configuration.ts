import { isAbsolute } from "node:path";
import { parseChatMatchId } from "./match-target";
import type { ChatProvider } from "./oauth";

export const MATCH_KEYS = ["FLUFFA_CHAT_MATCH_URI", "FLUFFA_CHAT_MATCH_DATABASE", "FLUFFA_CHAT_MATCH_ID"];
const providerKey = (provider: ChatProvider, suffix: string) => `FLUFFA_${provider.toUpperCase()}_${suffix}`;
const required = (env: NodeJS.ProcessEnv, key: string): string => {
  const value = env[key]; if (!value || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error(`Set a valid ${key}`);
  return value;
};

export function chatConfigurationPresence(provider: ChatProvider, keys: Iterable<string>, consent = false) {
  const present = new Set(keys);
  const requiredKeys = consent
    ? [providerKey(provider, "CLIENT_ID"), providerKey(provider, "GRANT_FILE"), "FLUFFA_CHAT_OAUTH_REDIRECT_URI",
      ...(provider === "twitch" ? [providerKey(provider, "CLIENT_SECRET"), providerKey(provider, "USER_ID")] : [])]
    : [...MATCH_KEYS, ...(provider === "twitch" ? [providerKey(provider,"CLIENT_ID"),providerKey(provider,"USER_ID"),providerKey(provider,"BROADCASTER_USER_ID")]
      : [providerKey(provider,"LIVE_CHAT_ID")]),
      ...(present.has(providerKey(provider, "GRANT_FILE")) ? [providerKey(provider,"GRANT_FILE"),providerKey(provider,"CLIENT_ID")]
        : [providerKey(provider,"ACCESS_TOKEN")])];
  return { provider, status: "presence-only", missingKeys: requiredKeys.filter(key => !present.has(key)),
    valuesValidated: false, networkUsed: false, credentialsRead: false };
}

export function validateChatServerUri(value: string): void {
  if (!/^(?:ws|wss):\/\/[^/?#@]+\/?$/.test(value) || /[\s\u0000-\u001f\u007f-\u009f]/.test(value))
    throw new Error("Match server URI must be an exact WebSocket origin without whitespace, credentials, a path, query, or fragment");
  let uri: URL; try { uri = new URL(value); } catch { throw new Error("Invalid match server URI"); }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname);
  if (uri.pathname !== "/" || (uri.protocol !== "wss:" && !(uri.protocol === "ws:" && local)))
    throw new Error("Use wss:// for external match servers, or ws:// on loopback");
  // Reject empty/noncanonical ports and host spellings normalized to loopback.
  const rawAuthority = value.slice(value.indexOf("//") + 2).replace(/\/$/, "");
  if (rawAuthority.endsWith(":")) throw new Error("Invalid match server port");
  if (local && !/^(127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/.test(rawAuthority)) throw new Error("Use a canonical loopback match host");
}

export function readChatConfiguration(provider: ChatProvider, env: NodeJS.ProcessEnv) {
  const uri = required(env, MATCH_KEYS[0]); validateChatServerUri(uri);
  const database = required(env, MATCH_KEYS[1]); if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(database)) throw new Error("Invalid explicit match database");
  const matchId = parseChatMatchId(env[ MATCH_KEYS[2] ]);
  const grantPath = env[providerKey(provider,"GRANT_FILE")];
  if (grantPath && (!isAbsolute(grantPath) || /[\u0000-\u001f\u007f]/.test(grantPath))) throw new Error("Supply an absolute private grant path");
  const clientId = provider === "twitch" || grantPath ? required(env,providerKey(provider,"CLIENT_ID")) : undefined;
  let userId: string | undefined, broadcasterUserId: string | undefined, liveChatId: string | undefined;
  if (provider === "twitch") {
    userId = required(env,providerKey(provider,"USER_ID")); broadcasterUserId = required(env,providerKey(provider,"BROADCASTER_USER_ID"));
    if (!/^[1-9][0-9]{0,24}$/.test(userId) || !/^[1-9][0-9]{0,24}$/.test(broadcasterUserId) || !/^[A-Za-z0-9]{8,64}$/.test(clientId!)) throw new Error("Invalid explicit Twitch app/user/channel configuration");
  } else liveChatId = required(env,providerKey(provider,"LIVE_CHAT_ID"));
  if (!grantPath) required(env,providerKey(provider,"ACCESS_TOKEN"));
  return { uri, database, matchId, grantPath, clientId, userId, broadcasterUserId, liveChatId };
}
