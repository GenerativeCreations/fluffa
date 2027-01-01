"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { GeometryBatch, hash, triangleCount } from "./geometry";
import {
  createGoalPulseTracker,
  goalCelebrationOpacity,
  type GoalPulseRef,
} from "./regionalCrowdGeometry";

type Weather = NonNullable<StadiumSpec["weather"]>;
type Primitive = "points" | "lines" | "mesh";

export interface AmbientLayer {
  name: string;
  primitive: Primitive;
  geometry: THREE.BufferGeometry;
  color: string;
  opacity: number;
  size: number;
  speed: number;
  sway: number;
}

export interface AmbientKit {
  layers: AmbientLayer[];
  metrics: { calls: number; vertices: number; triangles: number };
}

const WEATHER: readonly Weather[] = ["petals", "snow", "rain", "heatshimmer", "aurora", "confettiPlus"];

function points(count: number, salt: number, colors: readonly string[]) {
  const positions: number[] = [], seeds: number[] = [], vertexColors: number[] = [];
  for (let index = 0; index < count; index++) {
    const seed = hash(index * 5.17 + salt);
    positions.push(
      (hash(index * 11.3 + salt + 1) - .5) * 330,
      8 + hash(index * 17.9 + salt + 2) * 78,
      (hash(index * 23.1 + salt + 3) - .5) * 270,
    );
    seeds.push(seed);
    const color = new THREE.Color(colors[index % colors.length]);
    vertexColors.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tail", new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3));
  geometry.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(vertexColors, 3));
  return geometry;
}

/** Short streaks. Both ends share one anchor, so a drop starts over in one piece instead of smearing down the picture. */
function rainGeometry(count = 240) {
  const positions: number[] = [], tails: number[] = [], seeds: number[] = [], colors: number[] = [];
  const tint = new THREE.Color("#b8d8ef");
  for (let index = 0; index < count; index++) {
    const seed = hash(index * 7.3 + 41);
    const x = (hash(index * 13.1 + 42) - .5) * 320;
    const y = 12 + hash(index * 19.7 + 43) * 78;
    const z = (hash(index * 29.9 + 44) - .5) * 250;
    positions.push(x, y, z, x, y, z);
    tails.push(0, 0, 0, -.3, -1.7, .15);
    seeds.push(seed, seed);
    colors.push(tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tail", new THREE.Float32BufferAttribute(tails, 3));
  geometry.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function ribbonGeometry(aurora: boolean) {
  const positions: number[] = [], colors: number[] = [];
  const segments = aurora ? 24 : 12;
  const ribbons = aurora ? 3 : 2;
  for (let ribbon = 0; ribbon < ribbons; ribbon++) {
    const color = new THREE.Color(aurora ? ["#69ffd0", "#77a8ff", "#d486ff"][ribbon] : "#ffd6a1");
    for (let segment = 0; segment < segments; segment++) {
      const x0 = -190 + segment / segments * 380;
      const x1 = -190 + (segment + 1) / segments * 380;
      const wave0 = Math.sin(segment * .72 + ribbon * 1.7) * (aurora ? 5 : 1.2);
      const wave1 = Math.sin((segment + 1) * .72 + ribbon * 1.7) * (aurora ? 5 : 1.2);
      const y = aurora ? 60 + ribbon * 13 : 3 + ribbon * 2.5;
      const height = aurora ? 8 : 1.4;
      const z = aurora ? -210 - ribbon * 8 : -105 + ribbon * 210;
      positions.push(
        x0, y + wave0, z, x1, y + wave1, z, x1, y + height + wave1, z,
        x0, y + wave0, z, x1, y + height + wave1, z, x0, y + height + wave0, z,
      );
      for (let vertex = 0; vertex < 6; vertex++) colors.push(color.r, color.g, color.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function mistGeometry() {
  const batch = new GeometryBatch();
  for (let index = 0; index < 4; index++) {
    batch.add(
      new THREE.CircleGeometry(1, 24),
      index % 2 ? "#dfe5d4" : "#eff0df",
      [-105 + index * 70, 6 + index * 1.4, -115 - index * 10],
      [58, 12, 1],
      [0, 0, index % 2 ? .08 : -.06],
    );
  }
  return batch.finish();
}

function layer(name: string, primitive: Primitive, geometry: THREE.BufferGeometry, color: string, opacity: number, size = 3, speed = 0, sway = 0): AmbientLayer {
  return { name, primitive, geometry, color, opacity, size, speed, sway };
}

/** Deterministic, bounded weather kit. Geometry creation is static; animation is uniform-only. */
export function buildAmbientKit(weather?: StadiumSpec["weather"], mist = false, night = false, colors?: readonly string[]): AmbientKit {
  if (weather != null && !WEATHER.includes(weather)) throw new RangeError(`Unknown stadium weather: ${weather}`);
  const layers: AmbientLayer[] = [];
  if (weather === "petals") layers.push(layer("petals", "points", points(96, 101, ["#ffd1df", "#fff0f4"]), "#ffffff", .82, 5, 4.5, 5));
  if (weather === "snow") layers.push(layer("snow", "points", points(480, 202, colors ?? ["#ffffff", "#dcecff"]), "#ffffff", .76, 4, 2.1, 2.2));
  if (weather === "confettiPlus") layers.push(layer("confetti", "points", points(128, 303, ["#f8cf36", "#2ca267", "#5a83d7", "#e65745"]), "#ffffff", .88, 5, 5.5, 6));
  if (weather === "rain") layers.push(layer("rain", "lines", rainGeometry(), "#b8d8ef", .34, 1, 58, 0));
  if (weather === "aurora") layers.push(layer("aurora", "mesh", ribbonGeometry(true), "#ffffff", night ? .34 : .2));
  if (weather === "heatshimmer") layers.push(layer("heat-shimmer", "mesh", ribbonGeometry(false), "#ffffff", .11));
  if (mist) layers.push(layer("mist", "mesh", mistGeometry(), "#ffffff", night ? .1 : .16));
  if (night) layers.push(layer("night-stars", "points", points(72, 707, ["#ffffff", "#dbe8ff"]), "#ffffff", .72, 2.2));
  return {
    layers,
    metrics: {
      calls: layers.length,
      vertices: layers.reduce((sum, item) => sum + item.geometry.getAttribute("position").count, 0),
      triangles: layers.reduce((sum, item) => sum + (item.primitive === "mesh" ? triangleCount(item.geometry) : 0), 0),
    },
  };
}

const animatedVertex = `
attribute float seed;
uniform float time;
uniform float speed;
uniform float sway;
uniform float size;
uniform vec3 box;
attribute vec3 tail;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  if (box.x > 0.0) {
    // Rain and snow fill one block of air that travels with the view, so a few hundred drops are enough.
    vec3 ahead = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
    vec2 middle = cameraPosition.xz + normalize(ahead.xz + vec2(.0001)) * box.z * .55;
    p.x += sin(time * (0.45 + seed * 0.4) + seed * 31.0) * sway;
    p.y = mod(position.y - time * speed * (.85 + seed * .3), box.y);
    p.xz = middle + mod(p.xz - middle, box.xz) - box.xz * .5;
    p += tail;
  } else if (speed > 0.0) {
    p.y = -12.0 + mod(position.y + 24.0 - time * speed + seed * 19.0, 102.0);
    p.x += sin(time * (0.45 + seed * 0.4) + seed * 31.0) * sway;
  }
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // Nothing falls right in front of the lens.
  if (-mvPosition.z < 12.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = size * clamp(180.0 / max(35.0, -mvPosition.z), 0.55, 2.2);
  vColor = color;
  #include <fog_vertex>
}`;

const pointFragment = `
varying vec3 vColor;
uniform float opacity;
#include <fog_pars_fragment>
void main() {
  vec2 q = gl_PointCoord - vec2(.5);
  if (dot(q, q) > .25) discard;
  gl_FragColor = vec4(vColor, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const lineFragment = `
varying vec3 vColor;
uniform float opacity;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vColor, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

function materialFor(item: AmbientLayer) {
  if (item.primitive !== "mesh") {
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { time: { value: 0 }, speed: { value: item.speed }, sway: { value: item.sway }, size: { value: item.size }, box: { value: item.name === "rain" ? new THREE.Vector3(84, 40, 76) : item.name === "snow" ? new THREE.Vector3(96, 40, 84) : new THREE.Vector3() }, opacity: { value: item.name === "confetti" ? 0 : item.opacity } },
      ]),
      vertexShader: animatedVertex,
      fragmentShader: item.primitive === "points" ? pointFragment : lineFragment,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      fog: true,
    });
    if (item.name === "confetti") material.visible = false;
    return material;
  }
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: item.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.forceSinglePass = true;
  return material;
}

export function createAmbientMaterials(layers: readonly AmbientLayer[]) {
  return layers.map(materialFor);
}

/** Mutates only GPU-side uniforms/material visibility; React state never changes per frame. */
export function updateAmbientMaterials(
  materials: readonly (THREE.ShaderMaterial | THREE.MeshBasicMaterial)[],
  layers: readonly AmbientLayer[],
  elapsed: number,
  goalPulse: GoalPulseRef,
) {
  const celebration = goalCelebrationOpacity(goalPulse.current, elapsed);
  for (let index = 0; index < materials.length; index++) {
    const material = materials[index];
    const item = layers[index];
    if (material instanceof THREE.ShaderMaterial) {
      material.uniforms.time.value = elapsed;
      if (item.name === "confetti") {
        material.visible = celebration > 0;
        material.uniforms.opacity.value = item.opacity * celebration;
      }
    } else {
      material.opacity = item.opacity * (.86 + Math.sin(elapsed * .27 + index) * .14);
    }
  }
}

export function AmbientFX({ weather, colors, mist = false, night = false, goalPulse }: {
  weather?: StadiumSpec["weather"];
  colors?: readonly string[];
  mist?: boolean;
  night?: boolean;
  goalPulse?: GoalPulseRef;
}) {
  const kit = useMemo(() => buildAmbientKit(weather, mist, night, colors), [colors, mist, night, weather]);
  const materials = useMemo(() => createAmbientMaterials(kit.layers), [kit]);
  const localTracker = useRef(createGoalPulseTracker());
  const tracker = goalPulse ?? localTracker;
  const live = useRef({ materials, layers: kit.layers });
  useLayoutEffect(() => {
    live.current = { materials, layers: kit.layers };
  }, [kit.layers, materials]);
  useEffect(() => () => {
      for (const item of kit.layers) item.geometry.dispose();
      for (const material of materials) material.dispose();
  }, [kit.layers, materials]);
  useFrame(({ clock }) => {
    const elapsed = clock.elapsedTime;
    const current = live.current;
    updateAmbientMaterials(current.materials, current.layers, elapsed, tracker);
  });
  return <group name="regional-ambient-fx">
    {kit.layers.map((item, index) => item.primitive === "points" ? (
      <points key={item.name} name={item.name} geometry={item.geometry} material={materials[index]} frustumCulled={false} />
    ) : item.primitive === "lines" ? (
      <lineSegments key={item.name} name={item.name} geometry={item.geometry} material={materials[index]} frustumCulled={false} />
    ) : (
      <mesh key={item.name} name={item.name} geometry={item.geometry} material={materials[index]} frustumCulled={false} />
    ))}
  </group>;
}
