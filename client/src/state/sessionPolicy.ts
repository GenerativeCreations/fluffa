import type { ConnStatus, WorldStatus } from "./gameStore";

export function joinBlockReason(
  status: ConnStatus,
  selectedMatchId: string | null,
  worldStatus: WorldStatus,
): string | null {
  if (status !== "connected") return "Reconnect before joining the match.";
  if (selectedMatchId == null) return "Select a match before joining.";
  if (worldStatus !== "ready") return "Match is still loading. Try again.";
  return null;
}

export async function runJoinRequest(
  blocked: string | null,
  send: () => Promise<boolean>,
  setError: (message: string | null) => void,
): Promise<boolean> {
  if (blocked) {
    setError(blocked);
    return false;
  }
  setError(null);
  return send();
}

// Keep authentication recovery explicit: generic WebSocket failures do not prove a bad token.
export function isAuthenticationFailure(message: string) {
  return /(?:invalid|expired|rejected|malformed)\s+(?:auth(?:entication)?\s+)?(?:token|jwt)|(?:token|jwt).*?(?:invalid|expired|rejected)|unauthorized|\b401\b/i.test(message);
}
export class EventSoundGate {
  private seen = new Set<string>();
  accept(id: string, eventTag: string, atMs: number, nowMs: number) {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
    return (eventTag === "Reducer" || eventTag === "Transaction") && nowMs - atMs >= -1000 && nowMs - atMs <= 2000;
  }
  reset() { this.seen.clear(); }
}
