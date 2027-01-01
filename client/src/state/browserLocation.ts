export const BROWSER_LOCATION_CHANGE = "fluffa-location-change";

/** Subscribe to user navigation and the app's History API writes. */
export function subscribeBrowserLocation(change: () => void): () => void {
  window.addEventListener("popstate", change);
  window.addEventListener("hashchange", change);
  window.addEventListener(BROWSER_LOCATION_CHANGE, change);
  return () => {
    window.removeEventListener("popstate", change);
    window.removeEventListener("hashchange", change);
    window.removeEventListener(BROWSER_LOCATION_CHANGE, change);
  };
}

export function browserHref(): string {
  return window.location.href;
}

export function serverHref(): string {
  return "";
}

function publishLocationChange(): void {
  window.dispatchEvent(new Event(BROWSER_LOCATION_CHANGE));
}

export function pushBrowserUrl(url: string): void {
  window.history.pushState(null, "", url);
  publishLocationChange();
}

export function replaceBrowserUrl(url: string): void {
  window.history.replaceState(null, "", url);
  publishLocationChange();
}
