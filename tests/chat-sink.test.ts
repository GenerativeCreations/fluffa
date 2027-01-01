import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("actual sink routing and failure shutdown with an isolated simulated SDK", () => {
  // A child process keeps the generated-module remap out of every other test and live harness.
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./chat-sink-check.ts", import.meta.url))],
    { encoding: "utf8", timeout: 5000 });
  expect(result.status).toBe(0);
  expect(result.stderr).not.toContain("private payload");
  expect(result.stdout).toContain("PASS immutable exact ID");
});
