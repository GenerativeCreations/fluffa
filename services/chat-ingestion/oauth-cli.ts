import { createChatConsent, type ChatProvider } from "./oauth";
import { awaitChatConsent } from "./oauth-callback";
import { checkInitialGrantDestination, initializeChatGrant } from "./initial-grant-store";
import { chatConfigurationPresence } from "./configuration";

export async function main(args = process.argv.slice(2)): Promise<number> {
  const [provider, mode] = args;
  if (args.length !== 2 || (provider !== "twitch" && provider !== "youtube") || (mode !== "--prepare" && mode !== "--authorize")) {
    console.error("Usage: bun services/chat-ingestion/oauth-cli.ts twitch|youtube --prepare|--authorize"); return 1;
  }
  if (mode === "--prepare") {
    console.log(JSON.stringify(chatConfigurationPresence(provider, Object.keys(process.env), true))); return 0;
  }
  const controller = new AbortController(), stop = () => controller.abort();
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const prefix = `FLUFFA_${provider.toUpperCase()}_`;
    const path = process.env[`${prefix}GRANT_FILE`] ?? "";
    await checkInitialGrantDestination(path);
    const attempt = createChatConsent({ provider: provider as ChatProvider,
      clientId: process.env[`${prefix}CLIENT_ID`] ?? "", clientSecret: process.env[`${prefix}CLIENT_SECRET`],
      userId: process.env[`${prefix}USER_ID`], redirectUri: process.env.FLUFFA_CHAT_OAUTH_REDIRECT_URI ?? "" });
    const code = await awaitChatConsent({ redirectUri: process.env.FLUFFA_CHAT_OAUTH_REDIRECT_URI!, state: attempt.state,
      signal: controller.signal, ready: () => {
        console.log("Open the following URL yourself only after reviewing the app, account and read-only scope:");
        console.log(attempt.authorizationUrl);
      } });
    const grant = await attempt.exchange(code, controller.signal);
    await initializeChatGrant(provider, path, grant, controller.signal);
    console.log(JSON.stringify({ provider, status: "initial-grant-stored", credentialsLogged: false }));
    return 0;
  } catch {
    console.error("Initial chat authorization stopped; check app, account, redirect and unused private grant path. No credential values are logged."); return 1;
  } finally {
    stop(); process.removeListener("SIGINT",stop); process.removeListener("SIGTERM",stop);
  }
}
if ((import.meta as ImportMeta & { main?: boolean }).main) process.exitCode = await main();
