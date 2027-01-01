import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { hash, TAU } from "./geometry";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { hidesBanner, type CrowdBanner } from "./spectatorGeometry";

const FOLDS = 8;
/** Big hand-waved flags in club bands, clustered at the ultras' end; one instanced draw. */
export function buildCrowdFlags(crowd: NonNullable<StadiumSpec["crowd"]>, path: BowlPath, layout: BowlLayout, away: string, banner?: CrowdBanner) {
  const centers: number[] = [], colors: number[] = [], bands: number[] = [], traits: number[] = [];
  const home = new THREE.Color(crowd.home), accent = new THREE.Color(crowd.accent), visitors = new THREE.Color(away), white = new THREE.Color("#f4f1e8");
  for (const tier of layout.tiers) for (const row of tier.rows) for (let slot = 0; slot < 44; slot++) {
    const id = slot * 9.7 + row.row * 131.3 + tier.index * 719.1, fraction = (slot + hash(id) * .9) / 44, section = Math.floor(fraction * 16);
    const point = path.pointAt(Math.min(.9999, fraction), row.radial + .5);
    if (banner && hidesBanner(banner, point.x, row.y, point.z, 7, 5)) continue;
    const ultras = crowd.ultrasEnd === "far" ? point.z < 0 : point.z > 0, guests = section === 1 || section === 2;
    if (hash(id + 1) > (ultras ? .17 : guests ? .14 : .05)) continue;
    const main = guests ? visitors : hash(id + 2) < .5 ? home : accent, band = guests ? white : main === home ? accent : home;
    centers.push(point.x, row.y + .5, point.z);
    colors.push(main.r, main.g, main.b);
    bands.push(band.r, band.g, band.b);
    traits.push(hash(id + 3) * TAU, 1.9 + hash(id + 4) * 1.5, crowd.tifoPattern === "checker" && !guests ? 3 : Math.floor(hash(id + 5) * 3), hash(id + 6) < .5 ? -1 : 1);
  }
  const position: number[] = [], index: number[] = [];
  for (let fold = 0; fold <= FOLDS; fold++) position.push(fold / FOLDS, 0, 0, fold / FOLDS, 1, 0);
  for (let fold = 0; fold < FOLDS; fold++) { const a = fold * 2; index.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  const instanced = (name: string, values: number[], size: number) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), size));
  instanced("center", centers, 3); instanced("cloth", colors, 3); instanced("band", bands, 3); instanced("traits", traits, 4);
  geometry.instanceCount = centers.length / 3;
  return geometry;
}

/** Billboarded cloth: x runs along the flag from its pole, y from grip to top. */
export const crowdFlagVertex = `
attribute vec3 center, cloth, band;
attribute vec4 traits;
uniform float time, goalAge;
uniform vec3 cameraRight;
varying vec2 vUv;
varying vec3 vCloth, vBand;
varying float vFold, vStyle;
#include <fog_pars_vertex>
void main() {
  float party = (1.0 - smoothstep(3.0, 6.0, goalAge)) * step(0.0, goalAge);
  float beat = time * mix(1.6, 4.2, party) + traits.x;
  float swing = sin(beat) * .5, size = traits.y;
  float along = position.x * size * 1.25, up = position.y * size * 1.55;
  float ripple = position.x * 7.0 - time * 7.0 + traits.x;
  up += sin(ripple) * .1 * position.x * size * step(.35, position.y + .36);
  vec2 turned = vec2(along * cos(swing) - up * sin(swing), along * sin(swing) + up * cos(swing));
  vec4 world = modelMatrix * vec4(center, 1.0);
  world.xyz += cameraRight * turned.x * traits.w + vec3(0.0, turned.y, 0.0);
  vUv = position.xy;
  vCloth = cloth; vBand = band; vStyle = traits.z;
  vFold = cos(ripple) * position.x;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
export const crowdFlagFragment = `
uniform vec3 light;
varying vec2 vUv;
varying vec3 vCloth, vBand;
varying float vFold, vStyle;
#include <fog_pars_fragment>
void main() {
  vec3 color = vec3(.82);
  if (vUv.x > .035) {
    float y = (vUv.y - .42) / .58;
    if (y < 0.0) discard;
    float marked = vStyle < .5 ? step(abs(y - .5), .17) : vStyle < 1.5 ? step(y, .5) : vStyle < 2.5 ? step(abs(vUv.x - .5), .15)
      : mod(floor(vUv.x * 4.99) + floor(y * 2.99), 2.0);
    color = mix(vCloth, vBand, marked) * (.74 + .2 * vFold);
  }
  gl_FragColor = vec4(color * light, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Phone and camera flashes scattered through the seats, thickest after a goal. */
export function buildCrowdFlashes(path: BowlPath, layout: BowlLayout, count = 220) {
  const positions: number[] = [], seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const tier = layout.tiers[Math.floor(hash(i * 3.1) * layout.tierCount)], row = tier.rows[Math.floor(hash(i * 5.3 + 2) * tier.rows.length)];
    const point = path.pointAt(hash(i * 7.9 + 4) * .999, row.radial + .9);
    positions.push(point.x, row.y + 1.5 + hash(i * 2.7) * .5, point.z);
    seeds.push(hash(i * 11.7 + 6));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 1));
  return geometry;
}
export const flashVertex = `
attribute float seed;
uniform float time, goalAge, scale;
varying float vPower;
void main() {
  float party = (1.0 - smoothstep(4.0, 7.0, goalAge)) * step(0.0, goalAge);
  float rate = mix(.13, .9, party), beat = time * rate + seed * 17.0;
  float fire = step(fract(sin(floor(beat) * 91.7 + seed * 437.0) * 43758.5), mix(.35, .75, party));
  vPower = fire * exp(-fract(beat) / rate * 7.0);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = vPower > .02 ? clamp(scale * 2.6 / -view.z, 3.0, 46.0) : 0.0;
}`;
export const flashFragment = `
varying float vPower;
void main() {
  vec2 q = abs(gl_PointCoord - .5) * 2.0;
  float glow = max(0.0, 1.0 - length(q)), star = max(0.0, 1.0 - q.x * 14.0) * (1.0 - q.y) + max(0.0, 1.0 - q.y * 14.0) * (1.0 - q.x);
  gl_FragColor = vec4(vec3(1.0, .98, .92) * (glow * glow * 1.4 + star * .8) * vPower * 1.5, 1.0);
}`;
