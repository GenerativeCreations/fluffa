// Per-tick match timing kept OUT of the reactive store (it changes 25x/s). The
// HUD/lobby read this via low-frequency intervals.

import { serverClockOffsetMs } from "@/state/worldBuffer";

let clockMs = 0;
let half = 1;
let pauseUntil = 0; // server ms when the current countdown/celebration/etc. resumes

export function setMatchClock(ms: number, h: number, pu: number): void {
  clockMs = ms;
  half = h;
  pauseUntil = pu;
}

export function getMatchClock(): { clockMs: number; half: number; pauseUntil: number } {
  return { clockMs, half, pauseUntil };
}

/** Best estimate of the server's current wall clock (ms since epoch). */
export function serverNowMs(): number {
  return Date.now() + serverClockOffsetMs();
}

export function resetMatchClock(): void { clockMs = 0; half = 1; pauseUntil = 0; }
