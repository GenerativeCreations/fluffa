"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useSeason } from "@/state/season";
import { AmbientFX } from "./AmbientFX";
import { hash } from "./geometry";

const SHELLS = 7, SPARKS = 180;

const vertex = `
attribute vec3 heading, tint;
attribute float shell, spark;
uniform float time;
varying vec3 vTint;
varying float vFade;
float roll(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  // Every shell keeps its own beat and picks a new spot each time it goes up.
  float beat = time / 4.6 + shell * .37, turn = floor(beat), age = fract(beat) * 4.6, key = turn * 7.0 + shell * 13.0;
  float rise = 1.1, burst = max(0.0, age - rise);
  // Most go up behind the far stand, which is where the game mostly looks; the rest go anywhere.
  float side = shell < 5.0 ? -1.5708 + (roll(key + 3.0) - .5) * 1.5 : roll(key + 3.0) * 6.2832;
  vec3 top = vec3(cos(side) * 150.0, 28.0 + roll(key + 1.0) * 20.0, sin(side) * 135.0);
  vec3 p = top + heading * (16.0 + roll(key + 2.0) * 9.0) * (1.0 - exp(-burst * 2.2));
  p.y -= burst * burst * 2.4;
  // On the way up the sparks are one short tail.
  if (age < rise) p = vec3(top.x, mix(14.0, top.y, 1.0 - pow(1.0 - age / rise, 2.0)) - spark * 5.0, top.z);
  vFade = age < rise ? .55 * (1.0 - spark) : 1.0 - smoothstep(1.2, 3.0, burst);
  vTint = tint;
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = clamp(1900.0 / max(40.0, -view.z), 3.0, 14.0) * (.5 + .5 * vFade);
  if (vFade < .02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const fragment = `
varying vec3 vTint;
varying float vFade;
void main() {
  float r = length(gl_PointCoord - .5) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(mix(vTint, vec3(1.0), pow(1.0 - r, 2.0) * .8) * 1.15, vFade * (1.0 - r * r * r));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Shells bursting above the stands: one draw, moved entirely on the graphics card. */
function Fireworks({ colors }: { colors: readonly string[] }) {
  const geometry = useMemo(() => {
    const heading: number[] = [], tint: number[] = [], shells: number[] = [], sparks: number[] = [];
    for (let shell = 0; shell < SHELLS; shell++) for (let i = 0; i < SPARKS; i++) {
      // Spread evenly over a ball, a little ragged.
      const up = 1 - 2 * (i + .5) / SPARKS, around = i * 2.39996, wide = Math.sqrt(1 - up * up), far = .82 + hash(i * 3.1 + shell) * .18;
      heading.push(Math.cos(around) * wide * far, up * far, Math.sin(around) * wide * far);
      const color = new THREE.Color(colors[(shell + (i % 5 ? 0 : 1)) % colors.length]);
      tint.push(color.r, color.g, color.b); shells.push(shell); sparks.push(i / SPARKS);
    }
    const next = new THREE.BufferGeometry();
    next.setAttribute("position", new THREE.Float32BufferAttribute(heading, 3));
    next.setAttribute("heading", new THREE.Float32BufferAttribute(heading, 3));
    next.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
    next.setAttribute("shell", new THREE.Float32BufferAttribute(shells, 1));
    next.setAttribute("spark", new THREE.Float32BufferAttribute(sparks, 1));
    return next;
  }, [colors]);
  const material = useMemo(() => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 } }, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false }), []);
  const points = useRef<THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => { if (points.current) points.current.material.uniforms.time.value = clock.elapsedTime; });
  return <points ref={points} name="fireworks" geometry={geometry} material={material} frustumCulled={false} />;
}

/** Whatever a holiday puts in the air, over every ground alike. Weather from the ground itself stands aside for it. */
export function HolidaySky() {
  const season = useSeason();
  const calm = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  if (!season) return null;
  return <>
    {season.fireworks && !calm && <Fireworks colors={season.fireworks} />}
    {season.falling && <AmbientFX weather="snow" colors={season.falling.colors} />}
  </>;
}
