"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { getBuffer } from "@/state/worldBuffer";
import { renderTimeMs, sampleEntity } from "../interpolation";
import { furView } from "../fur";

const BLADES = 240, LIFE = .7;

const vertexShader = `
attribute vec4 origin;
attribute vec4 launch;
uniform float time;
varying float vShade;
void main() {
  float age = time - origin.w, live = step(0.0, age) * step(age, ${LIFE.toFixed(2)});
  vec3 at = origin.xyz + launch.xyz * age - vec3(0.0, 13.0 * age * age, 0.0);
  at.y = max(.05, at.y);
  float spin = launch.w * 40.0 + age * (8.0 + launch.w * 14.0);
  vec2 turned = vec2(position.x * cos(spin) - position.y * sin(spin), position.x * sin(spin) + position.y * cos(spin));
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  view.xy += turned * live * (1.0 - smoothstep(${(LIFE * .6).toFixed(2)}, ${LIFE.toFixed(2)}, age));
  vShade = .75 + .5 * fract(launch.w * 7.3);
  gl_Position = projectionMatrix * view;
}`;
const fragmentShader = `
varying float vShade;
uniform vec3 color;
void main() {
  // Mostly sunlit blades, brighter than the pitch behind them, with a few crumbs of soil.
  vec3 blade = mix(color, vec3(.72, .9, .34), .55) * vShade;
  gl_FragColor = vec4(mix(blade, vec3(.16, .085, .045), step(1.16, vShade)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Clipped grass thrown up by sprinting boots, kicks and slides. One draw, animated on the graphics chip. */
export function TurfSpray({ color }: { color: string }) {
  const mesh = useRef<THREE.Mesh>(null);
  const roster = useGameStore(state => state.roster);
  const uniforms = useMemo(() => ({ time: { value: 0 }, color: { value: new THREE.Color() } }), []);
  const geometry = useMemo(() => {
    const next = new THREE.InstancedBufferGeometry(), blade = new THREE.PlaneGeometry(.13, .4);
    next.index = blade.index;
    next.setAttribute("position", blade.getAttribute("position"));
    next.setAttribute("origin", new THREE.InstancedBufferAttribute(new Float32Array(BLADES * 4).fill(-100), 4).setUsage(THREE.DynamicDrawUsage));
    next.setAttribute("launch", new THREE.InstancedBufferAttribute(new Float32Array(BLADES * 4), 4).setUsage(THREE.DynamicDrawUsage));
    next.instanceCount = BLADES;
    return next;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const cursor = useRef(0);
  const last = useRef(new Map<string, { x: number; z: number; run: number; contact: number }>());
  useFrame(({ clock }, dt) => {
    const now = clock.elapsedTime, shown = renderTimeMs(), step = Math.max(dt, .001);
    if (!mesh.current) return;
    const material = mesh.current.material as THREE.ShaderMaterial;
    material.uniforms.time.value = now;
    (material.uniforms.color.value as THREE.Color).set(color);
    // Loose blades are only worth drawing when they are more than a pixel wide.
    if (furView.distance > 80 || useGameStore.getState().phase !== 2) return;
    const origin = geometry.getAttribute("origin"), launch = geometry.getAttribute("launch");
    let changed = false;
    const burst = (count: number, x: number, z: number, vx: number, vz: number, lift: number) => {
      for (let i = 0; i < count; i++) {
        const slot = cursor.current++ % BLADES;
        origin.setXYZW(slot, x + (Math.random() - .5) * .7, .08, z + (Math.random() - .5) * .7, now);
        launch.setXYZW(slot, vx + (Math.random() - .5) * 4, lift * (.45 + Math.random() * .75), vz + (Math.random() - .5) * 4, Math.random());
      }
      changed = true;
    };
    for (const player of roster) {
      const key = `p:${player.id}`, pose = sampleEntity(key);
      if (!pose) continue;
      const contact = getBuffer(key)?.at(-1)?.actionContactAtMs ?? 0, before = last.current.get(key);
      if (!before) { last.current.set(key, { x: pose.x, z: pose.z, run: 0, contact: contact < shown ? contact : 0 }); continue; }
      const dx = pose.x - before.x, dz = pose.z - before.z, moved = Math.hypot(dx, dz), speed = moved / step;
      before.x = pose.x; before.z = pose.z;
      if (contact > before.contact && contact <= shown) {
        before.contact = contact;
        burst(14, pose.x + Math.cos(pose.facing) * .9, pose.z + Math.sin(pose.facing) * .9, Math.cos(pose.facing) * 5, Math.sin(pose.facing) * 5, 6.5);
      }
      if (moved > 5) continue; // a reposition, not a run
      // A slide ploughs a furrow the whole way.
      const sliding = player.slideUntilMs > shown;
      before.run += speed > 6 ? moved * (sliding ? 3 : 1) : 0;
      if (before.run > 3.1) {
        before.run = 0;
        burst(sliding ? 9 : speed > 14 ? 6 : 3, pose.x, pose.z, dx / step * (sliding ? .3 : -.14), dz / step * (sliding ? .3 : -.14), sliding ? 5.4 : 4.2);
      }
    }
    if (changed) origin.needsUpdate = launch.needsUpdate = true;
  });
  return <mesh ref={mesh} geometry={geometry} frustumCulled={false}>
    <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} side={THREE.DoubleSide} />
  </mesh>;
}
