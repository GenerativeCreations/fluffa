import { test, expect } from "bun:test";
import { mkdtemp, mkdir, readFile, stat, chmod, symlink, rm } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createChatConsent, parseConsentCallback, validateConsentRedirect, YOUTUBE_READ_SCOPE } from "../services/chat-ingestion/oauth";
import { checkInitialGrantDestination, initializeChatGrant } from "../services/chat-ingestion/initial-grant-store";
import { chatConfigurationPresence, readChatConfiguration } from "../services/chat-ingestion/configuration";

const redirectUri = "http://127.0.0.1:47620/oauth/callback";
const signal = () => new AbortController().signal;
const youtube = { provider: "youtube" as const, clientId: "123-fixture.apps.googleusercontent.com", redirectUri };
const twitch = { provider: "twitch" as const, clientId: "fixtureApp123", clientSecret: "fixture-secret", userId: "42", redirectUri };
const googleBody = () => ({ access_token: "fixture-access", refresh_token: "fixture-refresh", expires_in: 3600,
  token_type: "Bearer", scope: YOUTUBE_READ_SCOPE });

test("consent construction is offline, read-only, unpredictable and uses Google S256 PKCE", async () => {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const attempt = createChatConsent({ ...youtube, now: () => 1000, fetcher: (async (url, init) => {
    expect(init?.redirect).toBe("error"); expect(init?.method).toBe("POST");
    calls.push({ url: String(url), body: new URLSearchParams(String(init?.body)) });
    return Response.json(googleBody());
  }) as typeof fetch });
  const auth = new URL(attempt.authorizationUrl);
  expect(calls.length).toBe(0); expect(auth.origin).toBe("https://accounts.google.com");
  expect(auth.searchParams.get("scope")).toBe(YOUTUBE_READ_SCOPE);
  expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
  expect(auth.searchParams.get("access_type")).toBe("offline");
  expect(auth.searchParams.has("client_secret")).toBe(false); expect(auth.searchParams.has("code_verifier")).toBe(false);
  expect(attempt.state.length).toBe(43); expect(createChatConsent(youtube).state).not.toBe(attempt.state);
  const grant = await attempt.exchange("fixture-code", signal());
  expect(grant).toEqual({ accessToken: "fixture-access", refreshToken: "fixture-refresh", expiresAtMs: 3601000 });
  expect(calls[0].url).toBe("https://oauth2.googleapis.com/token");
  const verifier = calls[0].body.get("code_verifier")!;
  expect(auth.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
  expect(calls[0].url).not.toContain("fixture-code");
  await expect(attempt.exchange("fixture-code", signal())).rejects.toThrow("authorization failed");
  expect(calls.length).toBe(1);
});

test("Twitch confidential consent validates exact app/user and never requests chat writing", async () => {
  let calls = 0;
  const attempt = createChatConsent({ ...twitch, fetcher: (async (url, init) => {
    calls++;
    if (String(url).endsWith("/validate")) {
      expect((init?.headers as Record<string,string>).Authorization).toBe("OAuth fixture-access");
      return Response.json({ client_id: twitch.clientId, user_id: twitch.userId, scopes: ["user:read:chat"], expires_in: 3600 });
    }
    const form = new URLSearchParams(String(init?.body));
    expect(form.get("client_secret")).toBe("fixture-secret"); expect(form.get("grant_type")).toBe("authorization_code");
    return Response.json({ ...googleBody(), scope: ["user:read:chat"] });
  }) as typeof fetch });
  expect(new URL(attempt.authorizationUrl).searchParams.get("scope")).toBe("user:read:chat");
  expect(attempt.authorizationUrl).not.toContain("fixture-secret");
  expect(await attempt.exchange("fixture-code", signal())).toEqual({ accessToken: "fixture-access", refreshToken: "fixture-refresh" });
  expect(calls).toBe(2);
  expect(() => createChatConsent({ ...twitch, clientSecret: undefined })).toThrow("authorization failed");
});

test("loopback consent rejects normalized hosts, protected/empty ports and CSRF/duplicate/fragment callbacks", () => {
  for (const uri of ["http://localhost:47620/oauth/callback", "http://127.1:47620/oauth/callback", "http://127.0.0.1:3001/oauth/callback",
    "http://127.0.0.1:/oauth/callback", "http://127.0.0.1:80/oauth/callback", redirectUri+"?", redirectUri+"#", "http://@127.0.0.1:47620/oauth/callback"])
    expect(() => validateConsentRedirect(uri)).toThrow("authorization failed");
  expect(parseConsentCallback("/oauth/callback?code=fixture&state=expected", "expected")).toBe("fixture");
  for (const target of ["/oauth/callback?code=fixture&state=wrong", "/oauth/callback?code=one&code=two&state=expected",
    "/oauth/callback?code=fixture&state=expected&state=expected", "/oauth/callback?code=fixture&state=expected#fragment",
    "https://evil.test/oauth/callback?code=fixture&state=expected", "/other?code=fixture&state=expected",
    "/oauth/callback?error=denied&state=expected", "/oauth/callback?code=%0Aprivate&state=expected"])
    expect(() => parseConsentCallback(target,"expected")).toThrow();
});

test("invalid/broad grants and provider-echoed secrets stay sanitized; cancellation does not strand exchange", async () => {
  for (const body of [{ ...googleBody(), scope: YOUTUBE_READ_SCOPE+" https://www.googleapis.com/auth/youtube" },
    { ...googleBody(), refresh_token: undefined }, { ...googleBody(), expires_in: Number.MAX_SAFE_INTEGER },
    { ...googleBody(), token_type: "DPoP" }]) {
    const attempt=createChatConsent({ ...youtube, fetcher: (async()=>Response.json(body)) as typeof fetch });
    await expect(attempt.exchange("fixture-code",signal())).rejects.toThrow("authorization failed");
  }
  const echo=createChatConsent({ ...youtube, fetcher: (async()=>{throw new Error("private-provider-payload");}) as typeof fetch });
  await expect(echo.exchange("fixture-code",signal())).rejects.not.toThrow("private-provider-payload");
  const stop=new AbortController();
  const stalled=createChatConsent({ ...youtube, fetcher: (()=>new Promise(()=>{})) as typeof fetch });
  const work=stalled.exchange("fixture-code",stop.signal);stop.abort();
  await expect(work).rejects.toThrow("authorization failed");
  const huge=createChatConsent({ ...youtube,fetcher:(async()=>new Response("x".repeat(20000))) as typeof fetch });
  await expect(huge.exchange("fixture-code",signal())).rejects.toThrow("authorization failed");
});

test("initial grant is exclusive0600, owner-directory only, durable and does not replace files/symlinks", async () => {
  const root=await mkdtemp(realpathSync(tmpdir())+"/fluffa-chat-oauth-fixture-");
  try {
    await chmod(root,0o700);const path=root+"/grant.json";
    await initializeChatGrant("youtube",path,{accessToken:"fixture-access",refreshToken:"fixture-refresh",expiresAtMs:5000},signal());
    expect((await stat(path)).mode&0o777).toBe(0o600);const initial=await readFile(path,"utf8");
    await expect(checkInitialGrantDestination(path)).rejects.toThrow("unused absolute file");
    await expect(initializeChatGrant("twitch",path,{accessToken:"other",refreshToken:"other"},signal())).rejects.toThrow();
    expect(await readFile(path,"utf8")).toBe(initial);
    await symlink(path,root+"/link.json");await expect(checkInitialGrantDestination(root+"/link.json")).rejects.toThrow();
    await mkdir(root+"/weak",{mode:0o755});await expect(checkInitialGrantDestination(root+"/weak/grant.json")).rejects.toThrow();
    await symlink(root,root+"/ancestor");await expect(checkInitialGrantDestination(root+"/ancestor/new.json")).rejects.toThrow();
  } finally {await rm(root,{recursive:true,force:true});}
});

test("configuration presence inspects names only; runtime rejects bad targets before any provider connection", () => {
  const names=["FLUFFA_TWITCH_GRANT_FILE","FLUFFA_TWITCH_CLIENT_ID"];
  const report=chatConfigurationPresence("twitch",names,true);
  expect(report.credentialsRead).toBe(false);expect(report.networkUsed).toBe(false);
  expect(report.missingKeys).toContain("FLUFFA_TWITCH_CLIENT_SECRET");
  const env={FLUFFA_CHAT_MATCH_URI:"ws://127.0.0.1:47621",FLUFFA_CHAT_MATCH_DATABASE:"fluffa-e2e-fixture",FLUFFA_CHAT_MATCH_ID:"9007199254740993",
    FLUFFA_YOUTUBE_LIVE_CHAT_ID:"fixture-live",FLUFFA_YOUTUBE_ACCESS_TOKEN:"fixture-token"};
  expect(readChatConfiguration("youtube",env).matchId).toBe(9007199254740993n);
  for(const uri of ["ws://db.example.test", "ws://@127.0.0.1:47621", "ws://2130706433:47621", "ws://127.0.0.1:", "wss://db.example.test?"])
    expect(()=>readChatConfiguration("youtube",{...env,FLUFFA_CHAT_MATCH_URI:uri})).toThrow();
});

test("CLI imports have no connection/signal side effects and presence commands never reveal environment values", async()=>{
  const before=process.listenerCount("SIGTERM");
  await import("../services/chat-ingestion/twitch-cli");await import("../services/chat-ingestion/youtube-cli");await import("../services/chat-ingestion/oauth-cli");
  expect(process.listenerCount("SIGTERM")).toBe(before);
  for(const [file,args] of [["oauth-cli.ts",["twitch","--prepare"]],["twitch-cli.ts",["--check-config"]],["youtube-cli.ts",["--check-config"]]] as const) {
    const child=Bun.spawn([process.execPath,`services/chat-ingestion/${file}`,...args],{stdout:"pipe",stderr:"pipe",env:{...process.env,FLUFFA_TWITCH_CLIENT_SECRET:"private-fixture-value"}});
    const stdout=await new Response(child.stdout).text(),stderr=await new Response(child.stderr).text();
    expect(await child.exited).toBe(0);expect(stdout).toContain('"credentialsRead":false');
    expect(stdout+stderr).not.toContain("private-fixture-value");
  }
});
