import type { NextConfig } from "next";
import path from "node:path";
import { assertImageRuntimeSources, IMAGE_RUNTIME_EXCLUDES } from "./tooling/imageRuntimePolicy";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { resolveConnectionConfig } from "./src/net/connectionConfig";

const nextConfig = (phase: string): NextConfig => {
  const standalone = process.env.FLUFFA_WEB_STANDALONE;
  if (standalone !== undefined && standalone !== "0" && standalone !== "1") {
    throw new Error("FLUFFA_WEB_STANDALONE must be exactly 0 or 1");
  }
  const staticSite = process.env.FLUFFA_WEB_STATIC;
  if (staticSite !== undefined && staticSite !== "0" && staticSite !== "1") {
    throw new Error("FLUFFA_WEB_STATIC must be exactly 0 or 1");
  }
  if (staticSite === "1" && standalone === "1") {
    throw new Error("Choose either FLUFFA_WEB_STATIC or FLUFFA_WEB_STANDALONE");
  }
  if (phase === PHASE_PRODUCTION_BUILD) {
    resolveConnectionConfig({
      uri: process.env.NEXT_PUBLIC_SPACETIMEDB_URI,
      moduleName: process.env.NEXT_PUBLIC_SPACETIMEDB_MODULE,
      production: true,
      allowInsecureLoopbackProductionTest: process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST,
    });
  }
  // Assets are served directly; keep the unused image optimizer endpoint disabled.
  const config: NextConfig = { images: { unoptimized: true } };
  // Every page is prerendered, so the single-service release serves plain files.
  if (staticSite === "1") return { ...config, output: "export" };
  if (standalone !== "1") return config;
  if (phase === PHASE_PRODUCTION_BUILD) assertImageRuntimeSources(path.join(__dirname, "src"));
  return {
    ...config,
    output: "standalone",
    outputFileTracingExcludes: {
      "next-server": [...IMAGE_RUNTIME_EXCLUDES],
      "/*": [...IMAGE_RUNTIME_EXCLUDES],
    },
  };
};

export default nextConfig;
