export interface ConnectionConfigInput {
  uri: string | undefined;
  moduleName: string | undefined;
  production: boolean;
  allowInsecureLoopbackProductionTest?: string | boolean;
}

export interface ConnectionConfig {
  uri: string;
  moduleName: string;
}

export const DEVELOPMENT_CONNECTION_DEFAULTS: ConnectionConfig = {
  uri: "ws://127.0.0.1:3000/",
  moduleName: "fluffa",
};

const DATABASE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const ALLOWED_PROTOCOLS = new Set(["ws:", "wss:", "http:", "https:"]);
const SECURE_PROTOCOLS = new Set(["wss:", "https:"]);
const ORIGIN_URL = /^(?:ws|wss|http|https):\/\/[^/?#]+\/?$/;
const INSECURE_LOOPBACK_URL = /^(?:ws|http):\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?\/?$/;

function productionTestEnabled(value: ConnectionConfigInput["allowInsecureLoopbackProductionTest"]) {
  if (value === undefined || value === false || value === "0") return false;
  if (value === true || value === "1") return true;
  throw new Error("NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST must be exactly 1 when enabled");
}

function configuredValue(value: string | undefined, variable: string, production: boolean, fallback: string) {
  if (value === undefined) {
    if (production) throw new Error(`${variable} is required for a production build`);
    return fallback;
  }
  // URL parsers discard some ASCII control characters. Reject them and all
  // whitespace before parsing so the reviewed build value stays byte-for-byte
  // meaningful rather than being silently normalized.
  if (!value || /[\s\u0000-\u001f\u007f-\u009f]/.test(value)) {
    throw new Error(`${variable} must be a non-empty value without whitespace or control characters`);
  }
  return value;
}

function validatedUri(raw: string, production: boolean, allowLoopbackTest: boolean) {
  if (!ORIGIN_URL.test(raw)) {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must be a server origin without a path, query, or fragment");
  }
  let endpoint: URL;
  try {
    endpoint = new URL(raw);
  } catch {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must be an absolute WebSocket or HTTP URL");
  }
  if (!ALLOWED_PROTOCOLS.has(endpoint.protocol)) {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must use ws, wss, http, or https");
  }
  if (endpoint.username || endpoint.password) {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must not contain credentials");
  }
  if (endpoint.search || endpoint.hash) {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must not contain a query string or fragment");
  }
  // The SDK resolves v1/* routes relative to this value. Limiting it to an
  // origin avoids silently dropping or misrouting an accidental path segment.
  if (endpoint.pathname !== "/") {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_URI must be a server origin without a path");
  }

  const secure = SECURE_PROTOCOLS.has(endpoint.protocol);
  const loopback = LOOPBACK_HOSTS.has(endpoint.hostname.toLowerCase());
  const exactInsecureLoopback = INSECURE_LOOPBACK_URL.test(raw);
  if (allowLoopbackTest && (!production || secure || !loopback || !exactInsecureLoopback)) {
    throw new Error("The insecure production-test option is valid only for an insecure loopback production build");
  }
  if (production && loopback && !allowLoopbackTest) {
    throw new Error("Production loopback endpoints require the explicit insecure loopback production-test option");
  }
  if (production && !secure && !(allowLoopbackTest && loopback)) {
    throw new Error("Production NEXT_PUBLIC_SPACETIMEDB_URI must use wss or https");
  }
  return endpoint.toString();
}

/** Pure fail-closed resolution shared by next.config and the browser SDK boundary. */
export function resolveConnectionConfig(input: ConnectionConfigInput): ConnectionConfig {
  const allowLoopbackTest = productionTestEnabled(input.allowInsecureLoopbackProductionTest);
  const uri = configuredValue(
    input.uri,
    "NEXT_PUBLIC_SPACETIMEDB_URI",
    input.production,
    DEVELOPMENT_CONNECTION_DEFAULTS.uri,
  );
  const moduleName = configuredValue(
    input.moduleName,
    "NEXT_PUBLIC_SPACETIMEDB_MODULE",
    input.production,
    DEVELOPMENT_CONNECTION_DEFAULTS.moduleName,
  );
  if (!DATABASE_NAME.test(moduleName)) {
    throw new Error("NEXT_PUBLIC_SPACETIMEDB_MODULE must be lowercase letters/numbers separated by single dashes");
  }
  return { uri: validatedUri(uri, input.production, allowLoopbackTest), moduleName };
}
