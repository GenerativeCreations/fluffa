import { matchUrl, parseMatchId } from "./matchSelection";

/** Build an invitation URL from the selected store ID without narrowing through Number. */
export function canonicalShareUrl(href: string, selectedMatchId: string | null): string | null {
  const matchId = parseMatchId(selectedMatchId);
  if (matchId == null) return null;
  try {
    return matchUrl(href, matchId);
  } catch {
    return null;
  }
}
