"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { getBuffer } from "@/state/worldBuffer";
import { useTeams } from "../hud/teams";
import { renderTimeMs, sampleEntity } from "../interpolation";
import { BALL_R } from "./MatchBall";
import { noteStrike, strike } from "./strike";

const LASTS_MS = 200;
const vertexShader = `
varying vec2 vUv;
uniform float size, behind;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // Faces the lens from just behind the boot, so the leg stays in front of the flash;
  // off the gloves it comes from just before the ball instead, or the keeper would hide it.
  mv.xyz *= 1.0 + behind / max(2.0, -mv.z);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
}`;
const fragmentShader = `
varying vec2 vUv;
uniform float age, turn;
uniform vec3 tint;
void main() {
  float r = length(vUv), angle = atan(vUv.y, vUv.x) + turn;
  // A comic-book pop: uneven spikes shoot out, then the whole star snaps shut. Never hollow.
  float slice = angle * 1.7507, tip = abs(fract(slice) - .5) * 2.0, which = floor(slice + .5);
  float spike = pow(tip, 1.5) * (.66 + .34 * fract(sin(mod(which, 11.0) * 91.7 + turn) * 43.7));
  float grow = (1.0 - pow(1.0 - min(1.0, age * 3.2), 3.0)) * (1.0 - smoothstep(.55, 1.0, age));
  float edge = mix(.40, 1.0, spike) * grow;
  float shape = smoothstep(edge, edge - .05, r);
  float core = smoothstep(edge * .74, edge * .60, r);
  if (shape < .02) discard;
  gl_FragColor = vec4(mix(tint, vec3(1.0, .985, .90), core), shape);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The flash where a boot or a forehead meets the ball, as big as the hit was hard. */
export function KickBurst() {
  const mesh = useRef<THREE.Mesh>(null);
  const teams = useTeams(), roster = useGameStore(state => state.roster);
  const seen = useRef(new Map<number, number>());
  const ballAt = useRef({ x: 0, z: 0, ms: 0, speed: 0, peak: 0 }), waiting = useRef({ atMs: -1e9, team: 0, x: 0, y: 0, z: 0 });
  const uniforms = useMemo(() => ({ age: { value: 1 }, size: { value: 1 }, behind: { value: .5 }, turn: { value: 0 }, tint: { value: new THREE.Color() } }), []);
  useFrame(() => {
    const ball = sampleEntity("ball"), shown = renderTimeMs(), last = ballAt.current;
    if (!ball || !mesh.current) return;
    const elapsed = shown - last.ms, moved = Math.hypot(ball.x - last.x, ball.z - last.z);
    if (elapsed > 0) { last.speed = elapsed < 250 && moved < 12 ? moved / elapsed * 1000 : 0; last.peak = Math.max(last.speed, last.peak * Math.exp(-elapsed / 260)); last.x = ball.x; last.z = ball.z; last.ms = shown; }
    for (const player of roster) {
      const contact = getBuffer(`p:${player.id}`)?.at(-1)?.actionContactAtMs ?? 0, before = seen.current.get(player.id);
      if (contact === before || contact > shown) continue;
      seen.current.set(player.id, contact);
      const pose = sampleEntity(`p:${player.id}`), headed = getBuffer(`p:${player.id}`)?.at(-1)?.actionKind === "header";
      if (pose && (before !== undefined || shown - contact < 200)) waiting.current = { atMs: contact, team: player.team, x: pose.x + Math.cos(pose.facing) * 1.9, y: headed ? 3.2 : BALL_R + .75, z: pose.z + Math.sin(pose.facing) * 1.9 };
    }
    // A keeper's gloves stopping a real shot get the same pop, in glove yellow.
    // Smoothing spreads the stop over several frames, so it is measured against the recent top speed.
    if (last.peak > 14 && last.speed < last.peak * .5 && useGameStore.getState().phase === 2) for (const player of roster) {
      const pose = player.slot === 0 ? sampleEntity(`p:${player.id}`) : null;
      if (!pose || Math.hypot(pose.x - ball.x, pose.z - ball.z) >= 4) continue;
      noteStrike(shown, player.team, last.peak, ball.x, BALL_R + Math.max(0, ball.y), ball.z, true);
      last.peak = 0;
    }
    // The ball shows how hard it was hit a frame or two after the boot arrives.
    const hit = waiting.current;
    if (shown - hit.atMs < 160 && last.speed > 14) { noteStrike(hit.atMs, hit.team, last.speed, hit.x, hit.y, hit.z); hit.atMs = -1e9; }
    const age = (shown - strike.atMs) / LASTS_MS, material = mesh.current.material as THREE.ShaderMaterial;
    mesh.current.visible = age >= 0 && age < 1 && strike.power > .04 && useGameStore.getState().phase === 2;
    if (!mesh.current.visible) return;
    mesh.current.position.set(strike.x, strike.y, strike.z);
    material.uniforms.age.value = age;
    material.uniforms.behind.value = strike.gloves ? -.35 : .5;
    material.uniforms.turn.value = strike.turn;
    material.uniforms.size.value = 1.0 + strike.power * .85;
    (material.uniforms.tint.value as THREE.Color).set(strike.gloves ? "#ffd23c" : teams[strike.team].kit.jersey);
  });
  return <mesh ref={mesh} visible={false} frustumCulled={false} renderOrder={4}>
    <planeGeometry args={[2, 2]} />
    <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} />
  </mesh>;
}
