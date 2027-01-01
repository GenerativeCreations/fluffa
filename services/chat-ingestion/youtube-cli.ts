import { chatConfigurationPresence, readChatConfiguration } from "./configuration";
import { runRecoveringChatBridge } from "./bridge";
import { runYoutubeChat } from "./youtube";
import { createYoutubeGrantFileStore } from "./youtube-grant-store";
import { createYoutubeGrantManager } from "./youtube-refresh";

const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the service environment`);
  return value;
};
export async function main(args = process.argv.slice(2)): Promise<void> {
  if (args.length) {
    if (args.length !== 1 || args[0] !== "--check-config") throw new Error("Use no arguments or --check-config; credentials belong in the service environment");
    console.log(JSON.stringify(chatConfigurationPresence("youtube", Object.keys(process.env)))); return;
  }
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  const config = readChatConfiguration("youtube",process.env);
  const {uri,database,matchId}=config;
  const matchToken = process.env.FLUFFA_CHAT_MATCH_TOKEN;
  const liveChatId=config.liveChatId!;
  const {connectVoteSink} = await import("./spacetime");
  let getAccessToken: (signal: AbortSignal) => Promise<string>;
  let refreshAccessToken: ((rejectedAccessToken: string, signal: AbortSignal) => Promise<string>) | undefined;
  const grantPath = process.env.FLUFFA_YOUTUBE_GRANT_FILE;
  if (grantPath) {
    const clientId = required("FLUFFA_YOUTUBE_CLIENT_ID");
    const store = createYoutubeGrantFileStore(grantPath);
    const grant = createYoutubeGrantManager({ clientId, clientSecret: process.env.FLUFFA_YOUTUBE_CLIENT_SECRET,
      initialGrant: await store.load(controller.signal), persistGrant: store.save, signal: controller.signal });
    getAccessToken = grant.getAccessToken; refreshAccessToken = grant.refreshAccessToken;
  } else {
    required("FLUFFA_YOUTUBE_ACCESS_TOKEN");
    getAccessToken = async () => required("FLUFFA_YOUTUBE_ACCESS_TOKEN");
  }
  const counters = await runRecoveringChatBridge({
    channels: { youtube: liveChatId }, signal: controller.signal,
    status: status => console.log(JSON.stringify({ provider: "youtube", status })),
    connect: context => connectVoteSink({ ...context, uri, database, matchId, token: matchToken }),
    source: context => runYoutubeChat({ ...context, liveChatId,
      getAccessToken, refreshAccessToken,
      status: status => console.log(JSON.stringify({ provider: "youtube", status })),
    }),
  });
  console.log(JSON.stringify({ status: "stopped", counters }));
} catch {
  // Never echo provider payloads, tokens or personal chat data to service logs.
  console.error("Chat bridge stopped: check explicit match/channel settings, connection, authorization and provider quota. No pending votes will be replayed.");
  process.exitCode = 1;
} finally {
  stop();
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
}

}
if ((import.meta as ImportMeta & { main?: boolean }).main) {
  try { await main(); } catch { console.error("Invalid chat runner arguments; no connection started"); process.exitCode = 1; }
}
