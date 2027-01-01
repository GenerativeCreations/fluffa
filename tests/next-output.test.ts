import { describe, expect, test } from "bun:test";
import nextConfig from "../client/next.config";
import { IMAGE_RUNTIME_EXCLUDES } from "../client/tooling/imageRuntimePolicy";

function configured<T>(flag: string | undefined, run: () => T): T {
  const keys = ["FLUFFA_WEB_STANDALONE", "NEXT_PUBLIC_SPACETIMEDB_URI", "NEXT_PUBLIC_SPACETIMEDB_MODULE",
    "NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST"] as const;
  const previous = keys.map(key => process.env[key]);
  if (flag === undefined) delete process.env.FLUFFA_WEB_STANDALONE;
  else process.env.FLUFFA_WEB_STANDALONE = flag;
  process.env.NEXT_PUBLIC_SPACETIMEDB_URI = "wss://game.example.com";
  process.env.NEXT_PUBLIC_SPACETIMEDB_MODULE = "fluffa-staging";
  delete process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST;
  try { return run(); }
  finally { keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; }); }
}

describe("opt-in production runtime output", () => {
  test("preserves ordinary build/start and enables only exact standalone opt-in", () => {
    for (const flag of [undefined, "0"]) configured(flag, () => expect(nextConfig("phase-production-build")).toEqual({ images: { unoptimized: true } }));
    configured("1", () => expect(nextConfig("phase-production-build")).toEqual({ images: { unoptimized: true }, output: "standalone",
      outputFileTracingExcludes: { "next-server": IMAGE_RUNTIME_EXCLUDES, "/*": IMAGE_RUNTIME_EXCLUDES } }));
    for (const flag of ["", "true", "2"]) configured(flag, () => expect(() => nextConfig("phase-production-build")).toThrow("exactly 0 or 1"));
  });
  test("standalone still rejects missing, insecure and divergent endpoint test flags", () => {
    configured("1", () => {
      delete process.env.NEXT_PUBLIC_SPACETIMEDB_URI;
      expect(() => nextConfig("phase-production-build")).toThrow("required");
      process.env.NEXT_PUBLIC_SPACETIMEDB_URI = "ws://127.0.0.1:3057";
      expect(() => nextConfig("phase-production-build")).toThrow("loopback");
      process.env.NEXT_PUBLIC_SPACETIMEDB_URI = "wss://game.example.com";
      process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST = "1";
      expect(() => nextConfig("phase-production-build")).toThrow("valid only");
    });
  });
});
