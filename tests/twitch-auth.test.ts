import { expect, test } from "bun:test";
import { runValidatedTwitchSession, validateTwitchToken } from "../services/chat-ingestion/twitch-auth";

const IDS = { clientId: "abcdefgh", userId: "456" };
const grant = { client_id: IDS.clientId, user_id: IDS.userId, scopes: ["user:read:chat"], expires_in: 3_600 };
const until = async (predicate: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error("Test lifecycle did not advance");
};
const waitForAbort = (signal: AbortSignal): Promise<void> => new Promise(resolve => {
  signal.addEventListener("abort", () => resolve(), { once: true });
  if (signal.aborted) resolve();
});

test("Twitch validation binds the token to the configured app, user and read scope", async () => {
  const signal = new AbortController().signal;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  await validateTwitchToken({ ...IDS, signal, accessToken: "test-secret", fetcher: (async (url, init) => {
    requests.push({ url: String(url), init });
    return Response.json(grant);
  }) as typeof fetch });
  expect(requests[0].url).toBe("https://id.twitch.tv/oauth2/validate");
  expect(requests[0].init?.redirect).toBe("error");
  expect(requests[0].init?.headers).toEqual({ Authorization: "OAuth test-secret" });
  for (const invalid of [
    { ...grant, client_id: "another-app" }, { ...grant, user_id: "another-user" },
    { ...grant, scopes: ["user:write:chat"] }, { ...grant, scopes: "user:read:chat" },
    { ...grant, expires_in: 0 }, { ...grant, expires_in: "3600" }, null, [],
  ]) {
    await expect(validateTwitchToken({ ...IDS, signal, accessToken: "test-secret",
      fetcher: (async () => Response.json(invalid)) as typeof fetch,
    })).rejects.toThrow("could not be validated");
  }
});

test("startup failure does not open ingestion or expose a provider-echoed token", async () => {
  let started = false;
  let error = "";
  try {
    await runValidatedTwitchSession({ ...IDS, signal: new AbortController().signal,
      getAccessToken: async () => "private-test-token",
      fetcher: (async () => Response.json({ message: "private-test-token" }, { status: 401 })) as typeof fetch,
      work: async () => { started = true; },
    });
  } catch (reason) { error = String(reason); }
  expect(started).toBeFalse();
  expect(error).toContain("authorization validation failed");
  expect(error).not.toContain("private-test-token");
});

test("hourly validation failure cancels and awaits the running bridge", async () => {
  const controller = new AbortController();
  let validateCalls = 0, releaseHour = () => {}, workStarted = false, workStopped = false;
  const delays: number[] = [];
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => "valid-test-token",
    fetcher: (async () => ++validateCalls === 1 ? Response.json(grant) : Response.json({}, { status: 401 })) as typeof fetch,
    wait: async (milliseconds, signal) => {
      delays.push(milliseconds);
      await Promise.race([new Promise<void>(resolve => { releaseHour = resolve; }), waitForAbort(signal)]);
    },
    work: async ({ signal, getAccessToken }) => {
      expect(await getAccessToken(signal)).toBe("valid-test-token");
      workStarted = true;
      await waitForAbort(signal);
      workStopped = true;
    },
  });
  try {
    await until(() => workStarted && delays.length === 1);
    expect(validateCalls).toBe(1);
    expect(delays).toEqual([3_600_000]);
    releaseHour();
    await expect(session).rejects.toThrow("authorization validation failed");
    expect(validateCalls).toBe(2);
    expect(workStopped).toBeTrue();
  } finally { controller.abort(); await session.catch(() => {}); }
});

test("normal completion and pre-cancelled startup release the monitor", async () => {
  let monitorStopped = false, lookups = 0;
  const controller = new AbortController();
  const options = { ...IDS, signal: controller.signal,
    getAccessToken: async () => { lookups++; return "test-token"; },
    fetcher: (async () => Response.json(grant)) as typeof fetch,
    wait: async (_milliseconds: number, signal: AbortSignal) => { await waitForAbort(signal); monitorStopped = true; },
    work: async () => "finished",
  };
  expect(await runValidatedTwitchSession(options)).toBe("finished");
  expect(monitorStopped).toBeTrue();
  controller.abort();
  expect(await runValidatedTwitchSession(options)).toBeUndefined();
  expect(lookups).toBe(1);
});

test("cancellation interrupts an uncooperative credential callback before ingestion", async () => {
  const controller = new AbortController();
  let requested = false, started = false;
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => { requested = true; return new Promise<string>(() => {}); },
    work: async () => { started = true; },
  });
  await until(() => requested);
  controller.abort();
  expect(await session).toBeUndefined();
  expect(started).toBeFalse();
});

test("cancellation during HTTP validation stops startup without exposing the token", async () => {
  const controller = new AbortController();
  let requested = false, fetchAborted = false, started = false;
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => "private-http-token",
    fetcher: (async (_url, init) => {
      requested = true;
      await waitForAbort(init?.signal as AbortSignal);
      fetchAborted = true;
      throw new Error("provider echoed private-http-token");
    }) as typeof fetch,
    work: async () => { started = true; },
  });
  await until(() => requested);
  controller.abort();
  expect(await session).toBeUndefined();
  expect(fetchAborted).toBeTrue();
  expect(started).toBeFalse();
});

test("normal work failure aborts and awaits the validation monitor", async () => {
  let monitorStopped = false, workStarted = false;
  const session = runValidatedTwitchSession({ ...IDS, signal: new AbortController().signal,
    getAccessToken: async () => "test-token",
    fetcher: (async () => Response.json(grant)) as typeof fetch,
    wait: async (_milliseconds, signal) => {
      await waitForAbort(signal);
      monitorStopped = true;
    },
    work: async () => {
      workStarted = true;
      throw new Error("bridge failed");
    },
  });
  await expect(session).rejects.toThrow("bridge failed");
  expect(workStarted).toBeTrue();
  expect(monitorStopped).toBeTrue();
});

test("successful periodic validation replaces the token exposed to bridge reconnects", async () => {
  const controller = new AbortController();
  const tokens = ["startup-token", "rotated-token"];
  let lookups = 0, validations = 0, releaseHour = () => {}, workStarted = false;
  let readToken: ((signal: AbortSignal) => Promise<string>) | undefined;
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => tokens[lookups++],
    fetcher: (async () => { validations++; return Response.json(grant); }) as typeof fetch,
    wait: async (_milliseconds, signal) => {
      await Promise.race([new Promise<void>(resolve => { releaseHour = resolve; }), waitForAbort(signal)]);
      // Only one scheduled validation is needed for this lifecycle assertion.
      if (validations > 1) await waitForAbort(signal);
    },
    work: async ({ signal, getAccessToken }) => {
      readToken = getAccessToken;
      workStarted = true;
      await waitForAbort(signal);
    },
  });
  try {
    await until(() => workStarted && validations === 1);
    expect(await readToken!(controller.signal)).toBe("startup-token");
    releaseHour();
    await until(() => validations === 2);
    expect(await readToken!(controller.signal)).toBe("rotated-token");
    expect(lookups).toBe(2);
  } finally {
    controller.abort();
    expect(await session).toBeUndefined();
  }
});

test("startup 401 refreshes once, validates the replacement and never returns the rejected token", async () => {
  const signal = new AbortController().signal;
  const validated: string[] = [];
  let refreshes = 0;
  const result = await runValidatedTwitchSession({ ...IDS, signal,
    getAccessToken: async () => "expired-token",
    refreshAccessToken: async (rejected, refreshSignal) => {
      expect(rejected).toBe("expired-token"); expect(refreshSignal.aborted).toBeFalse();
      refreshes++; return "refreshed-token";
    },
    fetcher: (async (_url, init) => {
      const token = new Headers(init?.headers).get("Authorization")?.replace("OAuth ", "") ?? "";
      validated.push(token);
      return token === "expired-token" ? Response.json({}, { status: 401 }) : Response.json(grant);
    }) as typeof fetch,
    wait: async (_milliseconds, waitSignal) => { await waitForAbort(waitSignal); },
    work: async auth => ({ current: await auth.getAccessToken(auth.signal),
      hasRefresh: typeof auth.refreshAccessToken === "function" }),
  });
  expect(result).toEqual({ current: "refreshed-token", hasRefresh: true });
  expect(validated).toEqual(["expired-token", "refreshed-token"]);
  expect(refreshes).toBe(1);
});

test("a delayed hourly validation cannot downgrade a token installed by subscription refresh", async () => {
  const controller = new AbortController();
  let oldValidations = 0, waits = 0, releaseHour = () => {}, releaseOldValidation = () => {}, workStarted = false;
  let authContext: { signal: AbortSignal; getAccessToken(signal: AbortSignal): Promise<string>;
    refreshAccessToken?: (rejected: string, signal: AbortSignal) => Promise<string> } | undefined;
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => "old-token",
    refreshAccessToken: async rejected => {
      expect(rejected).toBe("old-token"); return "new-token";
    },
    fetcher: (async (_url, init) => {
      const token = new Headers(init?.headers).get("Authorization")?.replace("OAuth ", "") ?? "";
      if (token === "old-token" && ++oldValidations === 2)
        await new Promise<void>(resolve => { releaseOldValidation = resolve; });
      return Response.json(grant);
    }) as typeof fetch,
    wait: async (_milliseconds, signal) => {
      waits++;
      if (waits === 1)
        await Promise.race([new Promise<void>(resolve => { releaseHour = resolve; }), waitForAbort(signal)]);
      else await waitForAbort(signal);
    },
    work: async auth => {
      authContext = auth; workStarted = true; await waitForAbort(auth.signal);
    },
  });
  try {
    await until(() => workStarted && oldValidations === 1);
    releaseHour(); await until(() => oldValidations === 2);
    expect(await authContext!.refreshAccessToken!("old-token", authContext!.signal)).toBe("new-token");
    expect(await authContext!.getAccessToken(authContext!.signal)).toBe("new-token");
    releaseOldValidation();
    await until(() => waits === 2);
    expect(await authContext!.getAccessToken(authContext!.signal)).toBe("new-token");
  } finally {
    releaseOldValidation(); controller.abort(); expect(await session).toBeUndefined();
  }
});

test("late validation of an earlier refreshed grant cannot downgrade a newer refreshed grant", async () => {
  const controller = new AbortController();
  let releaseGrantB = () => {}, grantBPending = false, workStarted = false;
  let authContext: { signal: AbortSignal; getAccessToken(signal: AbortSignal): Promise<string>;
    refreshAccessToken?: (rejected: string, signal: AbortSignal) => Promise<string> } | undefined;
  const session = runValidatedTwitchSession({ ...IDS, signal: controller.signal,
    getAccessToken: async () => "grant-a",
    refreshAccessToken: async rejected => {
      if (rejected === "grant-a") return "grant-b";
      if (rejected === "grant-b") return "grant-c";
      throw new Error("unexpected rejected grant");
    },
    fetcher: (async (_url, init) => {
      const token = new Headers(init?.headers).get("Authorization")?.replace("OAuth ", "") ?? "";
      if (token === "grant-b") {
        grantBPending = true;
        await new Promise<void>(resolve => { releaseGrantB = resolve; });
      }
      return Response.json(grant);
    }) as typeof fetch,
    wait: async (_milliseconds, signal) => { await waitForAbort(signal); },
    work: async auth => {
      authContext = auth; workStarted = true; await waitForAbort(auth.signal);
    },
  });
  try {
    await until(() => workStarted);
    const grantB = authContext!.refreshAccessToken!("grant-a", authContext!.signal);
    await until(() => grantBPending);
    expect(await authContext!.refreshAccessToken!("grant-b", authContext!.signal)).toBe("grant-c");
    expect(await authContext!.getAccessToken(authContext!.signal)).toBe("grant-c");
    releaseGrantB(); expect(await grantB).toBe("grant-b");
    expect(await authContext!.getAccessToken(authContext!.signal)).toBe("grant-c");
  } finally {
    releaseGrantB(); controller.abort(); expect(await session).toBeUndefined();
  }
});
