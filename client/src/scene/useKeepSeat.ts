"use client";

import { useEffect, useRef } from "react";
import { joinMatch, lastJoinedName } from "@/net/spacetime";
import { useGameStore } from "@/state/gameStore";

/**
 * A phone drops the connection while its owner is in another app, sending the invitation. Coming back
 * to the lobby gives them their place again, instead of asking for their name a second time.
 */
export function useKeepSeat(): void {
  const status = useGameStore((s) => s.status), matchId = useGameStore((s) => s.selectedMatchId);
  const ready = useGameStore((s) => s.worldStatus === "ready"), phase = useGameStore((s) => s.phase);
  const seated = useGameStore((s) => s.myPlayerId != null);
  const seat = useRef<string | null>(null), dropped = useRef(false);

  useEffect(() => {
    if (status !== "connected") { dropped.current = seat.current != null; return; }
    if (seated) { seat.current = matchId; dropped.current = false; return; }
    if (matchId !== seat.current) { seat.current = null; dropped.current = false; return; }
    if (!ready) return;
    // Unseated while connected, by another tab or by leaving: that place is not ours to take back.
    if (!dropped.current) { seat.current = null; return; }
    dropped.current = false;
    const name = lastJoinedName();
    if (phase === 0 && name) void joinMatch(name);
  }, [status, matchId, ready, phase, seated]);
}
