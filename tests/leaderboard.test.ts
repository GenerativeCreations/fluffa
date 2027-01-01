import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { leaderboardRefresh, leaderboardSnapshot, leaderboardSubscription, type RankedProfile } from "../client/src/state/leaderboard";
import { useGameStore } from "../client/src/state/gameStore";
// Test the installed 2.6 cache implementation, not a callback-order model.
// Resolve inside the installed external package, not a source-candidate file.
const sdkEntry = import.meta.resolve("spacetimedb", fileURLToPath(new URL("../client/package.json", import.meta.url)));
const { TableCacheImpl } = await import(new URL("../src/sdk/table_cache.ts", sdkEntry).href);

const row = (rank: number, identity = String(rank)): RankedProfile => ({ rank, identity, name: identity, goals: 2, wins: 1, matches: 3 });

describe("bounded committed leaderboard", () => {
  test("rank order survives unchanged UI wins/goals stable sort", () => {
    const rows = leaderboardSnapshot([row(2, "z"), row(0, "b"), row(1, "a")]);
    expect([...rows].sort((a, b) => b.wins - a.wins || b.goals - a.goals).map(r => r.identity)).toEqual(["b", "a", "z"]);
    expect(rows.every(r => !("rank" in r))).toBe(true);
  });

  test("actual SDK replacement callbacks see final cache and publish once", () => {
    // Minimal resolved table definition: rank is the only primary key.
    const cache = new TableCacheImpl({ sourceName: "leaderboard_entry", columns: { rank: { columnMetadata: { isPrimaryKey: true } } }, resolvedIndexes: [], isEvent: false } as any);
    const pending: (() => void)[] = [];
    const snapshots: string[][] = [];
    const refresh = leaderboardRefresh(() => cache.iter() as Iterable<RankedProfile>, rows => {
      useGameStore.getState().setLeaderboard(rows);
      snapshots.push(rows.map(r => r.identity));
    }, () => true, cb => pending.push(cb));
    cache.onInsert(refresh); cache.onUpdate(refresh); cache.onDelete(refresh);
    const apply = (operations: any[]) => {
      const callbacks = cache.applyOperations(operations, {} as any);
      for (const callback of callbacks) { expect([...cache.iter()].length).toBeLessThanOrEqual(5); callback.cb(); }
      expect(pending.length).toBe(1);
      pending.shift()!();
      expect(useGameStore.getState().profiles.length).toBeLessThanOrEqual(5);
    };
    const old = Array.from({ length: 5 }, (_, i) => row(i));
    apply(old.map(r => ({ type: "insert", rowId: r.rank, row: r })));
    const next = old.map(r => row(r.rank, `new${r.rank}`));
    apply([...next.map(r => ({ type: "insert", rowId: r.rank, row: r })), ...old.map(r => ({ type: "delete", rowId: r.rank, row: r }))]);
    expect(snapshots).toEqual([["0", "1", "2", "3", "4"], ["new0", "new1", "new2", "new3", "new4"]]);
    // Trailing deletes, and then empty bootstrap projection, replace rather than merge.
    apply(next.slice(2).map(r => ({ type: "delete", rowId: r.rank, row: r })));
    expect(useGameStore.getState().profiles.map(r => r.identity)).toEqual(["new0", "new1"]);
    apply(next.slice(0, 2).map(r => ({ type: "delete", rowId: r.rank, row: r })));
    expect(useGameStore.getState().profiles).toEqual([]);
  });

  test("optional failure and stale generation suppress queued publication", () => {
    const pending: (() => void)[] = []; let available = true; let epoch = 1;
    const refresh = leaderboardRefresh(() => [row(0)], rows => useGameStore.getState().setLeaderboard(rows), () => available && epoch === 1, cb => pending.push(cb));
    useGameStore.getState().setLeaderboard([]);
    refresh(); available = false; pending.shift()!();
    expect(useGameStore.getState().profiles).toEqual([]);
    available = true; refresh(); epoch = 2; pending.shift()!();
    expect(useGameStore.getState().profiles).toEqual([]);
  });

  test("missing optional table clears rows without affecting connection and ignores late applied", () => {
    const pending: (() => void)[] = [];
    useGameStore.getState().setStatus("connected");
    const optional = leaderboardSubscription(() => [row(0)], rows => useGameStore.getState().setLeaderboard(rows), () => true, cb => pending.push(cb));
    optional.applied(); optional.failed(); optional.applied();
    pending.splice(0).forEach(cb => cb());
    expect(useGameStore.getState().profiles).toEqual([]);
    expect(useGameStore.getState().status).toBe("connected");
  });

  test("snapshot and store defensively cap oversized inputs", () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(i));
    expect(leaderboardSnapshot(rows).length).toBe(5);
    useGameStore.getState().setLeaderboard(rows);
    expect(useGameStore.getState().profiles.length).toBe(5);
  });
});
