"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { chargeFrac } from "@/state/charge";
import { sampleEntity } from "../interpolation";

const vertexShader = `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const fragmentShader = `
varying vec2 vUv;
uniform float charge;
uniform float time;
uniform float veil;
void main() {
  float r = length(vUv), a = atan(vUv.y, vUv.x), px = fwidth(r);
  float ring = 1.0 - smoothstep(.045, .045 + px * 1.5, abs(r - .62));
  // The outer sweep fills with shot power from the facing direction round both sides.
  float sweep = (1.0 - smoothstep(.05, .05 + px * 1.5, abs(r - .8))) * step(abs(a) / 3.14159, charge) * step(.01, charge);
  float glow = (1.0 - smoothstep(0.0, .62, r)) * .16 + exp(-abs(r - .62) * 9.0) * .28;
  // Arrowhead on the ring, pointing the way the player faces (+x).
  vec2 q = vUv - vec2(.78, 0.0);
  float head = step(0.0, .2 - q.x - abs(q.y) * 1.15) * step(-.02, q.x);
  vec3 gold = mix(vec3(1.0, .86, .2), vec3(1.0, .34, .16), smoothstep(.75, .85, charge));
  float alpha = max(max(ring, sweep), max(head, glow * (.85 + .15 * sin(time * 4.0))));
  if (alpha < .01) discard;
  gl_FragColor = vec4(gold * 1.25, alpha * veil);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0], SIZE: [number, number] = [5, 5];

/** Pitch decal under the athlete you control: ring, heading and shot power in one. */
export function PlayerMarker() {
  const group = useRef<THREE.Group>(null);
  const [ring, ghost] = useMemo(() => {
    const charge = { value: 0 }, time = { value: 0 };
    return [{ charge, time, veil: { value: 1 } }, { charge, time, veil: { value: .06 } }];
  }, []);
  const clocks = useRef<THREE.ShaderMaterial>(null);
  useFrame(({ clock }) => {
    if (!group.current || !clocks.current) return;
    const { myPlayerId, phase } = useGameStore.getState();
    const id = phase > 2 ? null : myPlayerId;
    const pose = id == null ? null : sampleEntity(`p:${id}`);
    group.current.visible = pose != null;
    if (!pose) return;
    group.current.position.set(pose.x, .05, pose.z);
    group.current.rotation.y = -pose.facing;
    clocks.current.uniforms.charge.value = chargeFrac();
    clocks.current.uniforms.time.value = clock.elapsedTime;
  });
  return <group ref={group} visible={false}>
    <mesh rotation={FLAT} renderOrder={2}>
      <planeGeometry args={SIZE} />
      <shaderMaterial ref={clocks} uniforms={ring} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
    </mesh>
    {/* The same ring again, fainter, only where somebody stands in front of it. */}
    <mesh rotation={FLAT} renderOrder={20}>
      <planeGeometry args={SIZE} />
      <shaderMaterial uniforms={ghost} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} depthFunc={THREE.GreaterDepth} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
    </mesh>
  </group>;
}
