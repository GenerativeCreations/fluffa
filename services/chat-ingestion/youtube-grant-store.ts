import { constants } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { parseYoutubeGrant, type YoutubeGrant } from "./youtube-refresh";

const MAX_GRANT_FILE_BYTES = 16_384;
const safePath = (path: string) => {
  if (!isAbsolute(path) || path.length > 4_096)
    throw new Error("Supply an absolute path to the YouTube grant file");
  return path;
};

/** Owner-only local storage with crash-durable atomic replacement. */
export function createYoutubeGrantFileStore(pathValue: string) {
  const path = safePath(pathValue);
  return {
    async load(signal: AbortSignal): Promise<YoutubeGrant> {
      signal.throwIfAborted();
      let handle;
      try {
        handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const details = await handle.stat();
        const owner = typeof process.getuid === "function" ? process.getuid() : details.uid;
        if (!details.isFile() || details.uid !== owner || (details.mode & 0o077) !== 0
          || details.size > MAX_GRANT_FILE_BYTES) throw new Error("unsafe grant file");
        const raw = await handle.readFile("utf8");
        signal.throwIfAborted();
        return parseYoutubeGrant(JSON.parse(raw));
      } catch {
        signal.throwIfAborted();
        throw new Error("YouTube grant file is missing, invalid or not owner-only");
      } finally { await handle?.close().catch(() => {}); }
    },
    async save(grant: YoutubeGrant, signal: AbortSignal): Promise<void> {
      const next = parseYoutubeGrant(grant);
      signal.throwIfAborted();
      const temporary = `${path}.${randomUUID()}.tmp`;
      let handle, directoryHandle;
      try {
        directoryHandle = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        const directory = await directoryHandle.stat();
        const owner = typeof process.getuid === "function" ? process.getuid() : directory.uid;
        if (!directory.isDirectory() || directory.uid !== owner || (directory.mode & 0o022) !== 0)
          throw new Error("unsafe grant directory");
        handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
        await handle.writeFile(JSON.stringify(next) + "\n", "utf8");
        await handle.sync();
        await handle.close(); handle = undefined;
        signal.throwIfAborted();
        await rename(temporary, path);
        await directoryHandle.sync();
      } catch {
        await handle?.close().catch(() => {});
        await unlink(temporary).catch(() => {});
        signal.throwIfAborted();
        throw new Error("YouTube refreshed authorization could not be stored in an owner-controlled location");
      } finally { await directoryHandle?.close().catch(() => {}); }
    },
  };
}
