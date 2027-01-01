/** The public address this build is made for. The page and the game socket share one host. */
export function siteOrigin(socketUri: string | undefined): string {
  try {
    const url = new URL(socketUri ?? "");
    return `${url.protocol === "wss:" || url.protocol === "https:" ? "https" : "http"}://${url.host}`;
  } catch {
    return "http://127.0.0.1:47038";
  }
}

/**
 * Runs before the website paints. Invitations sent when the game lived at the front address, and
 * home-screen icons saved then, still open the game.
 */
export const OLD_ADDRESSES = `(function(){var q=location.search;if(/[?&]match=/.test(q)||navigator.standalone===true||matchMedia("(display-mode: standalone)").matches)location.replace("/play"+q)})()`;
