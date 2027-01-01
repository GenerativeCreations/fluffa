"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ANIMALS } from "@/state/countries";
import { refereeKit } from "@/state/matchKits";
import { useTeams } from "../hud/teams";
import { foulChargeFrac } from "@/state/charge";
import { Animal } from "../Animal";
import { sampleEntity } from "../interpolation";

const vertexShader = `varying vec2 vPoint; void main() { vPoint = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Fouls inside the cone get carded, so it appears while a foul is being wound up.
const fragmentShader = `
varying vec2 vPoint;
uniform float alert;
void main() {
  float r = length(vPoint), a = abs(atan(vPoint.y, vPoint.x)), px = fwidth(r);
  float inside = (1.0 - smoothstep(47.0, 48.0, r)) * (1.0 - smoothstep(.93, .95, a));
  float rim = max(1.0 - smoothstep(.12, .12 + px * 1.5, abs(r - 47.6)), 1.0 - smoothstep(.12, .12 + px * 1.5, abs(a - .94) * r)) * step(r, 48.0) * step(a, .96);
  float fade = smoothstep(1.5, 5.0, r);
  float alpha = max(inside * (.05 + .05 * (1.0 - r / 48.0)), rim * .4) * fade * alert;
  if (alpha < .004) discard;
  gl_FragColor = vec4(1.0, .93, .5, alpha);
}`;

/** The zebra in charge, whose cone of sight shows while you charge a foul. */
export function Referee({ hideOverlay }: { hideOverlay: boolean }) {
  const teams = useTeams();
  const kit = useMemo(() => refereeKit([teams[0].kit, teams[1].kit]), [teams]);
  const cone = useRef<THREE.Group>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ alert: { value: 0 } }), []);
  const shape = useMemo(() => [48, 48, -.95, 1.9] as [number, number, number, number], []);
  useFrame((_, dt) => {
    const pose = sampleEntity("ref"), uniform = material.current?.uniforms.alert;
    if (!cone.current || !uniform) return;
    uniform.value = THREE.MathUtils.damp(uniform.value, foulChargeFrac() > 0 ? 1 : 0, 9, dt);
    cone.current.visible = pose != null && !hideOverlay && uniform.value > .01;
    if (!pose) return;
    cone.current.position.set(pose.x, .045, pose.z);
    cone.current.rotation.y = -pose.facing;
  });
  return <>
    <group ref={cone} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <circleGeometry args={shape} />
        <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </mesh>
    </group>
    <Animal id={-1} entity="ref" def={ANIMALS.zebra} kit={kit} hideLabels isMe={false} />
  </>;
}
