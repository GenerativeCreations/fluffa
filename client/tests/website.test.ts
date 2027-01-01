import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OLD_ADDRESSES, siteOrigin } from "../src/site/address";
import { COUNTRIES } from "../src/state/countries";
import { deviceFrom } from "../src/state/install";
import { FRIEND_PLAY_URL, quickPlayFromSearch, quickPlayUrl, withoutQuickPlay } from "../src/state/quickPlay";

const HERE = dirname(fileURLToPath(import.meta.url)), PUBLIC = join(HERE, "../public");
const search = (url: string) => new URL(url, "https://fluffa.test").search;

test("the website's Play buttons ask for a match, with or without a nation", () => {
  assert.deepEqual(quickPlayFromSearch(search(quickPlayUrl())), { nation: null, friend: false });
  assert.deepEqual(quickPlayFromSearch(search(quickPlayUrl(0))), { nation: 0, friend: false });
  assert.deepEqual(quickPlayFromSearch(search(quickPlayUrl(COUNTRIES.length - 1))), { nation: COUNTRIES.length - 1, friend: false });
});

test("an invitation beats quick play, and nonsense nations are left out", () => {
  assert.deepEqual(quickPlayFromSearch(""), null);
  assert.deepEqual(quickPlayFromSearch("?quick=0"), null);
  assert.deepEqual(quickPlayFromSearch("?quick=1&match=7"), null);
  for (const nation of ["48", "-1", "1e1", "abc", "", "4.5"]) assert.deepEqual(quickPlayFromSearch(`?quick=1&nation=${nation}`), { nation: null, friend: false });
});

test("Play with a friend asks for a match that waits, and a friend's own link still wins", () => {
  assert.deepEqual(quickPlayFromSearch(search(FRIEND_PLAY_URL)), { nation: null, friend: true });
  assert.deepEqual(quickPlayFromSearch("?friend=1&match=7"), null);
  assert.deepEqual(quickPlayFromSearch("?friend=yes"), null);
  assert.deepEqual(withoutQuickPlay("https://fluffa.test/play?friend=1"), "https://fluffa.test/play");
});

test("a spent request leaves the rest of the address alone", () => {
  assert.deepEqual(withoutQuickPlay("https://fluffa.test/play?quick=1&nation=3&quality=low"), "https://fluffa.test/play?quality=low");
});

function visitFront(query: string, app: { standalone?: boolean; iosApp?: boolean } = {}) {
  let went: string | null = null;
  new Function("location", "navigator", "matchMedia", OLD_ADDRESSES)(
    { search: query, replace: (url: string) => { went = url; } },
    { standalone: app.iosApp ?? false },
    () => ({ matches: app.standalone ?? false }),
  );
  return went;
}

test("old invitations and old home-screen icons still open the game", () => {
  assert.deepEqual(visitFront("?match=12"), "/play?match=12");
  assert.deepEqual(visitFront("?quality=low&match=12"), "/play?quality=low&match=12");
  assert.deepEqual(visitFront("", { iosApp: true }), "/play");
  assert.deepEqual(visitFront("", { standalone: true }), "/play");
  assert.deepEqual(visitFront(""), null);
  assert.deepEqual(visitFront("?rematch=1"), null);
});

test("the public address follows the game socket's host", () => {
  assert.deepEqual(siteOrigin("wss://play.fluffa.test"), "https://play.fluffa.test");
  assert.deepEqual(siteOrigin("ws://127.0.0.1:3001"), "http://127.0.0.1:3001");
  assert.ok(siteOrigin(undefined).startsWith("http://127.0.0.1"));
});

test("install steps match the device, including iPads that call themselves Macs", () => {
  assert.deepEqual(deviceFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", "iPhone", 5), "ios");
  assert.deepEqual(deviceFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), "ios");
  assert.deepEqual(deviceFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0), "computer");
  assert.deepEqual(deviceFrom("Mozilla/5.0 (Linux; Android 16; Pixel 10)", "Linux armv81", 5), "android");
});

test("every picture the app and the website name exists", () => {
  const manifest = JSON.parse(readFileSync(join(PUBLIC, "manifest.webmanifest"), "utf8"));
  const named = [...manifest.icons, ...manifest.screenshots].map((image: { src: string }) => image.src);
  const site = ["../src/app/page.tsx", "../src/site/InstallPanel.tsx"].map((file) => readFileSync(join(HERE, file), "utf8")).join();
  for (const [path] of site.matchAll(/\/(?:site|icon)[\w/-]*\.(?:jpg|png)/g)) named.push(path);
  for (const [, clip] of site.matchAll(/<Clip name="(\w+)"/g)) named.push(`/site/${clip}.jpg`, `/site/${clip}.mp4`);
  for (const { lineup } of COUNTRIES) for (const key of lineup) named.push(`/portraits/large/${key}.webp`);
  assert.deepEqual(named.filter((path) => !existsSync(join(PUBLIC, path))), []);
  assert.deepEqual(manifest.start_url, "/play");
});
