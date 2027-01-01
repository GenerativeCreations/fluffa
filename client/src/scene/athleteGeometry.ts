import * as THREE from "three";
import type { Torso } from "./physique";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Shared body volumes for every athlete. Each is one closed, smooth surface with soft
 * shading baked into its vertex colours, so creases under the chin, sleeves and hems stay
 * readable at match distance without a costly per-animal shadow pass.
 */
type Ring = { y: number; x: number; z: number; shade?: number; dx?: number };

const signedPower = (value: number, power: number) => Math.sign(value) * Math.abs(value) ** power;

/** Lofts stacked superellipse rings (bottom to top) and closes both ends. */
export function loft(rings: Ring[], exponent = 2, segments = 24): THREE.BufferGeometry {
  if (rings.length < 2 || rings.some(ring => !(ring.x > 0 && ring.z > 0) || !Number.isFinite(ring.y))) {
    throw new RangeError("athlete rings must be finite and positive");
  }
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], power = 2 / exponent, stride = segments;
  for (const ring of rings) for (let i = 0; i < segments; i++) {
    const angle = i / segments * Math.PI * 2, shade = ring.shade ?? 1;
    positions.push((ring.dx ?? 0) + ring.x * signedPower(Math.cos(angle), power), ring.y, ring.z * signedPower(Math.sin(angle), power));
    colors.push(shade, shade, shade);
  }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < segments; i++) {
    const a = r * stride + i, b = r * stride + (i + 1) % segments;
    indices.push(a, a + stride, b, b, a + stride, b + stride);
  }
  for (const [r, up] of [[0, false], [rings.length - 1, true]] as const) {
    const ring = rings[r], shade = ring.shade ?? 1, center = positions.length / 3;
    positions.push(ring.dx ?? 0, ring.y, 0); colors.push(shade, shade, shade);
    for (let i = 0; i < segments; i++) {
      const a = r * stride + i, b = r * stride + (i + 1) % segments;
      if (up) indices.push(center, b, a); else indices.push(center, a, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, build: () => THREE.BufferGeometry) {
  let geometry = cache.get(key);
  if (!geometry) { geometry = build(); cache.set(key, geometry); }
  return geometry;
}
function requireSize(...sizes: number[]) {
  if (!sizes.every(size => Number.isFinite(size) && size > 0)) throw new RangeError("athlete dimensions must be finite and positive");
}

/** Shapes a straight-sided garment to one animal's torso outline. */
const STOPS = [.14, .4, .7, .95];
function fitted(rings: Ring[], torso?: Torso): Ring[] {
  if (!torso) return rings;
  return rings.map(ring => {
    let i = 0;
    while (i < STOPS.length - 2 && ring.y > STOPS[i + 1]) i++;
    const t = THREE.MathUtils.smoothstep(ring.y, STOPS[i], STOPS[i + 1]), at = (axis: number) => THREE.MathUtils.lerp(torso[i][axis], torso[i + 1][axis], t);
    // The collar keeps its size whatever the shoulders do.
    const collar = THREE.MathUtils.smoothstep(ring.y, .95, 1.09);
    return { ...ring, x: ring.x * THREE.MathUtils.lerp(at(0), 1, collar), z: ring.z * THREE.MathUtils.lerp(at(1), 1, collar), dx: (ring.dx ?? 0) + at(2) * (1 - collar) };
  });
}
const torsoKey = (torso?: Torso) => torso ? torso.flat().join() : "";

/** Pear-shaped shirt from hem to collar, in upper-body space (hip at y = 0). */
export function jerseyGeometry(depth: number, width: number, torso?: Torso) {
  requireSize(depth, width);
  return cached(`jersey:${depth}:${width}:${torsoKey(torso)}`, () => {
    const x = depth / 2, z = width / 2;
    return loft(fitted([
      { y: .13, x: x * .90, z: z * .90, shade: .62 },
      { y: .145, x: x * 1.03, z: z * 1.0, shade: .74 },
      { y: .23, x: x * 1.07, z: z * 1.03, shade: .95 },
      { y: .38, x: x * 1.09, z: z * 1.03 },
      { y: .55, x: x * 1.06, z: z * .99 },
      { y: .72, x: x * .98, z: z * .93 },
      { y: .87, x: x * .88, z: z * .84 },
      { y: .98, x: x * .74, z: z * .70, shade: .9 },
      { y: 1.06, x: x * .54, z: z * .50, shade: .66 },
      { y: 1.10, x: x * .36, z: z * .32, shade: .5 },
    ], torso), 2.35, 28);
  });
}

/** Contrast band along the shirt hem. */
export function hemGeometry(depth: number, width: number, torso?: Torso) {
  requireSize(depth, width);
  return cached(`hem:${depth}:${width}:${torsoKey(torso)}`, () => {
    const x = depth / 2, z = width / 2;
    return loft(fitted([
      { y: .135, x: x * 1.02, z: z * .99, shade: .8 }, { y: .15, x: x * 1.055, z: z * 1.022 },
      { y: .195, x: x * 1.075, z: z * 1.037 }, { y: .205, x: x * 1.05, z: z * 1.01, shade: .85 },
    ], torso), 2.35, 28);
  });
}

/** Waist of the match shorts; each leg is its own piece, so it follows the thigh. */
export function shortsGeometry(depth: number, width: number) {
  requireSize(depth, width);
  return cached(`shorts:${depth}:${width}`, () => {
    const x = depth / 2, z = width / 2;
    return loft([
      { y: -.05, x: x * .62, z: z * .62, shade: .6 }, { y: .02, x: x * .98, z: z * .95, shade: .85 },
      { y: .12, x: x * 1.02, z: z * .98 }, { y: .24, x: x * .94, z: z * .9, shade: .7 },
    ], 2.35, 28);
  });
}
/** One flared leg of the shorts, around the hip joint. */
export function shortLegGeometry(depth: number, width: number) {
  requireSize(depth, width);
  return cached(`short-leg:${depth}:${width}`, () => {
    const x = depth / 2, z = width / 2;
    return loft([
      { y: -.21, x: x * .66, z: z * .37, shade: .5 }, { y: -.235, x: x * .82, z: z * .46, shade: .8 },
      { y: -.21, x: x * .85, z: z * .475 }, { y: -.05, x: x * .86, z: z * .47, shade: .97 }, { y: .07, x: x * .72, z: z * .4, shade: .9 }, { y: .13, x: x * .4, z: z * .24, shade: .8 },
    ], 2.3, 20);
  });
}

/** Short sleeve hanging from the shoulder joint at the origin. */
export const SLEEVE = loft([
  { y: -.36, x: .13, z: .125, shade: .5 }, { y: -.375, x: .185, z: .175, shade: .82 }, { y: -.34, x: .195, z: .185 },
  { y: -.2, x: .19, z: .18 }, { y: -.06, x: .18, z: .17 }, { y: .04, x: .145, z: .135 }, { y: .10, x: .07, z: .065, shade: .95 },
], 2, 18);
export const CUFF = loft([
  { y: -.385, x: .165, z: .155, shade: .7 }, { y: -.385, x: .196, z: .186 }, { y: -.325, x: .204, z: .194 }, { y: -.315, x: .18, z: .17 },
], 2, 18);
/** Forearm that swells into a mitten hand, one surface from sleeve to fingertips. */
export const FOREARM = loft([
  { y: -.9, x: .06, z: .05, shade: .9, dx: .02 }, { y: -.84, x: .12, z: .105, dx: .02 }, { y: -.74, x: .112, z: .104, shade: .92, dx: .012 },
  { y: -.66, x: .108, z: .102, shade: .96 }, { y: -.52, x: .136, z: .13 }, { y: -.36, x: .142, z: .136, shade: .6 },
], 2, 18);
/** A palm, three soft fingers and a thumb, so a paw reads as a hand and not as the end of a tube. */
export const pawGeometry = (size: number) => cached(`paw:${size}`, () => {
  const lobe = (x: number, y: number, z: number, rx: number, ry: number, rz: number, tilt: number, shade: number) => {
    const piece = new THREE.SphereGeometry(1, 14, 10).scale(rx, ry, rz).rotateZ(tilt).translate(x, y, z);
    piece.deleteAttribute("uv");
    piece.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(piece.getAttribute("position").count * 3).fill(shade), 3));
    return piece;
  };
  const pieces = [lobe(0, 0, 0, .185, .17, .155, 0, .9), lobe(.17, .035, 0, .078, .115, .078, .75, .97),
    ...[-1, 0, 1].map(i => lobe(.03, -.125 - (i === 0 ? .018 : 0), i * .104, .08, .108, .056, 0, i === 0 ? 1 : .94))];
  const paw = mergeGeometries(pieces, false)!;
  pieces.forEach(piece => piece.dispose());
  paw.scale(size, size, size).translate(.02, -.74 - .09 * size, 0);
  paw.userData.coat = .32;
  paw.computeVertexNormals(); paw.computeBoundingBox(); paw.computeBoundingSphere();
  return paw;
});
export const WING = loft([
  { y: -.99, x: .06, z: .03, shade: .82, dx: .05 }, { y: -.93, x: .14, z: .06, shade: .92, dx: .04 }, { y: -.78, x: .225, z: .095, dx: .02 },
  { y: -.6, x: .235, z: .115 }, { y: -.44, x: .18, z: .125 }, { y: -.34, x: .14, z: .125, shade: .6 },
], 2, 18);

/** Bare upper leg, from inside the shorts to the top of the sock. */
export function thighGeometry(hipHeight: number) {
  requireSize(hipHeight);
  return cached(`thigh:${hipHeight}`, () => loft([
    { y: -hipHeight * .62, x: .06, z: .06, shade: .8 }, { y: -hipHeight * .58, x: .125, z: .125, shade: .86 }, { y: -hipHeight * .46, x: .15, z: .15 }, { y: -hipHeight * .36, x: .152, z: .152, shade: .8 },
    // Slimmer under the shorts, so the coat never works its way through the cloth.
    { y: -hipHeight * .27, x: .118, z: .118, shade: .6 }, { y: -.02, x: .09, z: .09, shade: .5 },
  ], 2, 16));
}
export function sockGeometry(hipHeight: number) {
  requireSize(hipHeight);
  return cached(`sock:${hipHeight}`, () => {
    const top = -hipHeight * .52, bottom = -hipHeight + .10;
    return loft([
      { y: bottom, x: .12, z: .12, shade: .7 }, { y: bottom + .06, x: .132, z: .132, shade: .92 }, { y: (top + bottom) / 2, x: .16, z: .158 },
      { y: top - .035, x: .168, z: .166 }, { y: top, x: .162, z: .16 }, { y: top + .005, x: .12, z: .12, shade: .6 },
    ], 2, 16);
  });
}
export function sockBandGeometry(hipHeight: number) {
  requireSize(hipHeight);
  return cached(`band:${hipHeight}`, () => {
    const top = -hipHeight * .52;
    return loft([{ y: top - .06, x: .165, z: .163 }, { y: top - .055, x: .178, z: .176 }, { y: top - .015, x: .178, z: .176 }, { y: top - .01, x: .165, z: .163 }], 2, 16);
  });
}

/** Chunky boot: rounded toe forward along +X, ankle collar at the back. */
function boot() {
  const geometry = new THREE.SphereGeometry(1, 22, 14);
  const position = geometry.getAttribute("position"), colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const px = signedPower(position.getX(i), .82), py = signedPower(position.getY(i), .8), pz = signedPower(position.getZ(i), .85);
    const toe = (px + 1) / 2, height = py > 0 ? THREE.MathUtils.lerp(.215, .125, THREE.MathUtils.smoothstep(toe, .25, .8)) : .055;
    position.setXYZ(i, .10 + px * .255, .075 + py * height, pz * THREE.MathUtils.lerp(.15, .185, Math.sin(toe * Math.PI * .8)));
    const shade = py < -.1 ? .75 : 1;
    colors.push(shade, shade, shade);
  }
  geometry.deleteAttribute("uv");
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
export const BOOT = boot();
export const BOOT_SOLE = (() => {
  const sole = loft([{ y: .0, x: .235, z: .16, shade: .8 }, { y: .012, x: .262, z: .186 }, { y: .055, x: .268, z: .192 }, { y: .062, x: .24, z: .165 }], 2.5, 22);
  sole.translate(.10, 0, 0);
  return sole;
})();

/** Boot colours cycle by shirt number, like a dressing room full of personal pairs. */
const BOOT_COLORS = ["#ff5a3c", "#20c4f4", "#ffd23c", "#ff5fa8", "#f3f6fa", "#23283a", "#8bea3f", "#9a6bff"];
export const bootColor = (number: number | undefined) => number == null ? "#23262e" : BOOT_COLORS[(number * 5) % BOOT_COLORS.length];

/** Fur column from collar to jaw for long-necked species. */
export function neckGeometry(bottom: number, top: number) {
  requireSize(top - bottom);
  return cached(`neck:${bottom}:${top}`, () => loft([
    { y: bottom, x: .23, z: .22, shade: .6 }, { y: bottom + (top - bottom) * .3, x: .2, z: .19 },
    { y: bottom + (top - bottom) * .7, x: .175, z: .17 }, { y: top, x: .19, z: .19, shade: .82 },
  ], 2, 18));
}

/** Fluffy cheeks and a cowlick that break the head's outline. One spike list, one mesh. */
export const HEAD_TUFTS = (() => {
  const spikes: [at: number[], toward: number[], length: number, radius: number][] = [];
  for (const side of [-1, 1]) {
    spikes.push([[.06, -.15, side * .32], [-.15, -.55, side], .235, .19], [[-.04, -.03, side * .34], [-.5, -.25, side], .20, .17]);
  }
  spikes.push([[.10, .33, 0], [.55, 1, .1], .21, .115], [[.02, .34, .07], [-.05, 1, .35], .17, .105]);
  const pieces = spikes.map(([at, toward, length, radius]) => {
    const cone = new THREE.SphereGeometry(1, 10, 8), position = cone.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i), taper = y > 0 ? (1 - y * y) ** .8 : 1;
      position.setXYZ(i, position.getX(i) * radius * taper, y * length, position.getZ(i) * radius * taper);
    }
    cone.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...toward).normalize()));
    cone.translate(at[0], at[1], at[2]);
    cone.deleteAttribute("uv");
    cone.computeVertexNormals();
    return cone;
  });
  const merged = mergeGeometries(pieces, false)!;
  pieces.forEach(piece => piece.dispose());
  merged.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(merged.getAttribute("position").count * 3).fill(1), 3));
  return merged;
})();

export type KitPattern = "plain" | "stripes" | "hoops" | "yoke" | "column" | "flanks";
const PATTERNS: KitPattern[] = ["stripes", "yoke", "column", "hoops", "flanks", "plain"];
/** Invented shirt designs, chosen from the kit's own colours so a side always matches. */
export function kitPattern(kit: { jersey: string; accent: string; shorts: string }): KitPattern {
  let hash = 7;
  for (const char of kit.jersey + kit.accent + kit.shorts) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619) >>> 0;
  return PATTERNS[(hash >>> 7) % PATTERNS.length];
}

/** Second-colour panels cut from the shirt surface itself, so they hug every body shape. */
export function patternGeometry(depth: number, width: number, pattern: Exclude<KitPattern, "plain">, torso?: Torso) {
  requireSize(depth, width);
  return cached(`pattern:${pattern}:${depth}:${width}:${torsoKey(torso)}`, () => {
    const shirt = jerseyGeometry(depth, width, torso), position = shirt.getAttribute("position"), normal = shirt.getAttribute("normal"), color = shirt.getAttribute("color");
    const segments = 28, rings = 10, columns = segments * 4, rows = 48;
    const sample = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, u: number, y: number) => {
      const i = Math.floor(u), fu = u - i, a = i % segments, b = (i + 1) % segments;
      let r = 0;
      while (r < rings - 2 && position.getY((r + 1) * segments) < y) r++;
      const y0 = position.getY(r * segments), y1 = position.getY((r + 1) * segments), fy = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
      const at = (ring: number, s: number, axis: number) => attribute.getComponent(ring * segments + s, axis);
      return [0, 1, 2].map(axis => (at(r, a, axis) * (1 - fu) + at(r, b, axis) * fu) * (1 - fy) + (at(r + 1, a, axis) * (1 - fu) + at(r + 1, b, axis) * fu) * fy);
    };
    const inside = (angle: number, y: number) => {
      const side = Math.abs(Math.sin(angle)), cell = Math.floor(angle / (Math.PI * 2) * 14 + .5);
      if (pattern === "stripes") return cell % 2 === 0;
      if (pattern === "hoops") return Math.floor((y - .2) / .155) % 2 === 1;
      if (pattern === "yoke") return y > .8;
      if (pattern === "column") return side < .34;
      return side > .9;
    };
    const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [], low = .21, high = 1.04;
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
      const y = low + (high - low) * row / rows, u = column / columns * segments;
      const p = sample(position, u, y), n = new THREE.Vector3(...sample(normal, u, y)).normalize();
      positions.push(p[0] + n.x * .011, p[1] + n.y * .011, p[2] + n.z * .011); normals.push(n.x, n.y, n.z); colors.push(...sample(color, u, y));
    }
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      if (!inside((column + .5) / columns * Math.PI * 2, low + (high - low) * (row + .5) / rows)) continue;
      const a = row * (columns + 1) + column, b = a + 1, c = a + columns + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    return geometry;
  });
}

/** Half-shell eyelid; the rig tilts it for blinks, focus and joy. */
export const EYELID = new THREE.SphereGeometry(.135, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
