import { createServer } from "node:http";
import { ChatConsentDeclinedError, parseConsentCallback, validateConsentRedirect } from "./oauth";

/** One explicit loopback listener, with no request/credential logging or remote binds. */
export async function awaitChatConsent(options: {
  redirectUri: string; state: string; signal: AbortSignal; ready: () => void;
}): Promise<string> {
  const redirect = validateConsentRedirect(options.redirectUri);
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(5 * 60_000)]);
  signal.throwIfAborted();
  let completed = false;
  let done!: (code: string) => void, fail!: (error: Error) => void;
  const result = new Promise<string>((resolve, reject) => { done = resolve; fail = reject; });
  // A bind error can settle before listen() completes; retain a handler immediately.
  void result.catch(() => {});
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store"); response.setHeader("Connection", "close");
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const hosts = request.rawHeaders.filter((_value, i) => i % 2 === 0 && request.rawHeaders[i].toLowerCase() === "host");
    if (request.method !== "GET" || hosts.length !== 1 || request.headers.host !== redirect.host || completed) {
      response.statusCode = 400; response.end("Invalid authorization callback."); return;
    }
    try {
      const code = parseConsentCallback(request.url ?? "", options.state);
      completed = true; response.end("Authorization received. Close this tab and return to the terminal."); done(code);
    } catch (error) {
      if (error instanceof ChatConsentDeclinedError) { completed = true; fail(error); }
      // Incorrect/missing state cannot consume the legitimate attempt.
      response.statusCode = 400; response.end("Invalid authorization callback.");
    }
  });
  server.requestTimeout = 10_000; server.headersTimeout = 10_000; server.maxHeadersCount = 32;
  const stop = () => fail(new Error("Chat consent cancelled or expired"));
  signal.addEventListener("abort", stop, { once: true });
  server.on("error", () => fail(new Error("Chat consent listener unavailable; choose an unused loopback port")));
  try {
    await new Promise<void>((resolve, reject) => {
      const error = () => reject(new Error("Chat consent listener unavailable"));
      server.once("error", error);
      server.listen(Number(redirect.port), "127.0.0.1", () => { server.removeListener("error", error); resolve(); });
    });
    if (signal.aborted) stop(); else options.ready();
    return await result;
  } finally {
    signal.removeEventListener("abort", stop);
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
}
