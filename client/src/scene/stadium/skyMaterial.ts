import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";

/** How much of the sky each kind of weather fills with cloud. */
const COVER: Record<NonNullable<StadiumSpec["weather"]> | "fair", number> = {
  fair: .62, petals: .6, confettiPlus: .55, heatshimmer: .3, aurora: .2, snow: .92, rain: .95,
};
const vertexShader = `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragmentShader = `
#define TURN 6.2831853
varying vec3 vDirection;
uniform vec3 uLow, uMid, uHigh, uSun, uSunDirection, uCloudLit, uCloudShade;
uniform float uTime, uCover, uNight, uSunSize;
float sHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
}
/** One ring of heaped, flat-bottomed clouds. Returns light in x and coverage in y. */
vec2 heap(float turn, float height, float cells, float base, float seed, vec2 toSun) {
  float along = turn * cells, rise = (height - base) * cells / TURN;
  float cell = floor(along), best = -1.0, lit = 0.0, total = .0001;
  vec2 fuzz = vec2(sNoise(vec2(along, rise) * 9.0 + seed), sNoise(vec2(along, rise) * 9.0 + seed + 40.0)) - .5;
  for (int n = -1; n <= 1; n++) {
    float id = mod(cell + float(n), cells);
    if (sHash(vec2(id, seed)) > uCover) continue;
    float wide = .26 + .26 * sHash(vec2(id, seed + 1.0));
    vec2 p = vec2(along - (cell + float(n) + .5 + (sHash(vec2(id, seed + 2.0)) - .5) * .5), rise - (sHash(vec2(id, seed + 3.0)) - .3) * .22) + fuzz * .05;
    if (p.y < -.06 || abs(p.x) > wide * 1.6) continue;
    for (int k = 0; k < 6; k++) {
      float u = (float(k) - 2.5) / 2.5, vary = sHash(vec2(id * 7.0 + float(k), seed + 4.0));
      float radius = wide * (.46 - .26 * u * u) * (.75 + .5 * vary);
      vec2 q = p - vec2(u * wide, radius * (.35 + .75 * vary) * (1.0 - abs(u) * .6));
      float inside = radius - length(q);
      inside = min(inside, p.y + .015);
      // Blend neighbouring puffs so their shading rolls together instead of meeting at a hard line.
      float weight = exp(min(inside, .4) * 26.0);
      total += weight; lit += weight * (dot(q / radius, toSun) * .5 + .5);
      best = max(best, inside);
    }
  }
  return vec2(lit / total, smoothstep(0.0, .035, best));
}
void main() {
  vec3 direction = normalize(vDirection);
  float height = direction.y;
  vec3 color = mix(uLow, uMid, smoothstep(-.02, .2, height));
  color = mix(color, uHigh, smoothstep(.14, .62, height));
  float facing = max(0.0, dot(direction, uSunDirection));
  float disc = acos(min(1.0, facing));
  if (uNight < .5) {
    color += uSun * (pow(facing, 6.0) * .10 + pow(facing, 48.0) * .28 + exp(-disc / uSunSize * .9) * .55);
    color = mix(color, uSun * 2.4, smoothstep(uSunSize, uSunSize * .82, disc));
  } else {
    vec2 grid = vec2(atan(direction.z, direction.x) * 60.0, height * 70.0), cell = floor(grid);
    float star = sHash(cell);
    vec2 spot = fract(grid) - .5 - (vec2(sHash(cell + 3.0), sHash(cell + 9.0)) - .5) * .6;
    float twinkle = .65 + .35 * sin(uTime * (1.0 + star * 3.0) + star * 90.0);
    color += vec3(.85, .92, 1.0) * step(.86, star) * smoothstep(.13 * (star - .8) * 6.0, 0.0, length(spot)) * twinkle * smoothstep(.02, .3, height) * 1.3;
    color += vec3(.5, .62, .95) * (pow(facing, 30.0) * .22 + exp(-disc / uSunSize) * .3);
    float moon = smoothstep(uSunSize * .8, uSunSize * .74, disc);
    float maria = sNoise(direction.xy * 42.0) * .5 + sNoise(direction.zy * 90.0) * .3;
    color = mix(color, vec3(1.0, .97, .86) * (1.25 - maria * .45), moon);
  }
  float turn = atan(direction.z, direction.x) / TURN + .5;
  float sunTurn = atan(uSunDirection.z, uSunDirection.x) / TURN + .5;
  float across = fract(sunTurn - turn + .5) - .5;
  vec2 toSun = normalize(vec2(across * TURN, uSunDirection.y - height + .35));
  if (height > -.02 && height < .85) {
    for (int layer = 0; layer < CLOUD_LAYERS; layer++) {
      float far = 1.0 - float(layer) / float(CLOUD_LAYERS);
      vec2 cloud = heap(turn + uTime * (.0009 - far * .0005), height, 26.0 - float(layer) * 6.0, .05 + float(layer) * .12, 11.0 + float(layer) * 17.0, toSun);
      vec3 body = mix(uCloudShade, uCloudLit, smoothstep(.2, .82, cloud.x));
      body += uSun * pow(facing, 10.0) * .3 * (1.0 - uNight);
      color = mix(color, mix(body, uLow, far * .3), cloud.y * mix(.95, .5, uNight) * smoothstep(-.02, .05, height));
    }
  }
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function vivid(hex: string, saturation: number, lightness: number) {
  const color = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  return color.setHSL(hsl.h, Math.min(1, hsl.s * saturation), Math.min(.92, hsl.l * lightness));
}

/** Painted sky for one stadium: haze, sun or moon, stars and drifting heaped clouds in one draw. */
export function createSkyMaterial(spec: StadiumSpec, cloudLayers = 3) {
  const [low, mid, high] = spec.sky.stops ?? [spec.sky.fog, spec.sky.bg, spec.sky.bg];
  const night = spec.light.night === true, grey = spec.weather === "rain" || spec.weather === "snow";
  const boost = night ? 1.25 : grey ? 1 : 1.35, lift = night ? 1.2 : 1.22;
  const colors = { low: vivid(low, boost, lift), mid: vivid(mid, boost, lift), high: vivid(high, boost, lift) };
  const white = new THREE.Color("#ffffff"), sun = new THREE.Color(spec.sky.sun?.color ?? "#fff3d6");
  const [x, y, z] = spec.sky.sun?.position ?? [-185, 95, -290];
  const direction = new THREE.Vector3(x, Math.max(y, night ? 105 : 62), z).normalize();
  const shade = colors.high.clone().lerp(colors.low, .45);
  return new THREE.ShaderMaterial({
    defines: { CLOUD_LAYERS: cloudLayers },
    uniforms: {
      uLow: { value: colors.low }, uMid: { value: colors.mid }, uHigh: { value: colors.high },
      uSun: { value: sun }, uSunDirection: { value: direction }, uSunSize: { value: night ? .05 : .052 },
      uCloudLit: { value: night ? colors.high.clone().lerp(white, .16) : sun.clone().lerp(white, .7).multiplyScalar(grey ? .86 : 1.06) },
      uCloudShade: { value: night ? colors.high.clone().lerp(white, .05) : shade.lerp(white, grey ? .3 : .42) },
      uTime: { value: 0 }, uCover: { value: COVER[spec.weather ?? "fair"] * (night ? .6 : 1) }, uNight: { value: night ? 1 : 0 },
    },
    vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, fog: false,
  });
}
