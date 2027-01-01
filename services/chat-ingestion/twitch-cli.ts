import { chatConfigurationPresence, readChatConfiguration } from "./configuration";
import { runRecoveringChatBridge } from "./bridge";
import { runTwitchChat } from "./twitch";
import { runValidatedTwitchSession } from "./twitch-auth";
import { createTwitchGrantFileStore } from "./twitch-grant-store";
import { createTwitchGrantManager } from "./twitch-refresh";

const required=(name:string)=>{const value=process.env[name];if(!value)throw new Error(`Set ${name} in the service environment`);return value;};
export async function main(args = process.argv.slice(2)): Promise<void> {
  if (args.length) {
    if (args.length !== 1 || args[0] !== "--check-config") throw new Error("Use no arguments or --check-config; credentials belong in the service environment");
    console.log(JSON.stringify(chatConfigurationPresence("twitch", Object.keys(process.env)))); return;
  }
const controller=new AbortController();
const stop=()=>controller.abort();
process.once("SIGINT",stop);process.once("SIGTERM",stop);
try {
  const config=readChatConfiguration("twitch",process.env);
  const {uri,database,matchId}=config;
  const matchToken = process.env.FLUFFA_CHAT_MATCH_TOKEN;
  const broadcasterUserId=config.broadcasterUserId!, userId=config.userId!, clientId=config.clientId!;
  const {connectVoteSink} = await import("./spacetime");
  let getAccessToken:(signal:AbortSignal)=>Promise<string>;
  let refreshAccessToken:((rejectedAccessToken:string,signal:AbortSignal)=>Promise<string>)|undefined;
  const grantPath=process.env.FLUFFA_TWITCH_GRANT_FILE;
  if(grantPath) {
    const store=createTwitchGrantFileStore(grantPath);
    const grant=createTwitchGrantManager({clientId,clientSecret:process.env.FLUFFA_TWITCH_CLIENT_SECRET,
      initialGrant:await store.load(controller.signal),persistGrant:store.save,signal:controller.signal});
    getAccessToken=grant.getAccessToken;refreshAccessToken=grant.refreshAccessToken;
  } else {
    required("FLUFFA_TWITCH_ACCESS_TOKEN");
    getAccessToken=async()=>required("FLUFFA_TWITCH_ACCESS_TOKEN");
  }
  const counters=await runValidatedTwitchSession({clientId,userId,signal:controller.signal,
    getAccessToken,refreshAccessToken,
    work:auth=>runRecoveringChatBridge({channels:{twitch:broadcasterUserId},signal:auth.signal,
      status:status=>console.log(JSON.stringify({provider:"twitch",status})),
      connect:context=>connectVoteSink({...context,uri,database,matchId,token:matchToken}),
      source:context=>runTwitchChat({...context,broadcasterUserId,userId,clientId,
        getAccessToken:auth.getAccessToken,refreshAccessToken:auth.refreshAccessToken,
        status:status=>console.log(JSON.stringify({provider:"twitch",status}))}),
    }),
  });
  console.log(JSON.stringify({status:"stopped",counters}));
} catch {
  console.error("Chat bridge stopped: check explicit match/channel settings, connection and Twitch user authorization. No pending votes will be replayed.");
  process.exitCode=1;
} finally {
  stop();process.removeListener("SIGINT",stop);process.removeListener("SIGTERM",stop);
}

}
if ((import.meta as ImportMeta & { main?: boolean }).main) {
  try { await main(); } catch { console.error("Invalid chat runner arguments; no connection started"); process.exitCode = 1; }
}
