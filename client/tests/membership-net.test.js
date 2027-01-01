import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
test("SDK integration preserves membership and selected-world boundaries across invites", () => {
  const result = Bun.spawnSync([process.execPath, "run", "tests/fixtures/membership-net-harness.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 15000
  });
  if (result.exitCode !== 0)
    throw new Error(new TextDecoder().decode(result.stderr));
  expect(new TextDecoder().decode(result.stdout)).toContain("membership net integration:");
  expect(result.exitCode).toBe(0);
});
