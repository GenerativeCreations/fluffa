import { test, expect } from "bun:test";
import { createServer } from "node:http";
import { awaitChatConsent } from "../services/chat-ingestion/oauth-callback";

async function port() {
  const server=createServer();await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const number=(server.address() as {port:number}).port;
  await new Promise<void>(resolve=>server.close(()=>resolve()));return number;
}
async function closed(number: number) {
  const server=createServer();await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(number,"127.0.0.1",resolve);});
  await new Promise<void>(resolve=>server.close(()=>resolve()));
}

test("actual loopback consent listener rejects wrong Host/state, stays usable, returns no credential in response", async()=>{
  const number=await port(),redirectUri=`http://127.0.0.1:${number}/oauth/callback`;
  let ready!:()=>void;const listening=new Promise<void>(resolve=>{ready=resolve;});
  const run=awaitChatConsent({redirectUri,state:"fixture-state",signal:new AbortController().signal,ready});
  await listening;
  const badHost=await fetch(redirectUri+"?state=fixture-state&code=fixture-code",{headers:{Host:"attacker.test"}});
  expect(badHost.status).toBe(400);
  const wrong=await fetch(redirectUri+"?state=wrong&code=fixture-code");expect(wrong.status).toBe(400);
  expect(await wrong.text()).not.toContain("fixture-code");
  const correct=await fetch(redirectUri+"?state=fixture-state&code=fixture-code");
  expect(correct.status).toBe(200);expect(correct.headers.get("cache-control")).toBe("no-store");
  expect(await correct.text()).not.toContain("fixture-code");expect(await run).toBe("fixture-code");await closed(number);
});

test("cancelled actual listener closes its port and bind failure never calls ready", async()=>{
  const number=await port();const controller=new AbortController();let ready!:()=>void;
  const listening=new Promise<void>(resolve=>{ready=resolve;});
  const run=awaitChatConsent({redirectUri:`http://127.0.0.1:${number}/oauth/callback`,state:"fixture",signal:controller.signal,ready});
  run.catch(()=>{});await listening;controller.abort();await expect(run).rejects.toThrow("cancelled");await closed(number);
  const occupied=createServer();await new Promise<void>(resolve=>occupied.listen(0,"127.0.0.1",resolve));
  const busy=(occupied.address() as {port:number}).port;let called=false;
  try {await expect(awaitChatConsent({redirectUri:`http://127.0.0.1:${busy}/oauth/callback`,state:"fixture",signal:new AbortController().signal,
    ready:()=>{called=true;}})).rejects.toThrow("listener unavailable");expect(called).toBe(false);}
  finally {await new Promise<void>(resolve=>occupied.close(()=>resolve()));}
});

test("correct-state human denial terminates loopback attempt without logging provider details", async()=>{
  const number=await port();let ready!:()=>void;const listening=new Promise<void>(resolve=>{ready=resolve;});
  const uri=`http://127.0.0.1:${number}/oauth/callback`;
  const run=awaitChatConsent({redirectUri:uri,state:"fixture-state",signal:new AbortController().signal,ready});run.catch(()=>{});await listening;
  const response=await fetch(uri+"?state=fixture-state&error=access_denied&error_description=private-payload");
  expect(await response.text()).not.toContain("private-payload");await expect(run).rejects.toThrow("declined");await closed(number);
});
