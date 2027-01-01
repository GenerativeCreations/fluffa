"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGameStore } from "@/state/gameStore";
import { replay, replayMoment, setReplay } from "@/state/replay";
import { getBuffer } from "@/state/worldBuffer";

/** Runs the second look at a goal between the cheer and the restart. */
export function GoalReplay() {
  const goal = useRef({ phase: -1, startedMs: 0, atMs: 0, oldestMs: 0, skipped: false });
  useEffect(() => {
    const skip = () => { goal.current.skipped = true; };
    const key = (event: KeyboardEvent) => { if (event.key === "Enter" && replay.on) skip(); };
    window.addEventListener("fluffa-skip-replay", skip);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("fluffa-skip-replay", skip); window.removeEventListener("keydown", key); setReplay(false); };
  }, []);
  // Ahead of the camera and every athlete, so a frame is wholly live or wholly replayed.
  useFrame(() => {
    const { phase, selectedMatchId } = useGameStore.getState(), now = goal.current;
    if (phase !== now.phase) {
      const from = now.phase;
      now.phase = phase;
      const ball = getBuffer("ball");
      // Only goals this picture has shown happening; a visitor arriving mid-cheer gets the cheer.
      now.skipped = phase !== 3 || from !== 2 || !ball || ball.length < 2 || selectedMatchId == null;
      if (!now.skipped && ball) {
        now.startedMs = performance.now();
        now.atMs = ball[ball.length - 1].t;
        now.oldestMs = ball[0].t;
        replay.side = ball[ball.length - 1].x >= 0 ? 1 : -1;
      }
    }
    const moment = now.skipped ? null : replayMoment(performance.now() - now.startedMs, now.atMs, now.oldestMs);
    if (moment != null) replay.atMs = moment;
    setReplay(moment != null);
  }, -20);
  return null;
}
