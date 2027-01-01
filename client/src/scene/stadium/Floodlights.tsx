"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { GeometryBatch } from "./geometry";

const COLUMNS = 5, ROWS = 3;

/** Four masts standing just outside the bowl, their lamp banks turned to the pitch. */
export function floodlightPlaces(path: BowlPath, layout: BowlLayout) {
  const samples = Array.from({ length: 128 }, (_, i) => path.pointAt(i / 128, layout.outerRadial + 9));
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
    const point = samples.reduce((best, next) => sx * next.x + sz * next.z * 2.6 > sx * best.x + sz * best.z * 2.6 ? next : best);
    return { x: point.x, z: point.z, y: layout.topY + 13, turn: Math.atan2(-point.x, -point.z) };
  });
}

export function buildFloodlights(path: BowlPath, layout: BowlLayout) {
  const frame = new GeometryBatch(), lamps = new GeometryBatch(), centers: number[] = [];
  for (const { x, y, z, turn } of floodlightPlaces(path, layout)) {
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const at = (across: number, up: number, out: number): [number, number, number] => [x + across * cos + out * sin, y + up, z - across * sin + out * cos];
    for (const side of [-1, 1]) frame.box([x + side * 1.1 * cos, y / 2, z - side * 1.1 * sin], [.5, y, .5], "#8d98a8", [0, turn, 0]);
    for (let brace = 0; brace < 7; brace++) frame.box([x, (brace + .5) / 7 * y, z], [2.9, .28, .28], "#75808f", [0, turn, brace % 2 ? .6 : -.6]);
    frame.box(at(0, 2.6, -.35), [12.4, 7.2, .5], "#39434f", [0, turn, 0]);
    for (let i = 0; i < COLUMNS; i++) for (let j = 0; j < ROWS; j++) {
      const place = at((i - (COLUMNS - 1) / 2) * 2.3, .5 + j * 2.15, .12);
      lamps.add(new THREE.CircleGeometry(.92, 10), "#ffffff", place, [1, 1, 1], [0, turn, 0]);
    }
    centers.push(...at(0, 2.6, .8));
  }
  const glow = new THREE.InstancedBufferGeometry();
  glow.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  glow.setIndex([0, 1, 2, 0, 2, 3]);
  glow.setAttribute("center", new THREE.InstancedBufferAttribute(new Float32Array(centers), 3));
  glow.instanceCount = centers.length / 3;
  return { frame: frame.finish(), lamps: lamps.finish(), glow };
}

const glowVertex = `
attribute vec3 center;
uniform float size;
varying vec2 vQ;
void main() {
  vec4 view = modelViewMatrix * vec4(center, 1.0);
  vQ = position.xy;
  view.xy += position.xy * size;
  view.z += 6.0;
  gl_Position = projectionMatrix * view;
}`;
const glowFragment = `
uniform float strength;
varying vec2 vQ;
void main() {
  float d = length(vQ), halo = pow(max(0.0, 1.0 - d), 2.6);
  float streak = pow(max(0.0, 1.0 - abs(vQ.y) * 16.0), 2.0) * pow(max(0.0, 1.0 - abs(vQ.x)), 2.0);
  gl_FragColor = vec4(vec3(.93, .97, 1.0) * (halo * .75 + streak * .5) * strength, 1.0);
}`;

export function Floodlights({ path, layout, night = false }: { path: BowlPath; layout: BowlLayout; night?: boolean }) {
  const geometry = useMemo(() => buildFloodlights(path, layout), [path, layout]);
  const glow = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { size: { value: night ? 30 : 17 }, strength: { value: night ? 1 : .5 } },
    vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [night]);
  useEffect(() => () => { geometry.frame.dispose(); geometry.lamps.dispose(); geometry.glow.dispose(); }, [geometry]);
  useEffect(() => () => glow.dispose(), [glow]);
  return <group name="floodlights">
    <mesh geometry={geometry.frame}><meshStandardMaterial vertexColors roughness={.7} /></mesh>
    <mesh geometry={geometry.lamps}><meshBasicMaterial color={night ? [2.6, 2.7, 2.8] : [1.7, 1.72, 1.7]} side={THREE.DoubleSide} fog={false} /></mesh>
    <mesh geometry={geometry.glow} material={glow} frustumCulled={false} />
  </group>;
}
