import { describe, expect, test } from "bun:test";
import {
  DEVELOPMENT_CONNECTION_DEFAULTS,
  resolveConnectionConfig,
} from "../client/src/net/connectionConfig";

const production = (uri: string | undefined, moduleName: string | undefined, flag?: string | boolean) =>
  resolveConnectionConfig({ uri, moduleName, production: true, allowInsecureLoopbackProductionTest: flag });

describe("SpacetimeDB connection configuration", () => {
  test("keeps loopback defaults exclusively for development", () => {
    expect(resolveConnectionConfig({ uri: undefined, moduleName: undefined, production: false }))
      .toEqual(DEVELOPMENT_CONNECTION_DEFAULTS);
    expect(() => production(undefined, "fluffa-production")).toThrow("NEXT_PUBLIC_SPACETIMEDB_URI is required");
    expect(() => production("https://db.example.com", undefined)).toThrow("NEXT_PUBLIC_SPACETIMEDB_MODULE is required");
  });

  test("accepts SDK-compatible secure production origins and valid database names", () => {
    expect(production("https://db.example.com", "fluffa-production")).toEqual({
      uri: "https://db.example.com/",
      moduleName: "fluffa-production",
    });
    expect(production("wss://db.example.com:8443/", "0123456789abcdef")).toEqual({
      uri: "wss://db.example.com:8443/",
      moduleName: "0123456789abcdef",
    });
  });

  test("rejects malformed, credential-bearing, routed, and ambiguous values", () => {
    for (const uri of [
      "db.example.com",
      "ftp://db.example.com",
      "https://user:pass@db.example.com",
      "https://db.example.com?token=public",
      "https://db.example.com#fragment",
      "https://db.example.com/spacetime",
      "https://db.example.com/segment/..",
      " https://db.example.com",
      "https://db.exa\nmple.com",
      "https://db.example.com\u0000",
    ]) {
      expect(() => production(uri, "fluffa-production"), uri).toThrow();
    }
    for (const moduleName of ["", "Fluffa", "fluffa production", "-fluffa", "fluffa-", "fluffa--prod", "fluffa/prod", " fluffa"]) {
      expect(() => production("https://db.example.com", moduleName), JSON.stringify(moduleName)).toThrow();
    }
  });

  test("permits an insecure production build only through the exact loopback test escape hatch", () => {
    for (const uri of ["ws://127.0.0.1:3001", "http://localhost:3001", "ws://[::1]:3001"]) {
      expect(production(uri, "fluffa-completion", "1").uri, uri).toBe(`${uri}/`);
      expect(() => production(uri, "fluffa-completion")).toThrow("loopback endpoints require");
    }
    for (const uri of ["ws://192.168.1.50:3001", "http://db.example.com", "ws://127.0.0.2:3001"]) {
      expect(() => production(uri, "fluffa-completion", "1"), uri).toThrow("valid only for an insecure loopback");
    }
    expect(() => production("https://db.example.com", "fluffa-production", "1"))
      .toThrow("valid only for an insecure loopback");
    expect(() => production("https://127.0.0.1:3001", "fluffa-completion"))
      .toThrow("loopback endpoints require");
    expect(() => production("ws://127.1:3001", "fluffa-completion", "1"))
      .toThrow("valid only for an insecure loopback");
    expect(() => production("ws://127.0.0.1:3001", "fluffa-completion", "true"))
      .toThrow("must be exactly 1");
  });

  test("development still supports an explicit LAN endpoint without weakening production", () => {
    expect(resolveConnectionConfig({
      uri: "ws://192.168.1.50:3001",
      moduleName: "fluffa-completion",
      production: false,
    }).uri).toBe("ws://192.168.1.50:3001/");
  });
});
