// Loaded only by the isolated chat-sink check subprocess, never by an application.
export const fake = { mode: "ok", calls: [] as { reducer: string; args: unknown }[], closes: 0, failNextConnections: 0, remoteDisconnect: () => {} };
export class DbConnection {
  static builder() {
    let connected = (_c: unknown) => {}, disconnected = () => {}, connectError = () => {};
    const send = (reducer: string, args: unknown): Promise<void> => {
      fake.calls.push({ reducer, args });
      if (fake.mode === "sync") throw new Error("private payload must not leak");
      if (fake.mode === "async") return Promise.reject(new Error("private payload must not leak"));
      if (fake.mode === "sender") {
        const error = new Error("authorization failed"); error.name = "SenderError";
        return Promise.reject(error);
      }
      if (fake.mode === "internal_marker") {
        const error = new Error("[fluffa:chat-rate-limit] internal failure"); error.name = "InternalError";
        return Promise.reject(error);
      }
      if (fake.mode === "rate_limit_once") {
        fake.mode = "ok";
        const error = new Error("[fluffa:chat-rate-limit] match capacity reached; retry shortly");
        error.name = "SenderError";
        return Promise.reject(error);
      }
      if (fake.mode === "pending_remote_once") {
        fake.mode = "ok"; fake.failNextConnections = 2; queueMicrotask(() => fake.remoteDisconnect());
        return new Promise(() => {});
      }
      if (fake.mode === "pending") return new Promise(() => {});
      return Promise.resolve();
    };
    const connection = {
      reducers: { chat: (args: unknown) => send("chat", args), chatMatch: (args: unknown) => send("chatMatch", args) },
      disconnect() { fake.closes++; disconnected(); },
    };
    fake.remoteDisconnect = () => disconnected();
    const builder = {
      withUri() { return builder; }, withDatabaseName() { return builder; },
      withToken() { return builder; }, withCompression() { return builder; },
      onConnect(fn: typeof connected) { connected = fn; return builder; },
      onConnectError(fn: typeof connectError) { connectError = fn; return builder; },
      onDisconnect(fn: typeof disconnected) { disconnected = fn; return builder; },
      build() {
        const fails = fake.failNextConnections > 0;
        if (fails) fake.failNextConnections--;
        queueMicrotask(() => fails ? connectError() : connected(connection)); return connection;
      },
    };
    return builder;
  }
}
