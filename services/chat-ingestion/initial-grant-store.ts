import { constants } from "node:fs";
import { open, lstat, realpath, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, isAbsolute, resolve } from "node:path";
import { parseTwitchGrant } from "./twitch-refresh";
import { parseYoutubeGrant } from "./youtube-refresh";

const SOURCE_ROOT = fileURLToPath(new URL("../../", import.meta.url));

export async function checkInitialGrantDestination(path: string): Promise<void> {
  try {
    if (path.startsWith(SOURCE_ROOT) || !isAbsolute(path) || path !== resolve(path) || path.length > 4096 || /[\u0000-\u001f\u007f]/.test(path)
      || typeof process.getuid !== "function") throw new Error();
    const parent = dirname(path);
    if (await realpath(parent) !== parent) throw new Error();
    const details = await lstat(parent);
    if (!details.isDirectory() || details.uid !== process.getuid() || (details.mode & 0o077) !== 0) throw new Error();
    try { await lstat(path); throw new Error("exists"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  } catch { throw new Error("Initial grant needs an unused absolute file in a canonical owner-only directory"); }
}

export async function initializeChatGrant(provider: "twitch" | "youtube", path: string, value: unknown, signal: AbortSignal): Promise<void> {
  const grant = provider === "twitch" ? parseTwitchGrant(value) : parseYoutubeGrant(value);
  const serialized = JSON.stringify(grant) + "\n";
  if (Buffer.byteLength(serialized) > 16_384) throw new Error("Initial authorization exceeds the private grant-file limit");
  await checkInitialGrantDestination(path); signal.throwIfAborted();
  let file, directory, created = false;
  try {
    directory = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    created = true; await file.chmod(0o600);
    await file.writeFile(serialized); await file.sync();
    await file.close(); file = undefined;
    signal.throwIfAborted(); await directory.sync();
  } catch {
    await file?.close().catch(() => {});
    if (created) await unlink(path).catch(() => {});
    throw new Error("Initial authorization could not be stored; no existing grant was replaced");
  } finally { await directory?.close().catch(() => {}); }
}
