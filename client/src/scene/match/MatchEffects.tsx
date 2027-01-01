"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { replay } from "@/state/replay";
import { serverNowMs } from "@/state/matchClock";
import { getSeason } from "@/state/season";
import { useTeams } from "../hud/teams";
import { sampleEntity } from "../interpolation";
import { usePitchGeometry } from "../pitchGeometry";
import { goalStage } from "./cameraFollow";
import { KickBurst } from "./KickBurst";
import { Podium } from "./Trophy";

const CONFETTI = 760;

const confettiVertex = `
attribute vec3 origin, velocity, tint;
attribute vec2 seed;
uniform float age;
varying vec3 vTint;
varying float vLight;
void main() {
  float t = max(0.0, age - seed.x * .35), drag = 1.0 - exp(-t * 1.7);
  vec3 p = origin + velocity * drag / 1.7;
  p.y -= t * t * .55 + t * 1.1;
  p.x += sin(t * 2.6 + seed.y * 40.0) * .5 * drag;
  p.y = max(.06, p.y);
  float spin = p.y < .08 ? seed.y * 6.0 : t * (4.0 + seed.y * 7.0) + seed.y * 30.0;
  vec3 q = position;
  // One in nine is a long paper streamer that curls as it falls.
  float streamer = step(.89, seed.x);
  q.x *= 1.0 + streamer * 5.2;
  q.y = q.y * (1.0 - streamer * .45) + streamer * sin(position.x * 30.0 + t * 5.0 + seed.y * 9.0) * .17;
  q.z += streamer * cos(position.x * 30.0 + t * 5.0 + seed.y * 9.0) * .2;
  spin *= 1.0 - streamer * .8;
  q.yz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * q.yz;
  q.xz = mat2(cos(spin * .6), -sin(spin * .6), sin(spin * .6), cos(spin * .6)) * q.xz;
  vLight = .7 + .5 * abs(cos(spin));
  vTint = tint;
  float size = smoothstep(0.0, .08, t) * (1.0 - smoothstep(4.6, 5.6, age));
  // Paper drifting past the lens would cover the scorer, so it thins out up close.
  size *= smoothstep(9.0, 15.0, -(modelViewMatrix * vec4(p, 1.0)).z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p + q * size, 1.0);
}`;
const confettiFragment = `
varying vec3 vTint;
varying float vLight;
void main() {
  gl_FragColor = vec4(vTint * vLight, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Paper cannons beside the scored-on goal, in the scorers' colours. */
function GoalConfetti() {
  const pitch = usePitchGeometry();
  const phase = useGameStore(state => state.phase);
  const sides = useTeams(), teams = useRef(sides);
  useEffect(() => { teams.current = sides; }, [sides]);
  const mesh = useRef<THREE.Mesh>(null);
  const started = useRef<number | null>(null);
  const uniforms = useMemo(() => ({ age: { value: 100 } }), []);
  const geometry = useMemo(() => {
    const next = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(.28, .17, 14, 1);
    next.index = plane.index;
    next.setAttribute("position", plane.getAttribute("position"));
    const make = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(CONFETTI * size), size);
    next.setAttribute("origin", make(3)); next.setAttribute("velocity", make(3)); next.setAttribute("tint", make(3)); next.setAttribute("seed", make(2));
    next.instanceCount = CONFETTI;
    return next;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    if ((phase !== 3 || replay.on) && !(phase === 5 && goalStage.final)) { started.current = null; mesh.current.visible = false; return; }
    // The trophy lift outlasts one burst, so the cannons go again.
    if (started.current == null || clock.elapsedTime - started.current > 5.6) {
      started.current = clock.elapsedTime;
      const staged = goalStage.on, { score0, score1 } = useGameStore.getState();
      const side = (sampleEntity("ball")?.x ?? 1) >= 0 ? 1 : -1;
      const kit = teams.current[goalStage.final ? (score0 > score1 ? 0 : 1) : side > 0 ? 0 : 1].kit;
      const colors = [kit.jersey, kit.accent, kit.jersey, ...(getSeason()?.confetti ?? ["#ffffff", "#ffd84a"])].map(color => new THREE.Color(color));
      const sin = Math.sin(goalStage.yaw), cos = Math.cos(goalStage.yaw);
      const origin = geometry.getAttribute("origin"), velocity = geometry.getAttribute("velocity"), tint = geometry.getAttribute("tint"), seed = geometry.getAttribute("seed");
      for (let i = 0; i < CONFETTI; i++) {
        const cannon = i % 4, color = colors[i % colors.length], lift = 9 + Math.random() * 15;
        if (staged && i % 3 !== 0) {
          // Two banks either side of the close-up, just behind the group, firing inwards over their heads.
          const bank = i % 2 ? 1 : -1, across = bank * (8 + Math.random() * 4), back = 3 + Math.random() * 7;
          origin.setXYZ(i, goalStage.x + across * cos - back * sin, .5, goalStage.z - across * sin - back * cos);
          const inwards = -bank * (1 + Math.random() * 17), towards = Math.random() * 9 - 3;
          velocity.setXYZ(i, inwards * cos + towards * sin, lift * .92, -inwards * sin + towards * cos);
        } else {
          const z = (cannon < 2 ? 1 : -1) * (cannon % 2 ? 12 : 19);
          origin.setXYZ(i, side * (pitch.halfX + 1), .8, z);
          velocity.setXYZ(i, -side * (3 + Math.random() * 21), lift, -Math.sign(z) * (Math.random() * 17 - 3));
        }
        tint.setXYZ(i, color.r, color.g, color.b);
        seed.setXY(i, Math.random(), Math.random());
      }
      for (const attribute of [origin, velocity, tint, seed]) attribute.needsUpdate = true;
    }
    const age = clock.elapsedTime - started.current;
    (mesh.current.material as THREE.ShaderMaterial).uniforms.age.value = age;
    mesh.current.visible = age < 5.6;
  });
  return <mesh ref={mesh} geometry={geometry} frustumCulled={false} visible={false}>
    <shaderMaterial uniforms={uniforms} vertexShader={confettiVertex} fragmentShader={confettiFragment} side={THREE.DoubleSide} />
  </mesh>;
}

const ringVertex = `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ringFragment = `
varying vec2 vUv;
uniform float age;
void main() {
  float r = length(vUv), front = mix(.08, .95, 1.0 - pow(max(0.0, 1.0 - age), 3.0));
  // Multiplied out: pow() of a negative number is undefined, and some graphics chips return an invalid colour.
  float outer = (r - front) * 16.0, inner = (r - front * .72) * 22.0;
  float ring = exp(-outer * outer) + exp(-inner * inner) * .5;
  float rays = .75 + .25 * sin(atan(vUv.y, vUv.x) * 14.0);
  gl_FragColor = vec4(1.6, 1.0, .32, ring * rays * (1.0 - age) * step(r, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Shockwave where a super kick connects. */
function KickShockwave() {
  const mesh = useRef<THREE.Mesh>(null);
  const state = useRef({ lastId: 0, startedMs: 0 });
  const uniforms = useMemo(() => ({ age: { value: 1 } }), []);
  useFrame(() => {
    if (!mesh.current) return;
    const events = useGameStore.getState().events;
    let latest = null;
    for (let i = events.length - 1; i >= 0 && !latest; i--) if (events[i].kind === 3) latest = events[i];
    const now = serverNowMs();
    if (latest && latest.id !== state.current.lastId && now - latest.atMs < 1500) {
      state.current = { lastId: latest.id, startedMs: now };
      const ball = sampleEntity("ball");
      if (ball) mesh.current.position.set(ball.x, .14, ball.z);
    }
    const age = (now - state.current.startedMs) / 700;
    mesh.current.visible = age >= 0 && age < 1;
    (mesh.current.material as THREE.ShaderMaterial).uniforms.age.value = age;
  });
  return <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={4}>
    <planeGeometry args={[24, 24]} />
    <shaderMaterial uniforms={uniforms} vertexShader={ringVertex} fragmentShader={ringFragment} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
  </mesh>;
}

function WinnersStep() {
  const teams = useTeams();
  const won = useGameStore(state => state.phase !== 5 || state.score0 === state.score1 ? null : state.score0 > state.score1 ? 0 : 1);
  return won === null ? null : <Podium color={teams[won].kit.jersey} />;
}

export function MatchEffects() {
  return <><GoalConfetti /><KickBurst /><KickShockwave /><WinnersStep /></>;
}
