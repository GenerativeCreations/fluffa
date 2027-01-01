"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { showcaseMode } from "../showcase/poses";
import { sampleEntity } from "../interpolation";
import { offstage, stagedAt } from "./cameraFollow";

const MAX = 24; // 22 players, the referee and the ball
const FLOODLIGHTS = [[-.9, -.55], [.9, -.55], [-.75, .8], [.75, .8]] as const;

const vertexShader = `
attribute float strength;
varying vec2 vUv;
varying float vStrength;
void main() {
  vUv = uv * 2.0 - 1.0;
  vStrength = strength;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const fragmentShader = `
varying vec2 vUv;
varying float vStrength;
void main() {
  float d = 1.0 - smoothstep(0.0, 1.0, length(vUv));
  // Tight dark core under the boots inside the wider soft pool.
  float core = 1.0 - smoothstep(.1, .6, length(vUv));
  gl_FragColor = vec4(0.0, .03, .02, min(.9, (d * d + core * .8) * vStrength));
}`;

/** Soft contact shade under every body, plus the four-way floodlight cross at night. */
export function GroundShade({ night }: { night: boolean }) {
  const roster = useGameStore(state => state.roster);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const perBody = night ? 1 + FLOODLIGHTS.length : 1;
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    plane.setAttribute("strength", new THREE.InstancedBufferAttribute(new Float32Array(MAX * 5), 1).setUsage(THREE.DynamicDrawUsage));
    return plane;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), position: new THREE.Vector3(), scale: new THREE.Vector3(), turn: new THREE.Quaternion(), up: new THREE.Vector3(0, 1, 0) }), []);
  const posed = useGameStore(state => showcaseMode(state.selectedMatchId, state.worldStatus, state.phase) !== null);
  const keys = useMemo(() => posed ? [...Array.from({ length: 10 }, (_, i) => `show:${i}`), "ball"] : [...roster.map(player => `p:${player.id}`), "ref", "ball"].slice(0, MAX), [roster, posed]);
  useFrame(() => {
    if (!mesh.current) return;
    const strength = geometry.getAttribute("strength") as THREE.InstancedBufferAttribute;
    let used = 0;
    const put = (x: number, z: number, width: number, depth: number, turn: number, alpha: number) => {
      scratch.position.set(x, .035, z);
      scratch.scale.set(width, 1, depth);
      scratch.turn.setFromAxisAngle(scratch.up, turn);
      mesh.current!.setMatrixAt(used, scratch.matrix.compose(scratch.position, scratch.turn, scratch.scale));
      strength.setX(used++, alpha);
    };
    for (const key of keys) {
      const sampled = sampleEntity(key);
      if (!sampled || offstage.has(key)) continue;
      const pose = stagedAt.has(key) ? { ...sampled, ...stagedAt.get(key) } : sampled;
      const ball = key === "ball", lifted = 1 / (1 + Math.max(0, pose.y) * .5);
      const size = ball ? 1.9 : 3.4;
      put(pose.x, pose.z, size, size, 0, .78 * lifted);
      if (night && !ball) for (const [dx, dz] of FLOODLIGHTS) put(pose.x + dx * 1.5, pose.z + dz * 1.5, 4.4, 1.5, -Math.atan2(dz, dx), .2);
    }
    mesh.current.count = used;
    mesh.current.instanceMatrix.needsUpdate = true;
    strength.needsUpdate = true;
  });
  return <instancedMesh key={perBody} ref={mesh} args={[geometry, undefined, MAX * perBody]} frustumCulled={false} renderOrder={1}>
    <shaderMaterial vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
  </instancedMesh>;
}
