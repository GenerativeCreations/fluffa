"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { getCam } from "@/state/cameraControls";
import { useGameStore } from "@/state/gameStore";
import { bounce, fanfare, header, kick, net, save, tick, voice, whistle } from "@/state/sound/effects";
import { mixSound, play, swell } from "@/state/sound/engine";
import { danger, listenToBall, newEar, placeSound, voiceSize } from "@/state/sound/matchEar";
import { getBuffer } from "@/state/worldBuffer";
import { renderTimeMs, sampleEntity } from "../interpolation";
import { athleteAnimal } from "../hud/names";
import { usePitchGeometry } from "../pitchGeometry";
import { cameraFocus } from "./BroadcastCamera";
import { strike, strikePower } from "./strike";

/** Listens to the drawn match, so a thump lands on the frame the boot does. */
export function MatchSound() {
  const { halfX } = usePitchGeometry();
  const phase = useGameStore(state => state.phase), inMatch = useGameStore(state => state.selectedMatchId != null && state.worldStatus === "ready");
  const seen = useRef(new Map<number, number>()), ear = useRef(newEar()), last = useRef({ saveMs: -1e9, phase: -1, mixedAt: 0, heat: 0, x: 0, z: 0, ms: 0, speed: 0 });
  const pending = useRef<{ atMs: number; headed: boolean; x: number; z: number } | null>(null);

  useEffect(() => {
    const before = last.current.phase;
    last.current.phase = phase;
    // Joining halfway through is not a kick-off: only changes that were watched make a noise.
    if (!inMatch || before < 0 || before === phase) return;
    if (phase === 1) {
      const beeps = [0, 1000, 2000].map(after => setTimeout(() => play(cue => tick(cue), { level: .8 }), after));
      return () => beeps.forEach(clearTimeout);
    }
    if (phase === 2 && before !== 4) play(cue => whistle(cue, [.42]));
    if (phase === 2 && before === 1) swell("roar", .4);
    if (phase === 4) { play(cue => whistle(cue, [.3, .75])); }
    if (phase === 3) {
      const state = useGameStore.getState(), goal = state.events.findLast(event => event.kind === 0), scorer = goal && athleteAnimal(state, goal.team, goal.who);
      const against = goal && state.myTeam != null && goal.team !== state.myTeam;
      play(net); swell("roar", against ? .55 : 1.1);
      if (against) swell("groan", .8); else play(fanfare, { level: .8 });
      const shout = setTimeout(() => play(cue => voice(cue, voiceSize(scorer?.build ?? "normal"), "cheer"), { level: .9 }), 900);
      return () => clearTimeout(shout);
    }
    if (phase === 5) {
      play(cue => whistle(cue, [.28, .28, 1.1]));
      const party = setTimeout(() => { swell("roar", 1); play(fanfare); }, 1300);
      return () => clearTimeout(party);
    }
  }, [phase, inMatch]);
  useEffect(() => () => mixSound({ menu: true, heat: 0, singing: false, quiet: 0 }), []);

  useFrame(({ clock: { elapsedTime } }) => {
    const state = useGameStore.getState(), now = renderTimeMs(), ball = sampleEntity("ball"), memory = last.current;
    const playing = inMatch && state.phase >= 1;
    if (elapsedTime - memory.mixedAt > .12 || elapsedTime < memory.mixedAt) {
      memory.mixedAt = elapsedTime;
      memory.heat += ((ball && state.phase === 2 ? danger(ball.x, ball.z, halfX) : 0) - memory.heat) * .16;
      // The song comes and goes: sixteen seconds of every forty, and never over a goal.
      mixSound({ menu: !playing, playing: state.phase === 2, heat: memory.heat, singing: state.phase === 1 || state.phase === 2 && elapsedTime % 40 < 18, quiet: 0 });
    }
    if (!playing || !ball) return;
    const at = (x: number, z: number) => placeSound(x, z, cameraFocus.x, cameraFocus.z, getCam().yaw);
    const elapsed = now - memory.ms;
    if (elapsed > 0) {
      const moved = Math.hypot(ball.x - memory.x, ball.z - memory.z);
      memory.speed = elapsed < 250 && moved < 14 ? moved / elapsed * 1000 : 0;
      memory.x = ball.x; memory.z = ball.z; memory.ms = now;
    }
    for (const player of state.roster) {
      const row = getBuffer(`p:${player.id}`)?.at(-1), contact = row?.actionContactAtMs ?? 0, before = seen.current.get(player.id);
      if (contact === before || contact > now) continue;
      seen.current.set(player.id, contact);
      if (before !== undefined && now - contact < 300) pending.current = { atMs: now, headed: row?.actionKind === "header", x: ball.x, z: ball.z };
    }
    // Two frames after the touch the ball has shown how hard it was hit.
    const touch = pending.current;
    if (touch && now - touch.atMs > 30) {
      pending.current = null;
      const power = Math.max(.08, strikePower(memory.speed)), place = at(touch.x, touch.z);
      play(cue => touch.headed ? header(cue) : kick(cue, power), place);
    }
    if (strike.gloves && strike.atMs !== memory.saveMs) {
      if (now - strike.atMs < 300) { play(cue => save(cue, strike.power), at(strike.x, strike.z)); swell("groan", .7); swell("roar", .35); }
      memory.saveMs = strike.atMs;
    }
    const heard = listenToBall(ear.current, ball.y, now);
    if (heard && state.phase === 2) play(cue => bounce(cue, heard.strength), at(ball.x, ball.z));
  });
  return null;
}
