"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { serverNowMs } from "@/state/matchClock";
import { laneOpen, passTarget, type PassSpot } from "@/state/passAim";
import { sampleEntity } from "../interpolation";

const vertexShader = `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const fragmentShader = `
varying vec2 vUv;
uniform float shown;
uniform float open;
uniform float time;
void main() {
  float r = length(vUv), a = atan(vUv.y, vUv.x) + time * .9, px = fwidth(r);
  // Four turning arcs, so it never reads as the solid ring under your own player.
  float arc = smoothstep(-.1, .1, cos(a * 4.0) + mix(.35, .75, open));
  float ring = (1.0 - smoothstep(.075, .075 + px * 1.5, abs(r - .7))) * arc;
  float glow = (1.0 - smoothstep(0.0, .7, r)) * .34;
  vec3 tint = mix(vec3(1.0, .3, .16), vec3(.72, 1.0, .95), open);
  float alpha = max(ring * .95, glow) * shown;
  if (alpha < .01) discard;
  gl_FragColor = vec4(tint * 1.35, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0], SIZE: [number, number] = [5.6, 5.6];
/** Close enough to the ball, on the ground, to play it. */
const AT_FEET = 3.4;

/** While you have the ball: the team-mate a pass would go to. Pale when the way is open, coral when it is not. */
export function PassMarker() {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ shown: { value: 0 }, open: { value: 1 }, time: { value: 0 } }), []);
  const marked = useRef<number | null>(null);
  const spots = useRef<PassSpot[]>([]);
  useFrame(({ clock }, dt) => {
    if (!mesh.current || !material.current) return;
    const { myPlayerId, phase, roster } = useGameStore.getState();
    const { shown, open, time } = material.current.uniforms;
    const pose = phase === 2 && myPlayerId != null ? sampleEntity(`p:${myPlayerId}`) : null, ball = pose && sampleEntity("ball");
    let target: PassSpot | null = null;
    if (pose && ball && ball.y < 1.2 && Math.hypot(ball.x - pose.x, ball.z - pose.z) < AT_FEET) {
      const now = serverNowMs(), all = spots.current;
      let count = 0, me: PassSpot | null = null;
      for (const player of roster) {
        const at = sampleEntity(`p:${player.id}`);
        if (!at) continue;
        const spot = all[count] ??= { id: 0, team: 0, x: 0, z: 0, out: false, chat: false };
        count++;
        spot.id = player.id; spot.team = player.team; spot.x = at.x; spot.z = at.z;
        spot.out = player.red || player.downedUntilMs > now; spot.chat = player.chat;
        if (player.id === myPlayerId) me = spot;
      }
      all.length = count;
      target = me && passTarget(me, pose.facing, all);
      if (me && target) open.value = THREE.MathUtils.damp(target.id === marked.current ? open.value : 0, laneOpen(me, target, all) ? 1 : 0, 14, dt);
    }
    // A new team-mate fades in from nothing; losing the ball fades the last one out where it is.
    if (target && target.id !== marked.current) { marked.current = target.id; shown.value = 0; }
    shown.value = THREE.MathUtils.damp(shown.value, target ? 1 : 0, 12, dt);
    time.value = clock.elapsedTime;
    const at = marked.current != null && shown.value > .02 ? sampleEntity(`p:${marked.current}`) : null;
    mesh.current.visible = at != null;
    if (at) mesh.current.position.set(at.x, .05, at.z);
  });
  return <mesh ref={mesh} rotation={FLAT} renderOrder={2} visible={false}>
    <planeGeometry args={SIZE} />
    <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
  </mesh>;
}
