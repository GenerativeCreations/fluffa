export const MAX_MATCH_ID = BigInt("18446744073709551615");

/** Parse the canonical decimal URL representation without ever narrowing through Number. */
export function parseMatchId(value: string | null): bigint | null {
  if (value == null || value.length > 20 || !/^(0|[1-9]\d*)$/.test(value)) return null;
  const id = BigInt(value);
  return id <= MAX_MATCH_ID ? id : null;
}

export function matchIdFromSearch(search: string): bigint | null {
  return parseMatchId(new URLSearchParams(search).get("match"));
}

export function matchUrl(href: string, matchId: bigint | null): string {
  const url = new URL(href);
  if (matchId == null) url.searchParams.delete("match");
  else url.searchParams.set("match", matchId.toString(10));
  return url.toString();
}

export function compareMatchIds(a: string, b: string): number {
  const left = parseMatchId(a);
  const right = parseMatchId(b);
  if (left == null || right == null) return a.localeCompare(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function selectedWorldQueries(matchId: bigint): string[] {
  if (matchId < BigInt(0) || matchId > MAX_MATCH_ID) throw new RangeError("match ID must fit u64");
  const id = matchId.toString(10);
  return [
    `SELECT * FROM player WHERE match_id = ${id}`,
    `SELECT * FROM game_event WHERE match_id = ${id}`,
    `SELECT * FROM game WHERE id = ${id}`,
    `SELECT * FROM ball WHERE id = ${id}`,
    `SELECT * FROM referee WHERE id = ${id}`,
    `SELECT * FROM chat_state WHERE id = ${id}`,
  ];
}

export function rowBelongsToSelection(selectedMatchId: string | null, rowMatchId: bigint): boolean {
  return selectedMatchId === rowMatchId.toString(10);
}

export function callbackBelongsToWorld(
  callbackGeneration: number,
  currentGeneration: number,
  selectedMatchId: string | null,
  rowMatchId: bigint,
): boolean {
  return callbackGeneration === currentGeneration && rowBelongsToSelection(selectedMatchId, rowMatchId);
}
