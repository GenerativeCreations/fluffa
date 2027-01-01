import type { MatchListingLite, PlayerMeta } from "./gameStore";

type Person = Pick<PlayerMeta, "id" | "name" | "ready" | "isBot">;

/** Everyone in the lobby who is a person and not me. */
export function companyIn<P extends Person>(roster: readonly P[], myPlayerId: number | null): P[] {
  return roster.filter((p) => !p.isBot && p.id !== myPlayerId);
}

/** Someone who never typed a name is called "Player", which reads badly in a sentence. */
export function calledName(name: string): string {
  return name === "Player" ? "Your friend" : name;
}

/** The one line at the top of the lobby: what is happening, and what to do about it. */
export function lobbyHeadline(company: readonly Person[], joined: boolean, ready: boolean, starting: boolean): string {
  if (starting) return "Starting…";
  const [first] = company, several = company.length > 1;
  const who = first && (several ? `${calledName(first.name)} and ${company.length - 1} more` : calledName(first.name));
  const be = several ? "are" : "is";
  if (!joined) return who ? `${who} ${be} waiting for you` : "Pick a name and take the pitch";
  if (!who) return "Send your friend the link";
  if (ready) return several ? "Waiting for the others to ready up" : `Waiting for ${first.name === "Player" ? "your friend" : first.name} to ready up`;
  return company.every((p) => p.ready) ? `${who} ${be} ready. Your turn` : `${who} ${be} here. Ready up to kick off`;
}

/**
 * The server lets a person own one match. Going back to it keeps an invitation already sent working;
 * a finished-with match nobody is in is better replaced by a new one.
 */
export function canReopen(listing: Pick<MatchListingLite, "phase" | "connectedHumans"> | undefined): boolean {
  return listing != null && (listing.phase === 0 || listing.connectedHumans > 0);
}
