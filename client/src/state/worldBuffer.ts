// Imperative ring buffers for ALL moving entities (ball + every player),
// keyed by string id ("ball", "p:<id>"). Snapshots are pushed from SpacetimeDB
// row callbacks and read in the render loop. This module NEVER triggers a React
// re-render — the separation from the reactive gameStore is the core perf rule.

export interface Snapshot {
  t: number; // server_time_ms
  x: number;
  z: number;
  y?: number; // height above the pitch (ball arc); omitted/0 for grounded entities
  facing: number; // heading angle (radians); 0 for the ball
  actionKind?: "kick" | "header"; // last server-confirmed contact, not an input/cooldown
  actionContactAtMs?: number;
  slideUntilMs?: number; // so a replay shows lunges and falls as they happened
  downedUntilMs?: number;
}

const MAX_SNAPSHOTS = 260; // ten seconds at 25 Hz: enough to show a goal again
const buffers = new Map<string, Snapshot[]>();

// Smoothed clock offset: serverClockMs ≈ Date.now() + clockOffsetMs.
let clockOffsetMs = 0;
let haveOffset = false;
let haveGameClock = false;

// How far behind the feed to draw. Each update is late by a different amount, and the picture has to
// wait for the slow ones: longer than one 40 ms step on any line, but no longer than this line needs.
const STEP_MS = 40, SHORTEST_DELAY_MS = 60, LONGEST_DELAY_MS = 140, FIRST_DELAY_MS = 90;
let lateness = FIRST_DELAY_MS - STEP_MS;
let delayMs = FIRST_DELAY_MS, delayAtMs = 0;

/** Rises quickly when an update is late, and forgets it slowly, so one hiccup does not start a stutter. */
function noteLateness(ms: number): void {
  const late = Math.min(Math.max(0, ms), LONGEST_DELAY_MS - STEP_MS);
  lateness += (late - lateness) * (late > lateness ? .2 : .004);
}

/** Eases towards what the line needs by at most a twentieth of real time, too little to see as a change of pace. */
export function interpolationDelayMs(now = Date.now()): number {
  const wanted = Math.min(LONGEST_DELAY_MS, Math.max(SHORTEST_DELAY_MS, STEP_MS + lateness + 6));
  const most = Math.min(200, Math.max(0, now - delayAtMs)) * .05;
  delayAtMs = now;
  delayMs += Math.min(most, Math.max(-most, wanted - delayMs));
  return delayMs;
}

function noteServerTime(serverMs: number): void {
  const sample = serverMs - Date.now();
  if (haveOffset && haveGameClock) noteLateness(clockOffsetMs - sample);
  if (!haveOffset) {
    clockOffsetMs = sample;
    haveOffset = true;
  } else {
    clockOffsetMs += (sample - clockOffsetMs) * 0.05;
  }
}

export function pushSnapshot(key: string, s: Snapshot): void {
  let buf = buffers.get(key);
  if (!buf) {
    buf = [];
    buffers.set(key, buf);
  }
  buf.push(s);
  if (buf.length > MAX_SNAPSHOTS) buf.shift();
  if (!haveGameClock) noteServerTime(s.t);
}

// C2: feed the clock offset from the `game` row too. Moving-entity snapshots stop flowing in the
// lobby (only the game row keeps ticking there), so without this the offset seeds from a
// minutes-old row and stays stale until kickoff — causing frozen/teleporting players and bogus
// cooldown/pose timers for the first ~second of play.
export function noteServerClock(serverMs: number): void {
  // Initial entity rows may be minutes old. The first live game row must replace that seed,
  // not slowly blend toward it; subsequent entity arrivals must not drag the clock backward.
  if (!haveGameClock) {
    haveOffset = false;
    haveGameClock = true;
  }
  noteServerTime(serverMs);
}

export function getBuffer(key: string): Snapshot[] | undefined {
  return buffers.get(key);
}

export function removeEntity(key: string): void {
  buffers.delete(key);
}

export function clearAll(): void {
  buffers.clear();
}

/** Forget the smoothed clock offset so it re-seeds cleanly after a reconnect. */
export function resetClock(): void {
  clockOffsetMs = 0;
  haveOffset = false;
  haveGameClock = false;
  lateness = FIRST_DELAY_MS - STEP_MS;
  delayMs = FIRST_DELAY_MS;
}

export function serverClockOffsetMs(): number {
  return clockOffsetMs;
}

export function hasClock(): boolean {
  return haveOffset;
}
