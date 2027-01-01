import type { PlayerMeta } from "@/state/gameStore";

/** Who lifts the trophy at full time: the winners' top scorer, else their first outfielder. Null while playing or after a draw. */
export function champion<T extends Pick<PlayerMeta, "id" | "team" | "slot" | "goals">>(phase: number, score0: number, score1: number, roster: readonly T[]): T | null {
  if (phase !== 5 || score0 === score1) return null;
  const team = score0 > score1 ? 0 : 1;
  let best: T | null = null;
  for (const player of roster) {
    if (player.team !== team) continue;
    // Keepers only step up when they scored or nobody else is there.
    if (!best || rank(player) > rank(best)) best = player;
  }
  return best;
}
const rank = (player: { goals: number; slot: number }) => player.goals * 100 - (player.slot === 0 ? 50 : player.slot);

/** Height of the winners' step above the grass. */
export const PODIUM_HEIGHT = .5;
