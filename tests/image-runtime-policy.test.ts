import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertImageRuntimeSource, assertImageRuntimeSources } from "../client/tooling/imageRuntimePolicy";

describe("standalone image source policy", () => {
  test("rejects actual processor/OG imports, aliases and module loads", () => {
    for (const source of [
      'import Image from "next/image";',
      'export { ImageResponse } from "next/og";',
      'const sharp = require("sharp");',
      'import { type Sharp } from "sharp";',
      'await import("@img/sharp-darwin-arm64");',
      'require.resolve("next/dist/server/image-optimizer");',
      'import { ImageResponse as Response } from "next/server";',
      'import { type NextRequest, ImageResponse as Response } from "next/server";',
      'const { "ImageResponse": Response } = require("next/server");',
      '(await import("next/server")).ImageResponse;',
      'import * as next from "next/server"; next["ImageResponse"];',
      'const next = require("next/server"); const { ImageResponse } = next;',
      'export * from "next/server";',
      'await import(packageName);',
    ]) expect(() => assertImageRuntimeSource("route.ts", source)).toThrow("Standalone image policy");
  });
  test("allows normal app imports and inert comments/strings", () => {
    const source = `import { NextResponse } from "next/server";
      import type { ImageResponse } from "next/server";
      export type { default as SharpType } from "sharp";
      import dynamic from "next/dynamic";
      const Preview = dynamic(() => import("../client/src/scene/MatchBrowser"));
      const help = "Use next/image in another app";
      // require("sharp") is an inert comment.
      export const GET = () => NextResponse.json({ ok: true });`;
    expect(() => assertImageRuntimeSource("route.tsx", source)).not.toThrow();
  });
  test("scans nested source, excludes type declarations and rejects source symlink escapes", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "fluffa-image-policy-"));
    try {
      const src = path.join(base, "src"), nested = path.join(src, "app"); fs.mkdirSync(nested, { recursive: true });
      fs.writeFileSync(path.join(nested, "types.d.ts"), 'import type X from "sharp";');
      const route = path.join(nested, "route.ts"); fs.writeFileSync(route, 'export { ImageResponse } from "next/og";');
      expect(() => assertImageRuntimeSources(src)).toThrow("unsupported module");
      fs.writeFileSync(route, 'export const value = 1;');
      expect(() => assertImageRuntimeSources(src)).not.toThrow();
      fs.symlinkSync(path.join(base, "outside.ts"), path.join(src, "linked.ts"));
      expect(() => assertImageRuntimeSources(src)).toThrow("symlinked source");
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });
});
