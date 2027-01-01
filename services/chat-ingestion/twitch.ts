import { setTimeout as sleep } from "node:timers/promises";
import { twitchMessage, type ChatMessage } from "./core";

const EVENTSUB_URL = "wss://eventsub.wss.twitch.tv/ws";
const SUBSCRIPTIONS_URL = "https://api.twitch.tv/helix/eventsub/subscriptions";
type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject => value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
const text = (value: unknown): string => typeof value === "string" ? value : "";

type SocketEvent = { data?: unknown };
export type TwitchSocket = {
  addEventListener(type: "message" | "close" | "error", listener: (event: SocketEvent) => void): void;
  removeEventListener(type: "message" | "close" | "error", listener: (event: SocketEvent) => void): void;
  close(code?: number, reason?: string): void;
};
type ManagedSocket = {
  socket: TwitchSocket;
  welcome: Promise<{ sessionId: string; keepaliveSeconds: number }>;
  control: Promise<Control>;
  terminated: Promise<Extract<Control,{kind:"closed"|"revoked"|"fatal"}>>;
  close(): void;
};
type Control = {kind:"reconnect";url:string}|{kind:"closed"}|{kind:"revoked"}|{kind:"fatal";error:Error};
type Schedule = (callback: () => void, milliseconds: number) => () => void;
const CANCELLED = Symbol("cancelled");

class FatalTwitchError extends Error {}
class RetryableTwitchError extends Error {}

function identifier(value: string, label: string, pattern: RegExp): string {
  if (!pattern.test(value)) throw new Error(`Supply an explicit Twitch ${label}`);
  return value;
}

/** Accept Twitch's reconnect URL as-is, but prevent a provider envelope from becoming an SSRF target. */
export function validateTwitchReconnectUrl(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2_048 || /[\s\u0000-\u001f\u007f#]/.test(value) || value.split("?")[0].includes("@")) throw new FatalTwitchError("Twitch supplied an invalid reconnect destination");
  let url: URL;
  try { url = new URL(value); } catch { throw new FatalTwitchError("Twitch supplied an invalid reconnect destination"); }
  if (url.protocol !== "wss:" || url.hostname !== "eventsub.wss.twitch.tv"
    || (url.port !== "" && url.port !== "443") || url.username || url.password
    || (url.pathname !== "/" && url.pathname !== "/ws") || url.hash) {
    throw new FatalTwitchError("Twitch supplied an invalid reconnect destination");
  }
  return value;
}

function defaultSchedule(callback: () => void, milliseconds: number): () => void {
  const timer = setTimeout(callback, milliseconds);
  return () => clearTimeout(timer);
}

function parseEnvelope(data: unknown): JsonObject | null {
  if (typeof data !== "string" || data.length > 1_000_000) return null;
  try { return object(JSON.parse(data)); } catch { return null; }
}

function unlessCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T | typeof CANCELLED> {
  if (signal.aborted) return Promise.resolve(CANCELLED);
  return new Promise((resolve, reject) => {
    const onAbort = () => { signal.removeEventListener("abort", onAbort); resolve(CANCELLED); };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) { onAbort(); return; }
    work.then(
      value => { signal.removeEventListener("abort", onAbort); resolve(value); },
      error => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

async function subscribe(options: {
  sessionId: string;
  broadcasterUserId: string;
  userId: string;
  clientId: string;
  getAccessToken: (signal: AbortSignal) => Promise<string>;
  refreshAccessToken?: (rejectedAccessToken: string, signal: AbortSignal) => Promise<string>;
  signal: AbortSignal;
  fetcher: typeof fetch;
}): Promise<void> {
  let tokenResult: string | typeof CANCELLED;
  try { tokenResult = await unlessCancelled(Promise.resolve().then(() => options.getAccessToken(options.signal)), options.signal); }
  catch { throw new RetryableTwitchError("Twitch access token is unavailable"); }
  if (tokenResult === CANCELLED) return;
  let token = tokenResult;
  if (!token || token.length > 4_096) throw new FatalTwitchError("Twitch user access token is required");
  let refreshed = false;
  while (true) {
    let response: Response;
    try {
      response = await options.fetcher(SUBSCRIPTIONS_URL, {
        method: "POST", redirect: "error",
        headers: { Authorization: `Bearer ${token}`, "Client-Id": options.clientId, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "channel.chat.message", version: "1",
          condition: { broadcaster_user_id: options.broadcasterUserId, user_id: options.userId },
          transport: { method: "websocket", session_id: options.sessionId },
        }),
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]),
      });
    } catch {
      if (options.signal.aborted) return;
      throw new RetryableTwitchError("Twitch subscription request failed");
    }
    if (response.status === 401 && options.refreshAccessToken && !refreshed) {
      let replacement: string | typeof CANCELLED;
      try {
        replacement = await unlessCancelled(
          Promise.resolve().then(() => options.refreshAccessToken!(token, options.signal)),
          options.signal,
        );
      } catch {
        if (options.signal.aborted) return;
        throw new FatalTwitchError("Twitch authorization could not be refreshed; ingestion has stopped");
      }
      if (replacement === CANCELLED) return;
      if (!replacement || replacement.length > 4_096 || replacement === token)
        throw new FatalTwitchError("Twitch authorization could not be refreshed; ingestion has stopped");
      token = replacement;
      refreshed = true;
      continue;
    }
    if (response.status === 401 || response.status === 403)
      throw new FatalTwitchError("Twitch rejected chat authorization; refresh or reauthorize the supplied user token");
    if (response.status === 429 || response.status >= 500)
      throw new RetryableTwitchError(`Twitch subscription service unavailable (${response.status})`);
    if (response.status !== 202) throw new FatalTwitchError(`Twitch rejected the chat subscription (${response.status})`);
    const raw = await response.json().catch(() => null);
    const data = object(raw).data;
    const row = Array.isArray(data) ? data[0] : null;
    const subscription = object(row), condition = object(subscription.condition), transport = object(subscription.transport);
    if (subscription.status !== "enabled" || subscription.type !== "channel.chat.message" || subscription.version !== "1"
      || condition.broadcaster_user_id !== options.broadcasterUserId || condition.user_id !== options.userId
      || transport.method !== "websocket" || transport.session_id !== options.sessionId) {
      throw new FatalTwitchError("Twitch returned an invalid chat subscription acknowledgement");
    }
    return;
  }
}

function attachSocket(options: {
  url: string;
  signal: AbortSignal;
  broadcasterUserId: string;
  emit: (message: ChatMessage) => void;
  healthy: () => void;
  socketFactory: (url: string) => TwitchSocket;
  schedule: Schedule;
}): ManagedSocket {
  let socket: TwitchSocket;
  try { socket = options.socketFactory(options.url); }
  catch { throw new RetryableTwitchError("Could not open Twitch EventSub"); }
  let expectedClose = false;
  let disposed = false;
  let welcomed = false;
  let settleWelcome!: (value: {sessionId:string;keepaliveSeconds:number}) => void;
  let rejectWelcome!: (error: Error) => void;
  let settleControl!: (value: Control) => void;
  let settleTerminated!: (value: Extract<Control,{kind:"closed"|"revoked"|"fatal"}>) => void;
  let welcomeDone = false, controlDone = false;
  let terminatedDone = false;
  let cancelWatchdog = () => {};
  const welcome = new Promise<{sessionId:string;keepaliveSeconds:number}>((resolve,reject)=>{
    settleWelcome=resolve;rejectWelcome=reject;
  });
  const control = new Promise<Control>(resolve=>{settleControl=resolve;});
  const terminated = new Promise<Extract<Control,{kind:"closed"|"revoked"|"fatal"}>>(resolve=>{settleTerminated=resolve;});
  const finishControl = (value:Control) => {
    if(value.kind!=="reconnect"&&!terminatedDone){terminatedDone=true;settleTerminated(value);}
    if (controlDone) return;controlDone=true;settleControl(value);
  };
  const failWelcome = (error:Error) => {
    if (welcomeDone) return;welcomeDone=true;rejectWelcome(error);
  };
  let keepaliveSeconds = 0;
  const armWatchdog = () => {
    cancelWatchdog();
    if (!keepaliveSeconds) return;
    // A small event-loop grace avoids declaring loss at the same instant a valid frame arrives.
    cancelWatchdog=options.schedule(()=>{
      expectedClose=true;socket.close();finishControl({kind:"closed"});
    },keepaliveSeconds*1_000+1_000);
  };
  const onMessage = (event:SocketEvent) => {
    const envelope=parseEnvelope(event.data);if(!envelope)return;
    const metadata=object(envelope.metadata),payload=object(envelope.payload);
    const kind=metadata.message_type;
    if (kind === "session_welcome") {
      if (welcomed) { expectedClose=true;socket.close();finishControl({kind:"closed"});return; }
      const session=object(payload.session),sessionId=text(session.id),timeout=Number(session.keepalive_timeout_seconds);
      if (!sessionId || !Number.isInteger(timeout) || timeout<10 || timeout>600) {
        failWelcome(new FatalTwitchError("Twitch sent an invalid welcome message"));expectedClose=true;socket.close();return;
      }
      welcomed=true;keepaliveSeconds=timeout;armWatchdog();welcomeDone=true;
      settleWelcome({sessionId,keepaliveSeconds:timeout});return;
    }
    if (!welcomed)return;
    if (kind === "session_keepalive") { armWatchdog();options.healthy();return; }
    if (kind === "notification") {
      armWatchdog();options.healthy();
      const message=twitchMessage(envelope,options.broadcasterUserId);if(message)options.emit(message);
      return;
    }
    if (kind === "session_reconnect") {
      try { finishControl({kind:"reconnect",url:validateTwitchReconnectUrl(object(payload.session).reconnect_url)}); }
      catch (error) { expectedClose=true;socket.close();finishControl({kind:"fatal",error:error as Error}); }
      return;
    }
    if (kind === "revocation" && metadata.subscription_type === "channel.chat.message"
      && metadata.subscription_version === "1") finishControl({kind:"revoked"});
  };
  const onClose = () => {
    cancelWatchdog();
    if (!welcomed) failWelcome(new RetryableTwitchError("Twitch EventSub closed before welcome"));
    if (!expectedClose) finishControl({kind:"closed"});
  };
  const onError = () => {
    if (!welcomed) failWelcome(new RetryableTwitchError("Twitch EventSub connection failed"));
    finishControl({kind:"closed"});
  };
  const onAbort = () => {
    expectedClose=true;cancelWatchdog();
    failWelcome(new RetryableTwitchError("Twitch EventSub welcome cancelled"));
    socket.close();finishControl({kind:"closed"});
  };
  socket.addEventListener("message",onMessage);socket.addEventListener("close",onClose);socket.addEventListener("error",onError);
  options.signal.addEventListener("abort",onAbort,{once:true});
  const cancelWelcome=options.schedule(()=>{
    failWelcome(new RetryableTwitchError("Twitch EventSub welcome timed out"));expectedClose=true;socket.close();
  },10_000);
  welcome.finally(cancelWelcome).catch(()=>{});
  if(options.signal.aborted)onAbort();
  return {socket,welcome,control,terminated,close(){
    if(disposed)return;disposed=true;const alreadyClosing=expectedClose;expectedClose=true;cancelWatchdog();cancelWelcome();
    options.signal.removeEventListener("abort",onAbort);
    socket.removeEventListener("message",onMessage);socket.removeEventListener("close",onClose);socket.removeEventListener("error",onError);
    failWelcome(new RetryableTwitchError("Twitch EventSub closed before welcome"));
    if(!alreadyClosing)socket.close();finishControl({kind:"closed"});
  }};
}

/** Read-only EventSub WebSocket provider for one explicit channel and one authorized user. */
export async function runTwitchChat(options: {
  broadcasterUserId: string;
  userId: string;
  clientId: string;
  getAccessToken: (signal: AbortSignal) => Promise<string>;
  refreshAccessToken?: (rejectedAccessToken: string, signal: AbortSignal) => Promise<string>;
  signal: AbortSignal;
  emit: (message: ChatMessage) => void;
  status?: (value: "connecting"|"connected"|"reconnecting"|"retrying"|"revoked") => void;
  fetcher?: typeof fetch;
  socketFactory?: (url: string) => TwitchSocket;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  schedule?: Schedule;
}): Promise<void> {
  const broadcasterUserId=identifier(options.broadcasterUserId,"broadcaster user ID",/^[1-9][0-9]{0,24}$/);
  const userId=identifier(options.userId,"authorized user ID",/^[1-9][0-9]{0,24}$/);
  const clientId=identifier(options.clientId,"client ID",/^[A-Za-z0-9]{8,64}$/);
  const fetcher=options.fetcher??fetch;
  const socketFactory=options.socketFactory??(url=>new WebSocket(url));
  const wait=options.wait??(async(ms,signal)=>{await sleep(ms,undefined,{signal});});
  const schedule=options.schedule??defaultSchedule;
  let backoffMs=1_000;
  let active:ManagedSocket|undefined;
  const healthy=()=>{backoffMs=1_000;};
  try {
    while(!options.signal.aborted) {
      try {
        options.status?.("connecting");
        active=attachSocket({url:EVENTSUB_URL,signal:options.signal,broadcasterUserId,emit:options.emit,
          healthy,socketFactory,schedule});
        const welcome=await active.welcome;
        if(options.signal.aborted)return;
        // Token acquisition and HTTP acknowledgement share the welcome deadline.
        // A closed socket must interrupt both, even if a supplied callback stalls.
        const setupController = new AbortController();
        const stopSetup = () => setupController.abort();
        const setupCancelled = new Promise<never>((_resolve, reject) => {
          setupController.signal.addEventListener("abort", () => {
            reject(new RetryableTwitchError("Twitch subscription setup timed out or was cancelled"));
          }, { once: true });
        });
        const cancelSetupDeadline = schedule(stopSetup, 9_000);
        options.signal.addEventListener("abort", stopSetup, { once: true });
        if (options.signal.aborted) stopSetup();
        try {
          await Promise.race([
            subscribe({sessionId:welcome.sessionId,broadcasterUserId,userId,clientId,
              getAccessToken:options.getAccessToken,refreshAccessToken:options.refreshAccessToken,
              signal:setupController.signal,fetcher}),
            active.terminated.then(result => {
              if (result.kind === "revoked") {
                options.status?.("revoked");
                throw new FatalTwitchError("Twitch chat subscription was revoked");
              }
              if (result.kind === "fatal") throw result.error;
              throw new RetryableTwitchError("Twitch EventSub disconnected during subscription setup");
            }),
            setupCancelled,
          ]);
        } finally {
          cancelSetupDeadline();
          options.signal.removeEventListener("abort", stopSetup);
          stopSetup();
        }
        if(options.signal.aborted)return;
        options.status?.("connected");
        while(!options.signal.aborted) {
          const control=await active.control;
          if(control.kind==="revoked") {options.status?.("revoked");throw new FatalTwitchError("Twitch chat subscription was revoked");}
          if(control.kind==="fatal")throw control.error;
          if(control.kind==="closed") throw new RetryableTwitchError("Twitch EventSub disconnected");
          options.status?.("reconnecting");
          const replacement=attachSocket({url:control.url,signal:options.signal,broadcasterUserId,
            emit:options.emit,healthy,socketFactory,schedule});
          let handoff: {kind:"welcome"}|{kind:"old";result:Extract<Control,{kind:"closed"|"revoked"|"fatal"}>};
          try {
            handoff=await Promise.race([
              replacement.welcome.then(()=>({kind:"welcome" as const})),
              active.terminated.then(result=>({kind:"old" as const,result})),
            ]);
          } catch(error) {
            replacement.close();
            throw error;
          }
          if(handoff.kind==="old") {
            replacement.close();
            if(handoff.result.kind==="revoked") {options.status?.("revoked");throw new FatalTwitchError("Twitch chat subscription was revoked");}
            if(handoff.result.kind==="fatal")throw handoff.result.error;
            throw new RetryableTwitchError("Twitch EventSub disconnected during reconnect");
          }
          // Twitch transfers subscriptions; do not create duplicates on the replacement socket.
          if(options.signal.aborted){replacement.close();return;}
          active.close();active=replacement;options.status?.("connected");
        }
      } catch(error) {
        active?.close();active=undefined;
        if(options.signal.aborted)return;
        if(error instanceof FatalTwitchError)throw error;
        options.status?.("retrying");
        await wait(backoffMs,options.signal);backoffMs=Math.min(backoffMs*2,60_000);
      }
    }
  } catch(error) {
    if(!options.signal.aborted)throw error;
  } finally {active?.close();}
}
