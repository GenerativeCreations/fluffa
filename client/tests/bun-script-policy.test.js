import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

/** Tiny authored local packages only: no registry, native hooks or shared cache. */
function installedMarkers(policy, ignoreAll = false) {
  const directory = mkdtempSync(join(tmpdir(), "fluffa-script-policy-"));
  const names = ["fluffa-allowed-fixture", "fluffa-second-fixture", "fluffa-untrusted-fixture"];
  try {
    for (const name of names) {
      const source = join(directory, name);
      mkdirSync(source);
      writeFileSync(join(source, "package.json"), JSON.stringify({ name, version: "1.0.0", scripts: { postinstall: "bun postinstall.cjs" } }));
      writeFileSync(join(source, "postinstall.cjs"), "require('node:fs').writeFileSync('script-ran', 'yes');\n");
    }
    writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "fluffa-policy-root", private: true,
      dependencies: Object.fromEntries(names.map(name => [name, `file:./${name}`])), ...policy }));
    const result = spawnSync(process.execPath, ["install", "--no-progress", ...(ignoreAll ? ["--ignore-scripts"] : [])], {
      cwd: directory, env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`, BUN_INSTALL_CACHE_DIR: join(directory, "cache") }, encoding: "utf8", timeout: 10_000,
    });
    if (result.status !== 0) throw new Error(`Fixture install failed: ${result.error ?? result.stderr}`);
    return names.filter(name => existsSync(join(directory, "node_modules", name, "script-ran")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("Bun dependency hook policy (local fixtures)", () => {
  test("a per-package ignore list overrides the matching trust list", () => {
    expect(installedMarkers({ trustedDependencies: ["fluffa-allowed-fixture", "fluffa-second-fixture"], ignoreScripts: ["fluffa-allowed-fixture", "fluffa-second-fixture"] })).toEqual([]);
  });
  test("explicit trust permits only named packages, and the global flag suppresses them", () => {
    expect(installedMarkers({ trustedDependencies: ["fluffa-allowed-fixture", "fluffa-second-fixture"] })).toEqual(["fluffa-allowed-fixture", "fluffa-second-fixture"]);
    expect(installedMarkers({ trustedDependencies: ["fluffa-allowed-fixture", "fluffa-second-fixture"] }, true)).toEqual([]);
  });
  test("the current manifest preserves no dependency hooks without contradictory policy", () => {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(manifest.trustedDependencies).toEqual([]);
    expect(manifest.ignoreScripts).toBeUndefined();
    expect(installedMarkers({ trustedDependencies: manifest.trustedDependencies })).toEqual([]);
  });
});
