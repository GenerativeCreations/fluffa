import * as THREE from "three";
import type { PitchGeometry } from "@/state/pitchGeometry";

/** How the ground staff cut the grass: stripes, chequers, diagonals or diamonds. */
export const MOWS = ["stripes", "chequers", "diagonals", "diamonds"] as const;
export interface TurfLook { light: string; dark: string; surround: string; accent: string; mow: typeof MOWS[number] }

const glsl = String.raw;
export const TURF_FUNCTIONS = glsl`
uniform vec2 uHalf;
uniform vec3 uLight, uDark, uSurround, uAccent;
uniform float uStripe, uShade, uMow;
float swath(float along, float ragged) { return smoothstep(.465, .535, abs(fract(along * .5) - .5) * 2.0 + ragged); }
float either(float a, float b) { return a + b - 2.0 * a * b; }
float mown(vec2 p, float ragged) {
  vec2 q = (p + vec2(uHalf.x, 0.0)) / uStripe, d = vec2(p.x + p.y, p.x - p.y) * .7071 / uStripe;
  if (uMow < .5) return swath(q.x, ragged);
  if (uMow < 1.5) return either(swath(q.x, ragged), swath(q.y + .5, ragged));
  if (uMow < 2.5) return swath(d.x, ragged);
  return either(swath(d.x + .5, ragged), swath(d.y + .5, ragged));
}
float tHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1, 0)), f.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), f.x), f.y);
}
float tFbm(vec2 p) { return tNoise(p) * .55 + tNoise(p * 2.13 + 7.1) * .3 + tNoise(p * 4.31 + 3.7) * .15; }
// Coverage of a painted line of half-width w at signed distance d, antialiased by pixel footprint.
float paint(float d, float w, float px) { return clamp((w - abs(d)) / px + .5, 0.0, 1.0) * min(1.0, w * 2.0 / px + .35); }
float boxEdge(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float markings(vec2 p, float px) {
  vec2 q = vec2(uHalf.x - abs(p.x), abs(p.y)); // distance in from the byline, distance from the long axis
  float m = paint(boxEdge(p, uHalf), .13, px);
  float inside = step(max(abs(p.x) - uHalf.x, abs(p.y) - uHalf.y), .13);
  m = max(m, paint(p.x, .13, px) * inside);
  m = max(m, paint(length(p) - 11.0, .13, px));
  m = max(m, clamp((.42 - length(p)) / px + .5, 0.0, 1.0));
  m = max(m, paint(boxEdge(vec2(q.x, q.y), vec2(18.0, 24.0)), .13, px) * inside);
  m = max(m, paint(boxEdge(vec2(q.x, q.y), vec2(7.0, 13.0)), .13, px) * inside);
  vec2 spot = q - vec2(13.0, 0.0);
  m = max(m, clamp((.34 - length(spot)) / px + .5, 0.0, 1.0));
  m = max(m, paint(length(spot) - 8.0, .13, px) * step(18.0, q.x));
  vec2 corner = abs(p) - uHalf;
  m = max(m, paint(length(corner) - 2.2, .12, px) * inside);
  return m;
}
// The near stand and its roof lean a long soft shadow over the closest touchline.
vec3 roofShade(vec2 p) {
  float roof = uHalf.y * .62 + sin(p.x * .05 + 1.0) * 1.2 + smoothstep(.2, 1.0, -p.x / uHalf.x) * -9.0;
  return mix(vec3(1.0), vec3(.66, .74, .82), smoothstep(-1.6, 1.6, p.y - roof) * uShade);
}
`;
const COLOR = glsl`
vec2 tp = vTurf.xz;
float tpx = max(length(fwidth(tp)) * .7, .004);
vec2 tEdge = abs(tp) - uHalf;
float tOut = max(tEdge.x, tEdge.y);
float turfArea = 1.0 - smoothstep(-tpx, tpx, tOut - 5.6);
// Alternating mow direction, softened where the blades actually bend over.
float mow = mown(tp, (tNoise(tp * 1.7) - .5) * .03);
if (tOut > 0.0) mow = .22;
float broad = tFbm(tp * .055 + 11.0), mid = tFbm(tp * .6), fine = tNoise(tp * vec2(5.0, 9.0));
vec3 grass = mix(uDark, uLight, mow);
grass *= .9 + broad * .22;
grass *= .93 + mid * .14;
float close0 = clamp(.035 / tpx - .25, 0.0, 1.0);
float detail = clamp(.12 / tpx, 0.0, 1.0);
grass *= mix(1.0, .76 + fine * .32 + tNoise(tp * vec2(21.0, 13.0)) * .2, detail);
// Chunky tufts give the mown bands a pile that still reads from the main camera.
vec2 tuftAt = tp * vec2(2.9, 1.7) + (tNoise(tp * 1.3) - .5) * 1.6;
float tuft = tNoise(tuftAt) * .62 + tNoise(tuftAt * 2.3 + 9.0) * .38;
float pile = clamp(.30 / tpx, 0.0, 1.0) * (1.0 - close0);
grass *= mix(1.0, .80 + .40 * smoothstep(.28, .74, tuft), pile);
grass = mix(grass, grass * vec3(1.24, 1.22, .86), smoothstep(.66, .84, tuft) * pile * .5);
// Warm light pools in the middle of the pitch and cools towards the stands.
float pool = 1.0 - smoothstep(.25, 1.25, length(tp / (uHalf * vec2(1.0, 1.15))));
grass *= mix(vec3(.80, .89, .95), vec3(1.04, 1.06, .97), pool);
// Up close, short upright blades replace the broad mowing streaks.
float close = close0;
float blades = tNoise(vec2(tp.x * 34.0 + tNoise(tp * 6.0) * 3.0, tp.y * 11.0)) * .6 + tNoise(vec2(tp.x * 71.0, tp.y * 19.0 + 5.0)) * .4;
grass *= mix(1.0, .72 + blades * .56, close);
grass = mix(grass, grass * vec3(1.1, 1.05, .8), smoothstep(.55, .85, broad) * .35);
// Play wears the goalmouths, the centre spot and the keeper's line first.
vec2 mouth = vec2(uHalf.x - abs(tp.x) - 2.2, tp.y);
float wear = exp(-dot(mouth * vec2(.3, .13), mouth * vec2(.3, .13))) + .5 * exp(-dot(tp, tp) * .09);
wear *= smoothstep(.26, .66, tFbm(tp * .9 + 4.0));
grass = mix(grass, vec3(.40, .33, .15), clamp(wear, 0.0, 1.0) * .62);
float line = markings(tp, tpx) * (.86 + .14 * fine);
grass = mix(grass, vec3(.78, .82, .78), line * .92);
vec3 track = uSurround * (.9 + tFbm(tp * .4) * .2);
float stripeOut = paint(tOut - 6.4, .28, tpx);
track = mix(track, uAccent, stripeOut * .85);
diffuseColor.rgb = mix(track, grass, turfArea);
diffuseColor.rgb *= roofShade(tp);
`;
const NORMAL = glsl`
{
  float e = .06;
  vec2 bp = tp * vec2(6.0, 10.0);
  float n0 = tNoise(bp), nx = tNoise(bp + vec2(e * 10.0, 0.0)), nz = tNoise(bp + vec2(0.0, e * 10.0));
  float lean = (mow * 2.0 - 1.0) * .16;
  vec3 bent = normalize(vec3((n0 - nx) * .55 * detail + lean, 1.0, (n0 - nz) * .55 * detail));
  normal = normalize(mix(normal, (viewMatrix * vec4(bent, 0.0)).xyz, turfArea));
}
`;

export function turfUniforms(pitch: PitchGeometry, look: TurfLook, night: boolean) {
  return {
    uHalf: { value: new THREE.Vector2(pitch.halfX, pitch.halfZ) },
    uLight: { value: new THREE.Color(look.light) }, uDark: { value: new THREE.Color(look.dark) },
    uSurround: { value: new THREE.Color(look.surround) }, uAccent: { value: new THREE.Color(look.accent) },
    uStripe: { value: pitch.halfX * 2 / 16 }, uShade: { value: night ? 0 : 1 },
    uMow: { value: MOWS.indexOf(look.mow) },
  };
}

/** Procedural match turf: mow bands, wear, blade grain and antialiased markings in one draw. */
export function createTurfMaterial(pitch: PitchGeometry, look: TurfLook, night = false) {
  const material = new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, envMapIntensity: .35 });
  const uniforms = turfUniforms(pitch, look, night);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTurf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTurf = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vTurf;\n${TURF_FUNCTIONS}`)
      .replace("#include <map_fragment>", COLOR)
      .replace("#include <normal_fragment_maps>", NORMAL);
  };
  material.customProgramCacheKey = () => "fluffa-turf";
  return material;
}
