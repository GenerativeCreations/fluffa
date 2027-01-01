// The goal, shown again. The server keeps its own time: a replay only changes which moment of
// the already-received match the picture is drawn from.
import { create } from "zustand";

/** Read every frame by the drawing code; `atMs` is the server time being shown. */
export const replay = { on: false, atMs: 0, /** Which goal is being shot at, +1 or -1. */ side: 1 };

/** The same switch for components that draw differently while a replay runs. */
export const useReplay = create<{ on: boolean }>(() => ({ on: false }));

/** How long the server holds play after a goal (CELEBRATION_MS). */
export const GOAL_SHOW_MS = 7000;
const CHEER_MS = 2300;
const LEAD_IN_MS = 2500;
const FOLLOW_MS = 350;
const RATE = .72;
const LENGTH_MS = (LEAD_IN_MS + FOLLOW_MS) / RATE;

/** The match time to show this long after a goal, or null while the picture is live. */
export function replayMoment(sinceGoalMs: number, goalAtMs: number, oldestMs: number): number | null {
  const into = sinceGoalMs - CHEER_MS;
  if (into < 0 || into >= LENGTH_MS) return null;
  const at = goalAtMs - LEAD_IN_MS + into * RATE;
  // Someone who joined a moment ago has nothing to look back on.
  return at < oldestMs ? null : at;
}

export function setReplay(on: boolean) {
  if (replay.on === on) return;
  replay.on = on;
  useReplay.setState({ on });
}
