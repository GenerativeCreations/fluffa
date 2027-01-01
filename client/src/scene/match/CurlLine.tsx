"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { chargeFrac, heldShape } from "@/state/charge";
import { curlPath, liftHeight } from "@/state/curl";
import { useGameStore } from "@/state/gameStore";
import { loadedSpin, shotFrom } from "../curlAim";

const POINTS = 56, HALF_WIDTH = .62;
const vertexShader = `attribute float along; attribute float side; varying float vAlong; varying float vSide;
void main() { vAlong = along; vSide = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const fragmentShader = `
varying float vAlong;
varying float vSide;
uniform float shown;
uniform float power;
uniform float time;
uniform float reach;
void main() {
  // Chevrons running along the bend towards the goal, over a soft continuous line.
  float run = fract(vAlong * .42 - abs(vSide) * -.34 - time * 2.6);
  float chevron = smoothstep(.0, .08, run) * (1.0 - smoothstep(.46, .54, run));
  float edge = 1.0 - smoothstep(.8, 1.0, abs(vSide)), core = 1.0 - smoothstep(.12, .3, abs(vSide));
  float ends = smoothstep(0.0, 2.0, vAlong) * (1.0 - .45 * smoothstep(reach * .4, reach, vAlong));
  vec3 tint = mix(vec3(.72, 1.0, .95), vec3(1.0, .52, .16), smoothstep(.75, .85, power));
  float alpha = max(chevron * edge * .92, core * .5) * ends * shown;
  if (alpha < .01) discard;
  gl_FragColor = vec4(tint * 1.3, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** While a shot with spin or lift on it is held: the path it would take if it were let go now. */
export function CurlLine() {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ shown: { value: 0 }, power: { value: 0 }, time: { value: 0 }, reach: { value: 1 } }), []);
  const path = useRef(new Float32Array(POINTS * 2));
  const geometry = useMemo(() => {
    const next = new THREE.BufferGeometry(), sides: number[] = [], index: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      sides.push(-1, 1);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    next.setAttribute("position", new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    next.setAttribute("along", new THREE.BufferAttribute(new Float32Array(POINTS * 2), 1).setUsage(THREE.DynamicDrawUsage));
    next.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
    next.setIndex(index);
    return next;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ clock }, dt) => {
    if (!mesh.current || !material.current) return;
    const { shown, power, time, reach } = material.current.uniforms;
    const from = useGameStore.getState().phase === 2 && chargeFrac() > 0 ? shotFrom() : null, spin = from?.atFeet ? loadedSpin(from) : 0, lift = !!from?.atFeet && !!heldShape()?.lift, on = !!spin || lift;
    shown.value = THREE.MathUtils.damp(shown.value, on ? 1 : 0, on ? 18 : 10, dt);
    mesh.current.visible = shown.value > .02;
    time.value = clock.elapsedTime;
    if (!from || !on) return;
    power.value = chargeFrac();
    const line = path.current, count = curlPath(from, spin, line), height = lift ? liftHeight(from, spin, chargeFrac()) : null;
    const position = geometry.getAttribute("position") as THREE.BufferAttribute, along = geometry.getAttribute("along") as THREE.BufferAttribute;
    let walked = 0;
    for (let i = 0; i < POINTS; i++) {
      const k = Math.min(i, count - 1), a = Math.max(0, k - 1), b = Math.min(count - 1, k + 1);
      const x = line[k * 2], z = line[k * 2 + 1], dx = line[b * 2] - line[a * 2], dz = line[b * 2 + 1] - line[a * 2 + 1], n = Math.hypot(dx, dz) || 1;
      if (i && i < count) walked += Math.hypot(x - line[k * 2 - 2], z - line[k * 2 - 1]);
      const sx = -dz / n * HALF_WIDTH, sz = dx / n * HALF_WIDTH;
      const y = .06 + (height ? height(walked) : 0);
      position.setXYZ(i * 2, x - sx, y, z - sz); position.setXYZ(i * 2 + 1, x + sx, y, z + sz);
      along.setX(i * 2, walked); along.setX(i * 2 + 1, walked);
    }
    reach.value = Math.max(1, walked);
    position.needsUpdate = true; along.needsUpdate = true;
  });
  return <mesh ref={mesh} geometry={geometry} renderOrder={2} frustumCulled={false} visible={false}>
    <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} transparent depthWrite={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
  </mesh>;
}
