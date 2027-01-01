import { COUNTRIES } from "./countries";
import { matchIdFromSearch } from "./matchSelection";

/**
 * What an address can ask the game to start:
 * `/play?quick=1&nation=5` goes straight to kick-off against the computer, with an optional nation;
 * `/play?friend=1` makes a match and waits in its lobby with the invitation ready to send.
 */
export interface QuickPlayRequest { nation: number | null; friend: boolean }

const QUICK = "quick", NATION = "nation", FRIEND = "friend";

export function quickPlayUrl(nation?: number): string {
  return `/play?${QUICK}=1${nation == null ? "" : `&${NATION}=${nation}`}`;
}

export const FRIEND_PLAY_URL = `/play?${FRIEND}=1`;

/** Null unless a match of one's own was asked for. An invitation always wins over it. */
export function quickPlayFromSearch(search: string): QuickPlayRequest | null {
  const query = new URLSearchParams(search), friend = query.get(FRIEND) === "1";
  if ((!friend && query.get(QUICK) !== "1") || matchIdFromSearch(search) != null) return null;
  const raw = query.get(NATION) ?? "", nation = /^\d{1,2}$/.test(raw) ? Number(raw) : -1;
  return { nation: nation >= 0 && nation < COUNTRIES.length ? nation : null, friend };
}

/** The same address without the request, so a refresh or a shared link never starts another match. */
export function withoutQuickPlay(href: string): string {
  const url = new URL(href);
  for (const key of [QUICK, NATION, FRIEND]) url.searchParams.delete(key);
  return url.toString();
}
