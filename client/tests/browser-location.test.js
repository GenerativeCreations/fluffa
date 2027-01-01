import { afterEach, expect, test } from "bun:test";
import {
  browserHref,
  pushBrowserUrl,
  replaceBrowserUrl,
  subscribeBrowserLocation,
} from "../src/state/browserLocation";

const originalWindow = globalThis.window;

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

test("app history writes publish one location update and preserve the exact URL", () => {
  const target = new EventTarget();
  const location = { href: "https://fluffa.test/?match=9007199254740993" };
  const fakeWindow = Object.assign(target, {
    location,
    history: {
      pushState: (_state, _title, url) => { location.href = String(url); },
      replaceState: (_state, _title, url) => { location.href = String(url); },
    },
  });
  globalThis.window = fakeWindow;

  let updates = 0;
  const unsubscribe = subscribeBrowserLocation(() => { updates += 1; });
  pushBrowserUrl("https://fluffa.test/play?match=18446744073709551615");
  expect(browserHref()).toBe("https://fluffa.test/play?match=18446744073709551615");
  expect(updates).toBe(1);

  replaceBrowserUrl("https://fluffa.test/?match=9007199254740993");
  expect(browserHref()).toBe("https://fluffa.test/?match=9007199254740993");
  expect(updates).toBe(2);

  fakeWindow.dispatchEvent(new Event("popstate"));
  expect(updates).toBe(3);
  unsubscribe();
  fakeWindow.dispatchEvent(new Event("hashchange"));
  expect(updates).toBe(3);
});
