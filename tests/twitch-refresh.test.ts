import { expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createTwitchGrantFileStore } from "../services/chat-ingestion/twitch-grant-store";
import { createTwitchGrantManager, type TwitchGrant } from "../services/chat-ingestion/twitch-refresh";

const CLIENT_ID = "abcdefgh";
const initial = { accessToken: "old-access", refreshToken: "old%refresh/+=" };
const rotated = {
  access_token: "new-access", refresh_token: "new-refresh", expires_in: 3_600,
  scope: ["user:read:chat"], token_type: "bearer",
};
const until = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error("Refresh lifecycle did not advance");
};

test("concurrent 401s share one form-encoded refresh and expose it only after persistence", async () => {
  const controller = new AbortController();
  let requests = 0, persisted: TwitchGrant | undefined, releasePersist = () => {};
  const requestBodies: string[] = [];
  const manager = createTwitchGrantManager({ clientId: CLIENT_ID, clientSecret: "client+/secret", initialGrant: initial,
    signal: controller.signal,
    fetcher: (async (url, init) => {
      requests++; expect(String(url)).toBe("https://id.twitch.tv/oauth2/token");
      expect(init?.method).toBe("POST"); expect(init?.redirect).toBe("error");
      expect(init?.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
      requestBodies.push(String(init?.body)); return Response.json(rotated);
    }) as typeof fetch,
    persistGrant: async grant => {
      persisted = grant;
      await new Promise<void>(resolve => { releasePersist = resolve; });
    },
  });
  const caller = new AbortController().signal;
  const first = manager.refreshAccessToken(initial.accessToken, caller);
  const second = manager.refreshAccessToken(initial.accessToken, caller);
  await until(() => persisted !== undefined);
  expect(requests).toBe(1);
  expect(await manager.getAccessToken(caller)).toBe(initial.accessToken);
  const form = new URLSearchParams(requestBodies[0]);
  expect(Object.fromEntries(form)).toEqual({ client_id: CLIENT_ID, grant_type: "refresh_token",
    refresh_token: initial.refreshToken, client_secret: "client+/secret" });
  releasePersist();
  expect(await Promise.all([first, second])).toEqual([rotated.access_token, rotated.access_token]);
  expect(await manager.getAccessToken(caller)).toBe(rotated.access_token);
  expect(persisted).toEqual({ accessToken: rotated.access_token, refreshToken: rotated.refresh_token });
});

test("persistence failure is terminal and cannot retry an obsolete rotated grant", async () => {
  const secret = "never-print-refresh-secret";
  let requests = 0, stores = 0;
  const signal = new AbortController().signal;
  const manager = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal,
    fetcher: (async () => { requests++; return Response.json({ ...rotated, refresh_token: secret }); }) as typeof fetch,
    persistGrant: async () => { stores++; throw new Error(`disk echoed ${secret}`); },
  });
  let reason = "";
  try { await manager.refreshAccessToken(initial.accessToken, signal); }
  catch (error) { reason = String(error); }
  expect(reason).toContain("could not be stored"); expect(reason).not.toContain(secret);
  await expect(manager.refreshAccessToken(initial.accessToken, signal)).rejects.toThrow("unavailable");
  await expect(manager.getAccessToken(signal)).rejects.toThrow("unavailable");
  expect({ requests, stores }).toEqual({ requests: 1, stores: 1 });
});

test("revoked, malformed and transient refresh failures are sanitized and never loop", async () => {
  const cases: Array<{ response: Response; expected: string }> = [
    { response: Response.json({ message: "secret revoked" }, { status: 401 }), expected: "consent is required" },
    { response: Response.json({ message: "secret invalid" }, { status: 400 }), expected: "consent is required" },
    { response: Response.json({ ...rotated, scope: [] }), expected: "invalid refreshed authorization" },
    { response: Response.json({ message: "secret outage" }, { status: 503 }), expected: "refresh failed" },
  ];
  for (const entry of cases) {
    let requests = 0, stores = 0, reason = "";
    const signal = new AbortController().signal;
    const manager = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal,
      fetcher: (async () => { requests++; return entry.response; }) as typeof fetch,
      persistGrant: async () => { stores++; },
    });
    try { await manager.refreshAccessToken(initial.accessToken, signal); }
    catch (error) { reason = String(error); }
    expect(reason).toContain(entry.expected); expect(reason).not.toContain("secret");
    expect(requests).toBe(1); expect(stores).toBe(0);
    await expect(manager.refreshAccessToken(initial.accessToken, signal)).rejects.toThrow("unavailable");
    expect(requests).toBe(1);
  }
  const secret = "network-error-secret";
  const signal = new AbortController().signal;
  const rejected = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal,
    fetcher: (async () => { throw new Error(secret); }) as typeof fetch, persistGrant: async () => {},
  });
  let reason = "";
  try { await rejected.refreshAccessToken(initial.accessToken, signal); }
  catch (error) { reason = String(error); }
  expect(reason).toContain("refresh failed"); expect(reason).not.toContain(secret);
  await expect(rejected.getAccessToken(signal)).rejects.toThrow("unavailable");
  const malformed = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal,
    fetcher: (async () => ({ get status() { throw new Error(secret); } }) as Response) as typeof fetch,
    persistGrant: async () => {},
  });
  reason = "";
  try { await malformed.refreshAccessToken(initial.accessToken, signal); }
  catch (error) { reason = String(error); }
  expect(reason).toContain("refresh failed"); expect(reason).not.toContain(secret);
  await expect(malformed.getAccessToken(signal)).rejects.toThrow("unavailable");
});

test("caller cancellation returns promptly while the bounded shared refresh can finish safely", async () => {
  const owner = new AbortController(), caller = new AbortController();
  let requested = false, releaseResponse = () => {}, stores = 0;
  const manager = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal: owner.signal,
    fetcher: (async () => {
      requested = true;
      await new Promise<void>(resolve => { releaseResponse = resolve; });
      return Response.json(rotated);
    }) as typeof fetch,
    persistGrant: async () => { stores++; },
  });
  const refresh = manager.refreshAccessToken(initial.accessToken, caller.signal);
  await until(() => requested); caller.abort();
  await expect(refresh).rejects.toThrow();
  releaseResponse();
  await until(() => stores === 1);
  expect(await manager.getAccessToken(owner.signal)).toBe(rotated.access_token);
});

test("session cancellation interrupts an uncooperative persistence boundary and never reuses the old grant", async () => {
  const owner = new AbortController(), caller = new AbortController();
  let persisting = false;
  const manager = createTwitchGrantManager({ clientId: CLIENT_ID, initialGrant: initial, signal: owner.signal,
    fetcher: (async () => Response.json(rotated)) as typeof fetch,
    persistGrant: async () => { persisting = true; return new Promise<void>(() => {}); },
  });
  const refresh = manager.refreshAccessToken(initial.accessToken, caller.signal);
  await until(() => persisting); owner.abort();
  await expect(refresh).rejects.toThrow();
  await expect(manager.getAccessToken(caller.signal)).rejects.toThrow();
});

test("grant-file store enforces owner-only input and atomically saves rotations", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fluffa-twitch-grant-"));
  const path = join(directory, "grant.json"), link = join(directory, "grant-link.json");
  const fifo = join(directory, "grant-fifo"), oversized = join(directory, "grant-oversized.json");
  const signal = new AbortController().signal;
  try {
    await chmod(directory, 0o700);
    await writeFile(path, JSON.stringify(initial), { mode: 0o600 });
    const store = createTwitchGrantFileStore(path);
    expect(await store.load(signal)).toEqual(initial);
    const next = { accessToken: rotated.access_token, refreshToken: rotated.refresh_token };
    await store.save(next, signal);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(next);
    expect((await stat(path)).mode & 0o077).toBe(0);
    await chmod(path, 0o644);
    await expect(store.load(signal)).rejects.toThrow("owner-only");
    await chmod(path, 0o600); await symlink(path, link);
    await expect(createTwitchGrantFileStore(link).load(signal)).rejects.toThrow("owner-only");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    await expect(createTwitchGrantFileStore(fifo).load(signal)).rejects.toThrow("owner-only");
    await writeFile(oversized, "x".repeat(16_385), { mode: 0o600 });
    await expect(createTwitchGrantFileStore(oversized).load(signal)).rejects.toThrow("owner-only");
    await chmod(directory, 0o722);
    await expect(store.save(next, signal)).rejects.toThrow("owner-controlled");
    expect(() => createTwitchGrantFileStore("relative/grant.json")).toThrow("absolute path");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
