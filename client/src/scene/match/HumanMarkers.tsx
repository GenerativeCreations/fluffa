"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { useTeams } from "../hud/teams";
import { sampleEntity } from "../interpolation";

const vertexShader = `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const fragmentShader = `
varying vec2 vUv;
uniform vec3 team;
uniform float veil;
void main() {
  float r = length(vUv), px = max(fwidth(r), 1e-4);
  // A band in the shirt colour between two white lines, so it reads on grass whatever the kit.
  float band = 1.0 - smoothstep(.2, .2 + px * 1.5, abs(r - .76));
  float shirt = 1.0 - smoothstep(.12, .12 + px * 1.5, abs(r - .76));
  float alpha = max(band, (1.0 - smoothstep(.5, .6, r)) * .2);
  if (alpha < .01) discard;
  gl_FragColor = vec4(mix(vec3(1.0), team, shirt), alpha * veil);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0], SIZE: [number, number] = [3.9, 3.9];

function HumanMarker({ id, color }: { id: number; color: string }) {
  const group = useRef<THREE.Group>(null);
  const [ring, ghost] = useMemo(() => {
    const team = { value: new THREE.Color(color) };
    return [{ team, veil: { value: .95 } }, { team, veil: { value: .12 } }];
  }, [color]);
  useFrame(() => {
    if (!group.current) return;
    const pose = useGameStore.getState().phase > 2 ? null : sampleEntity(`p:${id}`);
    group.current.visible = pose != null;
    if (pose) group.current.position.set(pose.x, .045, pose.z);
  });
  return <group ref={group} visible={false}>
    <mesh rotation={FLAT} renderOrder={1}>
      <planeGeometry args={SIZE} />
      <shaderMaterial key={color} uniforms={ring} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
    </mesh>
    {/* Fainter where somebody stands in front of it, like the ring under your own athlete. */}
    <mesh rotation={FLAT} renderOrder={19}>
      <planeGeometry args={SIZE} />
      <shaderMaterial key={color} uniforms={ghost} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} depthFunc={THREE.GreaterDepth} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
    </mesh>
  </group>;
}

/** A ring in the shirt colour under every athlete another person controls. Yours has its own gold one, computers have none. */
export function HumanMarkers() {
  const roster = useGameStore(s => s.roster), teams = useTeams();
  return roster.filter(p => !p.isBot && !p.isMe).map(p => <HumanMarker key={p.id} id={p.id} color={teams[p.team === 1 ? 1 : 0].kit.jersey} />);
}
