import { expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createYoutubeGrantFileStore } from "../services/chat-ingestion/youtube-grant-store";
import { createYoutubeGrantManager, type YoutubeGrant } from "../services/chat-ingestion/youtube-refresh";

const NOW = 1_800_000_000_000;
const initial = { accessToken: "old-access", refreshToken: "old%refresh/+", expiresAtMs: NOW };
const response = { access_token: "new-access", expires_in: 3_600, token_type: "Bearer",
  scope: "https://www.googleapis.com/auth/youtube.readonly" };
const until = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error("YouTube refresh lifecycle did not advance");
};

test("expired concurrent grants share one form refresh and publish only after persistence", async () => {
  const owner = new AbortController(), caller = new AbortController().signal;
  let requests = 0, persisted: YoutubeGrant | undefined, releasePersist = () => {}, settled = false;
  let requestBody = "";
  const manager = createYoutubeGrantManager({ clientId: "client-id", clientSecret: "client+/secret",
    initialGrant: initial, signal: owner.signal, now: () => NOW,
    fetcher: (async (url, init) => {
      requests++; requestBody = String(init?.body);
      expect(String(url)).toBe("https://oauth2.googleapis.com/token");
      expect(init?.method).toBe("POST"); expect(init?.redirect).toBe("error");
      expect(init?.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
      return Response.json(response);
    }) as typeof fetch,
    persistGrant: async grant => { persisted = grant; await new Promise<void>(resolve => { releasePersist = resolve; }); },
  });
  const first = manager.getAccessToken(caller).finally(() => { settled = true; });
  const second = manager.getAccessToken(caller);
  await until(() => persisted !== undefined);
  expect(requests).toBe(1); expect(settled).toBeFalse();
  expect(Object.fromEntries(new URLSearchParams(requestBody))).toEqual({ client_id: "client-id",
    grant_type: "refresh_token", refresh_token: initial.refreshToken, client_secret: "client+/secret" });
  expect(persisted).toEqual({ accessToken: response.access_token, refreshToken: initial.refreshToken,
    expiresAtMs: NOW + 3_600_000 });
  releasePersist();
  expect(await Promise.all([first, second])).toEqual([response.access_token, response.access_token]);
});

test("401 rotation stores a supplied replacement refresh token and failures poison the old grant", async () => {
  const signal = new AbortController().signal;
  let stored: YoutubeGrant | undefined;
  const manager = createYoutubeGrantManager({ clientId: "client-id", initialGrant: { ...initial, expiresAtMs: NOW + 10_000 },
    signal, now: () => NOW,
    fetcher: (async () => Response.json({ ...response, refresh_token: "rotated-refresh" })) as typeof fetch,
    persistGrant: async grant => { stored = grant; },
  });
  expect(await manager.refreshAccessToken(initial.accessToken, signal)).toBe(response.access_token);
  expect(stored?.refreshToken).toBe("rotated-refresh");

  for (const failure of [
    Response.json({ error: "invalid_grant", error_description: "secret detail" }, { status: 400 }),
    Response.json({ error: "server_error", error_description: "secret detail" }, { status: 503 }),
    Response.json({ ...response, access_token: "" }),
    Response.json({ ...response, scope: "https://www.googleapis.com/auth/drive.readonly" }),
  ]) {
    let calls = 0, reason = "";
    const failed = createYoutubeGrantManager({ clientId: "client-id", initialGrant: initial, signal, now: () => NOW,
      fetcher: (async () => { calls++; return failure; }) as typeof fetch, persistGrant: async () => {},
    });
    try { await failed.getAccessToken(signal); } catch (error) { reason = String(error); }
    expect(reason).not.toContain("secret detail");
    await expect(failed.getAccessToken(signal)).rejects.toThrow("unavailable");
    expect(calls).toBe(1);
  }
  const secret = "persistence-secret";
  let reason = "";
  const unstored = createYoutubeGrantManager({ clientId: "client-id", initialGrant: initial, signal, now: () => NOW,
    fetcher: (async () => Response.json(response)) as typeof fetch,
    persistGrant: async () => { throw new Error(secret); },
  });
  try { await unstored.getAccessToken(signal); } catch (error) { reason = String(error); }
  expect(reason).toContain("could not be stored"); expect(reason).not.toContain(secret);
  await expect(unstored.getAccessToken(signal)).rejects.toThrow("unavailable");
});

test("caller cancellation leaves shared refresh usable while session cancellation stops uncooperative persistence", async () => {
  const owner = new AbortController(), caller = new AbortController();
  let requested = false, releaseResponse = () => {}, stores = 0;
  const manager = createYoutubeGrantManager({ clientId: "client-id", initialGrant: initial, signal: owner.signal, now: () => NOW,
    fetcher: (async () => { requested = true; await new Promise<void>(resolve => { releaseResponse = resolve; });
      return Response.json(response); }) as typeof fetch,
    persistGrant: async () => { stores++; },
  });
  const cancelled = manager.getAccessToken(caller.signal);
  await until(() => requested); caller.abort(); await expect(cancelled).rejects.toThrow();
  releaseResponse(); await until(() => stores === 1);
  expect(await manager.getAccessToken(owner.signal)).toBe(response.access_token);

  const session = new AbortController(); let persisting = false;
  const stopped = createYoutubeGrantManager({ clientId: "client-id", initialGrant: initial, signal: session.signal, now: () => NOW,
    fetcher: (async () => Response.json(response)) as typeof fetch,
    persistGrant: async () => { persisting = true; return new Promise<void>(() => {}); },
  });
  const refresh = stopped.getAccessToken(new AbortController().signal);
  await until(() => persisting); session.abort(); await expect(refresh).rejects.toThrow();
});

test("grant-file store rejects unsafe inputs and durably replaces owner-only grants", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fluffa-youtube-grant-"));
  const path = join(directory, "grant.json"), link = join(directory, "grant-link.json");
  const fifo = join(directory, "grant-fifo"), oversized = join(directory, "grant-oversized.json");
  const signal = new AbortController().signal;
  try {
    await chmod(directory, 0o700); await writeFile(path, JSON.stringify(initial), { mode: 0o600 });
    const store = createYoutubeGrantFileStore(path);
    expect(await store.load(signal)).toEqual(initial);
    const next = { ...initial, accessToken: response.access_token, expiresAtMs: NOW + 3_600_000 };
    await store.save(next, signal);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(next);
    expect((await stat(path)).mode & 0o077).toBe(0);
    await chmod(path, 0o644);
    await expect(store.load(signal)).rejects.toThrow("owner-only");
    await chmod(path, 0o600);
    await symlink(path, link);
    await expect(createYoutubeGrantFileStore(link).load(signal)).rejects.toThrow("owner-only");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    await expect(createYoutubeGrantFileStore(fifo).load(signal)).rejects.toThrow("owner-only");
    await writeFile(oversized, "x".repeat(16_385), { mode: 0o600 });
    await expect(createYoutubeGrantFileStore(oversized).load(signal)).rejects.toThrow("owner-only");
    await chmod(directory, 0o722);
    await expect(store.save(next, signal)).rejects.toThrow("owner-controlled");
    expect(() => createYoutubeGrantFileStore("relative/grant.json")).toThrow("absolute path");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
