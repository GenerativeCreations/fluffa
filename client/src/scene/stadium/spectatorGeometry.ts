import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { hash, TAU } from "./geometry";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { regionalSectionColor } from "./regionalCrowdGeometry";
import { ATLAS } from "./spectatorAtlas";

type CrowdSpec = NonNullable<StadiumSpec["crowd"]>;
export interface Spectators { geometry: THREE.InstancedBufferGeometry; count: number }
/** Hard ceiling across every bowl shape and tier count. */
export const MAX_SPECTATORS = 10000;
/** Fewer, larger fans: each one reads as a character instead of speckle. */
const SPACING = 1.9;
/** A banner hung in the stands; nobody sits where they would cover its lettering. */
export interface CrowdBanner { position: readonly [number, number, number]; rotationY: number; width: number; height: number }

export function hidesBanner(banner: CrowdBanner, x: number, y: number, z: number, reach = 2.1, side = .6) {
  const [bx, by, bz] = banner.position, sin = Math.sin(banner.rotationY), cos = Math.cos(banner.rotationY);
  const along = (x - bx) * cos - (z - bz) * sin, front = (x - bx) * sin + (z - bz) * cos;
  return Math.abs(along) < banner.width / 2 + side && front > -.5 && y > by - banner.height / 2 - reach && y < by + banner.height / 2;
}

/** Strong primaries stay on the players: fans sit a step quieter so play reads in front of them. */
function quiet(color: THREE.Color) {
  const luma = color.r * .2126 + color.g * .7152 + color.b * .0722;
  color.lerp(new THREE.Color(luma, luma, luma), .22);
  return luma < .09 ? color.lerp(new THREE.Color("#a5714a"), .34) : color;
}

function perimeter(path: BowlPath, radial: number) {
  let length = 0, previous = path.pointAt(0, radial);
  for (let i = 1; i <= 64; i++) {
    const point = path.pointAt(i / 64, radial);
    length += Math.hypot(point.x - previous.x, point.z - previous.z);
    previous = point;
  }
  return length;
}

/** Fills every row of the shared bowl with two ranks of fans, one billboard each. */
export function buildSpectators(crowd: CrowdSpec, path: BowlPath, layout: BowlLayout, away: string, furs: readonly string[], density = 1, banner?: CrowdBanner): Spectators {
  if (path.isOpening && crowd.ultrasEnd === "far") throw new RangeError("Open stadium paths require crowd.ultrasEnd=near; the far end is the view opening");
  if (!(density > 0 && density <= 1)) throw new RangeError("density must be in (0, 1]");
  const centers: number[] = [], shirts: number[] = [], coats: number[] = [], traits: number[] = [], motion: number[] = [];
  const palette = (furs.length ? furs : ["#8b674b"]).map(color => quiet(new THREE.Color(color)));
  const home = quiet(new THREE.Color(crowd.home)), accent = quiet(new THREE.Color(crowd.accent)), visitors = quiet(new THREE.Color(away));
  const plain = ["#f3efe4", "#26364f", "#c9483b", "#e6b93c", "#4c86c6"].map(color => new THREE.Color(color));
  const strays = ["#efe9dc", "#9aa3ac", "#2f3038", "#e58a34", "#d9b777", "#6f8fb0"].map(color => quiet(new THREE.Color(color)));
  const shade = new THREE.Color(), pale = (color: THREE.Color) => Math.min(color.r, color.g, color.b) > .55;
  // A whole block in white reads as empty seats or paper cups, so most of it wears the nation's other colour.
  const mostly = (color: THREE.Color, other: THREE.Color, pick: number) => pale(color) && !pale(other) && pick > .45 ? other : color;
  for (const tier of layout.tiers) for (const row of tier.rows) for (let rank = 0; rank < 2; rank++) {
    // Steep stands need the second rank higher, or a bare strip of terrace shows above every row.
    const lift = rank * Math.max(.42, tier.rowRise * .45), radial = row.radial + (rank - .5) * 1.45;
    const seats = Math.floor(perimeter(path, radial) / SPACING * density);
    for (let seat = 0; seat < seats && centers.length / 3 < MAX_SPECTATORS; seat++) {
      const id = seat * 7.13 + rank * 91.7 + row.row * 317.1 + tier.index * 1013.9;
      const fraction = (seat + .5 + (hash(id + 1) - .5) * .35) / seats;
      const point = path.pointAt(Math.min(.9999, Math.max(0, fraction)), radial);
      const section = Math.floor(fraction * 16);
      // Friends sit in knots, with stairways and the odd empty seat between them.
      const stairs = Math.abs(fraction * 32 - Math.round(fraction * 32)) < .022, sparse = hash(Math.floor(seat / 5) * 3.7 + row.row * 53.1 + tier.index * 211.7) > .82;
      if (stairs || hash(id) > (sparse ? .72 : .98)) continue;
      const isAway = section === 1 || section === 2;
      if (banner && hidesBanner(banner, point.x, row.y + lift, point.z)) continue;
      const ultras = crowd.ultrasEnd === "far" ? point.z < 0 : point.z > 0;
      const pattern = regionalSectionColor(crowd.tifoPattern, section, tier.index, row.row, ultras);
      const neutral = !isAway && hash(id + 2) > (ultras ? .98 : .9);
      shade.copy(isAway ? visitors : neutral ? plain[Math.floor(hash(id + 3) * plain.length)] : pattern ? mostly(accent, home, hash(id + 13)) : mostly(home, accent, hash(id + 13)));
      shade.multiplyScalar(.9 + hash(id + 4) * .2);
      centers.push(point.x, row.y + lift - .1, point.z);
      shirts.push(shade.r, shade.g, shade.b);
      const pool = hash(id + 12) > .62 ? strays : palette, coat = pool[Math.floor(hash(id + 5) * pool.length)], tone = .92 + hash(id + 6) * .22;
      coats.push(coat.r * tone, coat.g * tone, coat.b * tone);
      const roll = hash(id + 7), knot = hash(Math.floor(seat / 7) * 5.3 + Math.floor(row.row / 2) * 71.7 + tier.index * 131.1);
      // Excitement spreads through knots of friends instead of being sprinkled evenly.
      const lively = (ultras ? .92 : .68) * (knot > .55 ? 1.5 : .45), cheering = roll > lively ? 0 : 1 + Math.floor(roll / lively * 3.999);
      traits.push(Math.floor(hash(id + 8) * ATLAS.columns), cheering, .94 + hash(id + 9) ** 1.6 * .5, hash(id + 10) < .5 ? -1 : 1);
      motion.push(fraction * TAU, hash(id + 11) * TAU, ultras ? crowd.bounce ?? 1 : .25, (tier.index * layout.rowsPerTier + row.row) / (layout.tierCount * layout.rowsPerTier));
    }
  }
  return finish({ centers, shirts, coats, traits, motion });
}

function finish({ centers, shirts, coats, traits, motion }: Record<"centers" | "shirts" | "coats" | "traits" | "motion", number[]>): Spectators {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const instanced = (name: string, values: number[], size: number) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), size));
  instanced("center", centers, 3);
  instanced("shirt", shirts, 3);
  instanced("coat", coats, 3);
  instanced("traits", traits, 4);
  instanced("motion", motion, 4);
  geometry.instanceCount = centers.length / 3;
  return { geometry, count: centers.length / 3 };
}

/** Substitutes, stewards and photographers around the boards, in pitch coordinates. */
export function buildPitchside(halfX: number, halfZ: number, home: string, away: string, furs: readonly string[]): Spectators {
  const list = { centers: [] as number[], shirts: [] as number[], coats: [] as number[], traits: [] as number[], motion: [] as number[] };
  const palette = (furs.length ? furs : ["#8b674b"]).map(color => quiet(new THREE.Color(color)));
  const stand = (x: number, y: number, z: number, shirt: string, size: number, pose = 0) => {
    const id = list.centers.length * 1.37 + 5, cloth = new THREE.Color(shirt), coat = palette[Math.floor(hash(id) * palette.length)];
    list.centers.push(x, y, z);
    list.shirts.push(cloth.r, cloth.g, cloth.b);
    list.coats.push(coat.r, coat.g, coat.b);
    list.traits.push(Math.floor(hash(id + 1) * ATLAS.columns), pose, size, hash(id + 2) < .5 ? -1 : 1);
    list.motion.push(-9, hash(id + 3) * TAU, 0, 0);
  };
  for (const side of [-1, 1]) for (let seat = 0; seat < DUGOUT.seats; seat++)
    stand(side * (DUGOUT.x + (seat - (DUGOUT.seats - 1) / 2) * 2.5), DUGOUT.bench - hash(seat * 3.1 + side) * .25, -(halfZ + DUGOUT.setback) + .2 + hash(seat * 5.7 + side) * .7, side < 0 ? home : away, 1.5 + hash(seat * 7.3 + side) * .5, hash(seat * 9.1 + side) > .75 ? 1 : 0);
  for (let x = -halfX + 10; x <= halfX - 10; x += 8.5) if (Math.abs(Math.abs(x) - DUGOUT.x) > DUGOUT.width / 2 + 2 && Math.abs(x) > 6) stand(x, 0, -(halfZ + 6), "#ffb21f", 1.85);
  for (const side of [-1, 1]) for (let z = 11.5; z < halfZ - 7; z += 3.1) for (const flank of [-1, 1])
    stand(side * (halfX + 7.4), 0, flank * z, hash(z + side) < .5 ? "#3b4a63" : "#8892a3", 1.75);
  return finish(list);
}
/** Team shelters either side of halfway, behind the far boards. */
export const DUGOUT = { x: 17, width: 15, seats: 5, bench: .85, setback: 7.4 } as const;

export const spectatorVertexShader = `
attribute vec3 center, shirt, coat;
attribute vec4 traits, motion;
uniform float time, goalAge, cards, heat, saveAge, saveEnd;
uniform vec3 cardHome, cardAccent;
uniform vec3 cameraRight;
varying vec2 vUv;
varying vec3 vShirt, vCoat;
varying float vHeight, vShade, vStand;
#include <fog_pars_vertex>
void main() {
  float cycle = mod(time, 24.0);
  float wave = pow(max(0.0, cos(motion.x - cycle * 1.0472)), 14.0) * (1.0 - step(6.0, cycle));
  float party = (1.0 - smoothstep(3.0, 5.5, goalAge)) * step(0.0, goalAge);
  // The stands breathe with the match: more and more rise as an attack nears a goal, and a save brings a roar that rolls out from that end.
  float fan = fract(motion.y * 7.3), inStand = step(-1.0, motion.x);
  float roll = saveAge - abs(center.x - saveEnd) * .012 - fan * .12;
  float roar = smoothstep(0.0, .14, roll) * (1.0 - smoothstep(.9, 1.7, roll)) * step(fan, .78) * inStand;
  float risen = max(roar, smoothstep(fan - .12, fan + .02, heat * .62) * step(.001, heat) * inStand);
  float up = step(.5, max(roar, max(min(1.0, traits.y) * step(.2, fract(time * .07 + motion.y)), max(step(.35, wave), step(-1.0, motion.x) * party * step(.12, fract(motion.y * 3.7))))));
  float hop = abs(sin(time * (party > .05 ? 7.0 : 3.1) + motion.y)) * (motion.z * .16 * up + step(-1.0, motion.x) * party * .75) + wave * .5 + risen * .34 + roar * abs(sin(time * 8.0 + motion.y)) * .3;
  float row = up * (traits.y > .5 ? traits.y : 1.0 + 2.0 * step(.6, fract(motion.y * 5.3)));
  // Kick-off: the home stands lift their scarves in a ripple and sway together, visitors and the touchline keep out of it.
  float mosaic = step(motion.x * .08 + fract(motion.y * 3.7) * .3, cards * .85 - .02) * step(-1.0, motion.x) * (1.0 - step(.3927, motion.x) * step(motion.x, 1.178)) * step(.2, fract(motion.y * 6.1));
  row = mix(row, 2.0, mosaic);
  hop *= 1.0 - mosaic * .7;
  float size = 1.78 * mix(traits.z, max(traits.z, 1.12), mosaic);
  vec4 world = modelMatrix * vec4(center, 1.0);
  // Nobody sits bolt upright: a fixed slouch each, and a sway for those on their feet.
  float lean = ((fract(motion.y * 9.7) - .5) * .3 + up * sin(time * 2.3 + motion.y) * .1) * (1.0 - mosaic) + mosaic * sin(time * 1.7 + motion.x * 3.0) * .22;
  world.xyz += cameraRight * (position.x * traits.w * .8 + position.y * lean) * size + vec3(0.0, position.y * size + hop, 0.0);
  vUv = vec2((traits.x + uv.x) / ${ATLAS.columns}.0, 1.0 - (row + 1.0 - uv.y) / ${ATLAS.rows}.0);
  float band = mod(floor(motion.x * 3.6 + motion.w * 3.2), 3.0);
  vShirt = mix(shirt, band < .5 ? cardHome : band < 1.5 ? cardAccent : vec3(.93), mosaic);
  vCoat = coat;
  vHeight = uv.y;
  vStand = step(-1.0, motion.x);
  vShade = 1.0 - motion.w * .5;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
export const spectatorFragmentShader = `
uniform sampler2D atlas;
uniform vec3 light;
varying vec2 vUv;
varying vec3 vShirt, vCoat;
varying float vHeight, vShade, vStand;
#include <fog_pars_fragment>
void main() {
  vec4 mask = texture2D(atlas, vUv);
  if (mask.a < .5) discard;
  vec3 color = vShirt * mask.r + vCoat * mask.g + vec3(mask.b * mask.b) * .85;
  float luma = dot(color, vec3(.2126, .7152, .0722));
  // Each block glows in the colour it wears, so a stand reads as one support and not as speckle.
  vec3 cloth = vShirt / max(.25, max(vShirt.r, max(vShirt.g, vShirt.b)));
  color = mix(color, cloth * (luma * .72 + .1), .36 * vStand);
  // Upper rows sit back in the haze, and seated bodies shade each other.
  color = mix(color, vec3(luma), (1.0 - vShade) * .5);
  color *= light * vShade * mix(.42, 1.1, smoothstep(0.0, .72, vHeight));
  // The floodlit back edge of each head and shoulder lifts one fan off the next.
  float above = texture2D(atlas, vUv + vec2(.0, .012)).a;
  color += light * vShade * vec3(.30, .27, .22) * (1.0 - above) * smoothstep(.45, .7, vHeight);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
