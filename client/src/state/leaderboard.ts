import type { ProfileLite } from "./gameStore";

export type RankedProfile = ProfileLite & { rank: number };

/** SDK cache is already final for a transaction before any row callback runs. */
export function leaderboardSnapshot(rows: Iterable<RankedProfile>): ProfileLite[] {
  return [...rows].sort((a, b) => a.rank - b.rank).slice(0, 5)
    .map(({ rank: _rank, ...profile }) => profile);
}

/** Coalesce row callbacks; generation/availability are checked again at flush. */
export function leaderboardRefresh(
  read: () => Iterable<RankedProfile>,
  publish: (rows: ProfileLite[]) => void,
  current: () => boolean,
  enqueue: (flush: () => void) => void = queueMicrotask,
): () => void {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    enqueue(() => {
      pending = false;
      if (current()) publish(leaderboardSnapshot(read()));
    });
  };
}

/** Optional subscription failure is terminal for this connection, never global. */
export function leaderboardSubscription(
  read: () => Iterable<RankedProfile>,
  publish: (rows: ProfileLite[]) => void,
  current: () => boolean,
  enqueue: (flush: () => void) => void = queueMicrotask,
) {
  let available = false;
  let failed = false;
  const changed = leaderboardRefresh(read, publish, () => available && current(), enqueue);
  return {
    changed,
    applied() {
      if (!current() || failed) return;
      available = true;
      changed();
    },
    failed() {
      if (!current()) return;
      failed = true;
      available = false;
      publish([]);
    },
  };
}
