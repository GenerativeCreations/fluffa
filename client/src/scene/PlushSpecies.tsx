import { taperedTube } from "./speciesIdentityGeometry";
import { BeakCheer } from "./BeakCheer";
import { memo } from "react";
import * as THREE from "three";
import { useCovering } from "./coat";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { AnimalDef } from "../state/countries";
import type { PlushFeature, PlushProfile } from "./plushProfiles";
import { plushHeadSurfaceX, plushHeadSurfaceY, plushHeadSurfaceZ } from "./plushHeadGeometry";

type V3 = [number, number, number];

// Module-lifetime resources are shared by every procedural player and are safe for
// the batching pass to clone. Nothing in these parts allocates during useFrame.
const SPHERE = new THREE.SphereGeometry(1, 14, 10);
const CONE = new THREE.ConeGeometry(1, 1, 16);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 8);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const SMILE = new THREE.TorusGeometry(1, .17, 6, 14, Math.PI);
const LIP = new THREE.TorusGeometry(1, .24, 6, 14);
const RING = new THREE.TorusGeometry(1, .17, 6, 16);
const CURL = new THREE.TorusGeometry(1, .22, 7, 18, Math.PI * 1.65);
const materials = new Map<string, THREE.MeshStandardMaterial>();
const beakGeometries = new Map<string, THREE.BufferGeometry>();

const FEATURE_LAYER = {
  "anteater-snout": "face", "bill-curved": "face", "bill-hooked": "face", "bill-long": "face",
  "bill-needle": "face", "bill-wide": "face", "broad-croc-snout": "face", "buck-teeth": "face",
  "duck-bill": "face", "echidna-snout": "face", "long-primate-muzzle": "face",
  "pale-muzzle": "face", "tapir-trunk": "face", "turtle-beak": "face", whiskers: "face",
  beard: "head", blowhole: "head", "back-fin": "head", "nose-ring": "head", "scarlet-nose": "head", casque: "head", "crest-fan": "head",
  "dorsal-crest": "head", "dorsal-fin": "head", "ear-flaps": "head", "eye-bulges": "head",
  "eye-stripe": "head", "fleece-cap": "head", forelock: "head", "gecko-eyes": "head",
  "head-casque": "head", "head-tuft": "head", "large-eyes": "head", mane: "head",
  "orca-eye-patches": "head", "peacock-crown": "head", "ridge-mane": "head",
  "rooster-comb": "head", "scale-brows": "head", "short-crest": "head",
  "side-tusks": "head", "swept-crest": "head", "walrus-tusks": "head",
  "warm-throat": "head", "water-deer-tusks": "head", wattles: "head",
} as const satisfies Record<PlushFeature, "face" | "head">;

/** Data/renderer contract used by coverage tests and profile tooling. */
export function plushFeatureLayer(feature: PlushFeature): "face" | "head" {
  return FEATURE_LAYER[feature];
}

const BARE = .86;
function material(color: string, roughness = BARE) {
  const key = `${color}:${roughness}`;
  let cached = materials.get(key);
  if (!cached) {
    cached = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    materials.set(key, cached);
  }
  return cached;
}

function transformedGeometry(source: THREE.BufferGeometry, at: V3, size: V3, rotate: V3 = [0, 0, 0]) {
  const geometry = source.clone();
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotate)),
    new THREE.Vector3(...size),
  ));
  geometry.deleteAttribute("uv");
  return geometry;
}

function mergedGeometry(key: string, build: () => THREE.BufferGeometry[]) {
  const cached = beakGeometries.get(key);
  if (cached) return cached;
  const pieces = build();
  const geometry = mergeGeometries(pieces, false);
  pieces.forEach(piece => piece.dispose());
  if (!geometry) throw new Error("Plush face transition geometry could not be merged");
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  beakGeometries.set(key, geometry);
  return geometry;
}

function Soft({ at = [0, 0, 0], size, color, rotate = [0, 0, 0] }: { at?: V3; size: V3; color: string; rotate?: V3 }) {
  return <mesh position={at} scale={size} rotation={rotate} geometry={SPHERE} material={material(color, useCovering(color, BARE))} dispose={null} castShadow />;
}

function Cone({ at, size, color, rotate = [0, 0, -Math.PI / 2] }: { at: V3; size: V3; color: string; rotate?: V3 }) {
  return <mesh position={at} scale={size} rotation={rotate} geometry={CONE} material={material(color)} dispose={null} castShadow />;
}

/** Open laughing mouth with its own furry lower jaw; the rig grows it from nothing when its athlete celebrates. */
export function CheerMouth({ at, scale = [1, 1, 1], jaw }: { at: V3; scale?: V3; jaw: string }) {
  return <group name="cheer-mouth" position={[at[0] - .035, at[1] + .02, at[2]]} scale={.001}><group scale={scale}>
    <Soft at={[-.055, -.085, 0]} size={[.115, .088, .168]} color={jaw} />
    <Soft at={[-.008, -.045, 0]} size={[.085, .072, .138]} color="#64202c" />
    <Soft at={[.026, -.002, 0]} size={[.05, .02, .098]} color="#fffaf0" />
    <Soft at={[.024, -.078, 0]} size={[.056, .032, .084]} color="#f0717d" />
  </group></group>;
}

function Smile({ at = [.69, -.23, 0], scale = [1, 1, 1], jaw }: { at?: V3; scale?: V3; jaw: string }) {
  return <>
    <mesh position={[at[0] - .025, at[1] + .012, at[2]]} scale={[.1 * scale[0], .05 * scale[1], .08 * scale[2]]} rotation={[0, Math.PI / 2, Math.PI]} geometry={SMILE} material={material("#352820")} dispose={null} />
    <CheerMouth at={at} scale={scale} jaw={jaw} />
  </>;
}

function Whiskers() {
  return <>{[-1, 1].flatMap(side => [-1, 1].map(row =>
    <mesh key={`${side}:${row}`} position={[.60, -.12 + row * .045, side * .30]} rotation={[side * (Math.PI / 2 - row * .16), 0, side * .5]} scale={[.006, .17, .006]} geometry={CYLINDER} material={material("#554b42")} dispose={null} />,
  ))}</>;
}

export interface PlushFaceTransitionLayout {
  kind: "bill-base" | "rostrum-saddle" | "fish-muzzle" | "reptile-jaw";
  at: V3;
  size: V3;
}

export interface PlushReptileNostrilLayout {
  jawAt: V3;
  jawSize: V3;
  at: V3;
  normal: V3;
  size: V3;
}

const HOOKED_BILL_TIP_LAYOUT = Object.freeze({
  at: [.80, -.13, 0] as V3,
  size: [.10, .26, .12] as V3,
  rotate: [0, 0, -2.15] as V3,
});

const FISH_MOUTH_LAYOUT = Object.freeze({
  lipAt: [.515, -.11, 0] as V3,
  lipSize: [.075, .075, .105] as V3,
  cavityAt: [.505, -.11, 0] as V3,
  cavitySize: [.012, .045, .065] as V3,
});

/** Immutable local-axis layout for the parrot tip; +Y becomes forward and down. */
export function plushHookedBillTipLayout() {
  return HOOKED_BILL_TIP_LAYOUT;
}

export function plushFishMouthLayout() {
  return FISH_MOUTH_LAYOUT;
}

export function plushFishHeadFinLayout(profile: PlushProfile) {
  const surface = plushHeadSurfaceY(profile.headShape, -.22, 0);
  const y = Number.isFinite(surface) ? surface : .30;
  return { at: [-.16, y + .05, 0] as V3, size: [.27, .17, .06] as V3, rotate: [0, 0, -.22] as V3 };
}

/** Surface-seated nostrils for the authored upper-jaw ellipsoid. */
export function plushReptileNostrilLayout(def: AnimalDef, profile: PlushProfile): PlushReptileNostrilLayout[] {
  const jaw = plushFaceTransitionLayout(def, profile);
  if (!jaw || jaw.kind !== "reptile-jaw") return [];
  const uX = .74;
  const uZ = .36;
  const uY = Math.sqrt(1 - uX * uX - uZ * uZ);
  const size: V3 = [.038, .027, .043];
  return ([-1, 1] as const).map(side => {
    const nx = uX / jaw.size[0];
    const ny = uY / jaw.size[1];
    const nz = side * uZ / jaw.size[2];
    const inverseLength = 1 / Math.hypot(nx, ny, nz);
    const normal: V3 = [nx * inverseLength, ny * inverseLength, nz * inverseLength];
    const surface: V3 = [
      jaw.at[0] + jaw.size[0] * uX,
      jaw.at[1] + jaw.size[1] * uY,
      jaw.at[2] + jaw.size[2] * side * uZ,
    ];
    const lift = .006;
    return {
      jawAt: jaw.at,
      jawSize: jaw.size,
      at: [surface[0] + normal[0] * lift, surface[1] + normal[1] * lift, surface[2] + normal[2] * lift],
      normal,
      size,
    };
  });
}

/** Shared seam volumes used by rendering and geometry tests. */
export function plushFaceTransitionLayout(def: AnimalDef, profile: PlushProfile): PlushFaceTransitionLayout | undefined {
  const f = new Set(profile.features);
  if (profile.muzzle === "beak") {
    if (f.has("bill-curved") || f.has("bill-wide")) return undefined;
    if (f.has("bill-hooked")) return { kind: "bill-base", at: [.40, -.055, 0], size: [.095, .105, .145] };
    if (f.has("bill-needle")) return { kind: "bill-base", at: [.37, -.08, 0], size: [.10, .085, .11] };
    if (f.has("bill-long")) return { kind: "bill-base", at: [.375, -.07, 0], size: [.105, .11, .14] };
    return { kind: "bill-base", at: [.385, -.05, 0], size: [.10, .13, .16] };
  }
  if (profile.muzzle === "fish") return { kind: "fish-muzzle", at: [.40, -.11, 0], size: [.10, .12, .17] };
  if (profile.muzzle === "reptile" && !f.has("turtle-beak")) {
    const broad = f.has("broad-croc-snout");
    return { kind: "reptile-jaw", at: [broad ? .55 : .53, -.125, 0], size: [broad ? .40 : .33, .14, broad ? .33 : .28] };
  }
  if (profile.headShape === "whale" && (def.name === "Boto" || def.name === "Dolphin")) {
    return { kind: "rostrum-saddle", at: [.38, -.04, 0], size: [.18, .15, .20] };
  }
  return undefined;
}

/** Bill colours that the species' accent would get wrong. */
const BILL: Readonly<Record<string, string>> = {
  Stork: "#e2502c", Crane: "#8d8672", Heron: "#e9ab38", Goose: "#24201f", Loon: "#232830", Magpie: "#211f24", Seagull: "#f2b430", "Arctic Tern": "#d5382c",
  Robin: "#4a4038", Ptarmigan: "#2b2828", Partridge: "#d4492f", Kea: "#4b4642", Cockatoo: "#3b3a40", Emu: "#4d463d", Ostrich: "#dd9a7c", Hornero: "#7a6650", Tunki: "#e9a63a",
};
/** Waders carry it a long way out in front: length and droop of the bill. */
const WADER_BILL: Readonly<Record<string, readonly [length: number, tilt: number]>> = { Stork: [1.0, -.10], Heron: [.86, -.05], Crane: [.62, -.05] };

function Beak({ def, profile }: { def: AnimalDef; profile: PlushProfile }) {
  const f = new Set(profile.features);
  const color = BILL[def.name] ?? def.accent;
  const transition = plushFaceTransitionLayout(def, profile);
  const main = (key: string, at: V3, size: V3, rotate: V3 = [0, 0, -Math.PI / 2]) => mergedGeometry(`bill:${key}`, () => [
    transformedGeometry(SPHERE, transition!.at, transition!.size),
    transformedGeometry(CONE, at, size, rotate),
  ]);
  if (f.has("bill-hooked")) return <>
    <mesh geometry={main("hooked", [.64, -.055, 0], [.16, .35, .18])} material={material(color)} dispose={null} castShadow />
    <mesh geometry={mergedGeometry("bill:hooked-tip-down", () => [
      transformedGeometry(CONE, HOOKED_BILL_TIP_LAYOUT.at, HOOKED_BILL_TIP_LAYOUT.size, HOOKED_BILL_TIP_LAYOUT.rotate),
    ])} material={material("#3b3028")} dispose={null} castShadow />
  </>;
  if (f.has("bill-needle")) return <mesh geometry={main("needle", [.79, -.08, 0], [.075, .74, .075])} material={material("#332a24")} dispose={null} castShadow />;
  if (def.name === "Ibis") return <mesh geometry={mergedGeometry("bill:ibis", () => [
    transformedGeometry(SPHERE, [.37, -.06, 0], [.13, .12, .13]),
    taperedTube([[.36, -.05, 0], [.66, -.06, 0], [.92, -.17, 0], [1.08, -.40, 0]], .095, 18, 12),
  ])} material={material("#2a2628")} dispose={null} castShadow />;
  if (f.has("bill-curved")) return <>
    <Soft at={[.62, -.07, 0]} size={[.31, .08, .105]} color="#d9a49a" rotate={[0, 0, -.08]} />
    <Soft at={[.86, -.16, 0]} size={[.18, .07, .09]} color="#292526" rotate={[0, 0, -.42]} />
  </>;
  const wader = WADER_BILL[def.name];
  if (wader) return <mesh geometry={mergedGeometry(`bill:${def.name}`, () => [
    transformedGeometry(SPHERE, transition!.at, transition!.size),
    transformedGeometry(CONE, [.40 + wader[0] / 2, -.07 + wader[1] * wader[0] / 2, 0], [.105, wader[0], .115], [0, 0, -Math.PI / 2 + wader[1]]),
  ])} material={material(color)} dispose={null} castShadow />;
  if (f.has("bill-long")) return <mesh geometry={main("long", [.75, -.07, 0], [.105, .66, .12])} material={material(color)} dispose={null} castShadow />;
  if (f.has("bill-wide")) return <>
    <Soft at={[.66, -.08, 0]} size={[.38, .14, .21]} color={color} />
    <Soft at={[.91, -.10, 0]} size={[.10, .11, .15]} color="#332c27" />
  </>;
  return <mesh geometry={main("default", [.58, -.07, 0], [.15, .34, .16])} material={material(color)} dispose={null} castShadow />;
}

/** Natural face replacement for every non-specialist plush family. */
export const PlushFace = memo(function PlushFace({ def, profile }: { def: AnimalDef; profile: PlushProfile }) {
  const f = new Set(profile.features);
  const dark = "#282321";
  const transition = plushFaceTransitionLayout(def, profile);
  if (profile.muzzle === "beak") return <>
    <Beak def={def} profile={profile} />
    <BeakCheer color={f.has("bill-needle") ? "#332a24" : def.name === "Ibis" ? "#2a2628" : f.has("bill-curved") ? "#d9a49a" : BILL[def.name] ?? def.accent}
      length={f.has("bill-wide") || f.has("bill-long") || f.has("bill-needle") || f.has("bill-curved") ? .46 : .3} width={f.has("bill-wide") ? .19 : f.has("bill-needle") ? .075 : .125} />
  </>;
  if (f.has("anteater-snout")) return <>
    <Soft at={[.64, -.13, 0]} size={[.44, .14, .15]} color={def.accent} rotate={[0, 0, -.08]} />
    <Soft at={[.99, -.16, 0]} size={[.075, .065, .08]} color={dark} />
    <Smile jaw={def.accent} at={[.76, -.245, 0]} scale={[.7, .65, .8]} />
  </>;
  if (f.has("echidna-snout")) return <>
    <Soft at={[.57, -.13, 0]} size={[.32, .13, .14]} color={def.accent} rotate={[0, 0, -.06]} />
    <Soft at={[.82, -.14, 0]} size={[.065, .055, .07]} color={dark} />
    <Smile jaw={def.accent} at={[.68, -.235, 0]} scale={[.65, .6, .75]} />
  </>;
  if (f.has("turtle-beak")) return <>
    <Cone at={[.57, -.08, 0]} size={[.13, .30, .16]} color={def.accent} />
    <Soft at={[.58, -.17, 0]} size={[.16, .065, .16]} color={def.accent} />
    <Smile jaw={def.accent} at={[.60, -.235, 0]} scale={[.65, .55, .75]} />
  </>;
  if (f.has("duck-bill")) return <>
    {/* Leathery slate bill: broad at the tip, with a soft shield where it meets the face. */}
    <Soft at={[.50, -.09, 0]} size={[.13, .17, .30]} color="#4d4a56" />
    <Soft at={[.68, -.12, 0]} size={[.33, .085, .31]} color="#5b5866" />
    <Soft at={[.84, -.12, 0]} size={[.20, .07, .34]} color="#5b5866" />
    {[-1, 1].map(side => <Soft key={side} at={[.80, -.045, side * .075]} size={[.035, .02, .025]} color="#24222a" />)}
    <BeakCheer flat color="#6b6776" at={[.46, -.15, 0]} length={.42} width={.24} />
  </>;
  switch (profile.muzzle) {
    case "cat": return <>
      {[-1, 1].map(side => <Soft key={side} at={[.53, -.13, side * .115]} size={[.18, .16, .17]} color={def.accent} />)}
      <Soft at={[.69, -.08, 0]} size={[.075, .055, .09]} color={dark} rotate={[Math.PI / 4, 0, 0]} />
      {f.has("whiskers") && <Whiskers />}<Smile jaw={def.accent} />
    </>;
    case "canine": return <>
      <NoseBridge color={def.fur} size={[.27, .15, .15]} />
      <Sleeve color={def.fur} at={[.45, -.115, 0]} size={[.225, .165, .222]} />
      <Soft at={[.57, -.15, 0]} size={[.25, .155, .215]} color={def.accent} />
      <Soft at={[.77, -.09, 0]} size={[.09, .07, .10]} color={dark} />
      {f.has("whiskers") && <Whiskers />}<Smile jaw={def.accent} at={[.72, -.25, 0]} />
    </>;
    case "bear": return <>
      <NoseBridge color={def.fur} size={[.22, .15, .17]} />
      {!f.has("pale-muzzle") && <Sleeve color={def.fur} at={[.40, -.105, 0]} size={[.215, .19, .272]} />}
      <Soft at={[.51, -.14, 0]} size={[.26, .195, .27]} color={f.has("pale-muzzle") ? "#eee9dc" : def.accent} />
      <Soft at={[.72, -.07, 0]} size={[.09, .07, .11]} color={dark} />
      <Smile jaw={f.has("pale-muzzle") ? "#eee9dc" : def.accent} at={[.66, -.27, 0]} scale={[1.15, 1, 1]} />
    </>;
    case "rodent": return <>
      {[-1, 1].map(side => <Soft key={side} at={[.52, -.12, side * .095]} size={[.20, .17, .16]} color={def.accent} />)}
      <Soft at={[.70, -.07, 0]} size={[.07, .06, .08]} color={dark} />
      {f.has("buck-teeth") && <>{[-1, 1].map(side => <mesh key={side} position={[.69, -.23, side * .035]} scale={[.055, .09, .045]} geometry={BOX} material={material("#f8f2dc")} dispose={null} />)}</>}
      {f.has("whiskers") && <Whiskers />}<Smile jaw={def.accent} at={[.66, -.24, 0]} scale={[.8, .8, .8]} />
    </>;
    case "ungulate": return <>
      <NoseBridge color={def.fur} size={[.36, .185, .18]} />
      <Sleeve color={def.fur} at={[.52, -.135, 0]} size={[.235, .185, .25]} />
      <Soft at={[.64, -.17, 0]} size={[.25, .175, .245]} color={def.accent} />
      {[-1, 1].map(side => <Soft key={side} at={[.79, -.10, side * .11]} size={[.045, .035, .055]} color={dark} />)}
      {f.has("tapir-trunk") && <Soft at={[.83, -.20, 0]} size={[.22, .18, .17]} color={def.accent} rotate={[0, 0, -.32]} />}
      <Smile jaw={def.accent} at={[.72, -.31, 0]} scale={[1.2, .75, 1]} />
    </>;
    case "hippo": return <>
      <Soft at={[.53, -.16, 0]} size={[.34, .23, .38]} color={def.accent} />
      {[-1, 1].map(side => <Soft key={side} at={[.78, -.04, side * .17]} size={[.05, .035, .065]} color={dark} />)}
      <Smile jaw={def.accent} at={[.70, -.34, 0]} scale={[1.55, .8, 1]} />
    </>;
    case "primate": return <>
      {/* Bare face lying flush with the fur, so the eyes stand clear in front of it. */}
      {[-1, 1].map(side => <Soft key={`mask:${side}`} at={[.375, .10, side * .155]} size={[.062, .215, .2]} color={def.accent} />)}
      <Soft at={[f.has("long-primate-muzzle") ? .61 : .51, -.17, 0]} size={[f.has("long-primate-muzzle") ? .29 : .20, .145, .225]} color={def.accent} />
      {[-1, 1].map(side => <Soft key={side} at={[f.has("long-primate-muzzle") ? .87 : .685, -.125, side * .055]} size={[.03, .026, .036]} color={dark} />)}
      <Smile jaw={def.accent} at={[.62, -.27, 0]} />
    </>;
    case "reptile": {
      const broad = f.has("broad-croc-snout");
      const nostrils = plushReptileNostrilLayout(def, profile);
      return <>
        <Soft at={transition!.at} size={transition!.size} color={def.fur} />
        <Soft at={[broad ? .62 : .59, -.205, 0]} size={[broad ? .35 : .29, .075, broad ? .30 : .25]} color={def.accent} />
        {nostrils.map((nostril, index) => <Soft key={index} at={nostril.at} size={nostril.size} color={dark} />)}
        <mesh position={[.67, -.205, 0]} scale={[.28, .008, .17]} geometry={BOX} material={material(dark)} dispose={null} />
        <CheerMouth jaw={def.accent} at={[broad ? .90 : .82, -.245, 0]} scale={[1.2, .85, broad ? 1.35 : 1.15]} />
      </>;
    }
    case "frog": return <>
      <Soft at={[.45, -.13, 0]} size={[.10, .18, .34]} color={def.accent} />
      <mesh position={[.51, -.23, 0]} scale={[.18, .012, .25]} geometry={BOX} material={material(dark)} dispose={null} />
      <Smile jaw={def.accent} at={[.55, -.25, 0]} scale={[1.65, .55, 1]} />
    </>;
    case "marine": {
      if (profile.headShape === "whale") {
        if (def.name === "Boto" || def.name === "Dolphin") return <>
          <Soft at={[.30, .10, 0]} size={[.20, .19, .155]} color={def.fur} />
          <Soft at={transition!.at} size={transition!.size} color={def.fur} />
          <Soft at={[.62, -.075, 0]} size={[.34, .10, .13]} color={def.fur} />
          <Soft at={[.63, -.14, 0]} size={[.31, .06, .12]} color={def.accent} />
          <Soft at={[.91, -.085, 0]} size={[.065, .055, .075]} color={def.fur} />
        </>;
        if (def.name === "Orca") return <>
          <Soft at={[.43, -.13, 0]} size={[.19, .13, .25]} color={def.accent} />
          <Smile jaw={def.accent} at={[.56, -.235, 0]} scale={[1.1, .65, 1]} />
        </>;
        return <>
          {[-1, 1].map(side => <Soft key={side} at={[.48, -.14, side * .10]} size={[.22, .17, .17]} color={def.accent} />)}
          {[-1, 1].map(side => <Soft key={`nostril:${side}`} at={[.64, -.075, side * .075]} size={[.035, .025, .035]} color={dark} />)}
          {f.has("whiskers") && <Whiskers />}<Smile jaw={def.accent} at={[.61, -.27, 0]} scale={[1.2, .7, 1]} />
        </>;
      }
      return <>
        {[-1, 1].map(side => <Soft key={side} at={[.48, -.13, side * .095]} size={[.20, .17, .18]} color={def.accent} />)}
        <Soft at={[.65, -.075, 0]} size={[.075, .055, .085]} color={dark} />
        {f.has("whiskers") && <Whiskers />}<Smile jaw={def.accent} at={[.61, -.26, 0]} />
      </>;
    }
    case "fish": return <>
      <Soft at={transition!.at} size={transition!.size} color={def.fur} />
      <mesh position={FISH_MOUTH_LAYOUT.lipAt} rotation={[0, Math.PI / 2, 0]} scale={FISH_MOUTH_LAYOUT.lipSize} geometry={LIP} material={material(def.accent)} dispose={null} castShadow />
      <Soft at={FISH_MOUTH_LAYOUT.cavityAt} size={FISH_MOUTH_LAYOUT.cavitySize} color={dark} />
    </>;
  }
});

/** Fur running down from between the eyes onto the snout, so a muzzle grows out of the skull. */
function NoseBridge({ color, size }: { color: string; size: V3 }) {
  return <Soft at={[.44, -.055, 0]} size={size} color={color} rotate={[0, 0, -.42]} />;
}

/** Coat that grows out over the back of a pale muzzle, so the colour changes along the snout instead of at its root. */
function Sleeve({ color, at, size }: { color: string; at: V3; size: V3 }) {
  return <Soft at={at} size={size} color={color} rotate={[0, 0, -.18]} />;
}

/** A swept-back fin on the crown, like a toy shark's: a flattened horn with a broad root. */
function BackFin({ color }: { color: string }) {
  const geometry = mergedGeometry("back-fin", () => [
    taperedTube([[-.10, .22, 0], [-.17, .38, 0], [-.28, .50, 0], [-.42, .55, 0]], .24, 12, 10).scale(1, 1, .36),
  ]);
  return <mesh geometry={geometry} material={material(color, useCovering(color, BARE))} dispose={null} castShadow />;
}

function Mane({ color }: { color: string }) {
  return <>{Array.from({ length: 10 }, (_, i) => {
    const angle = i / 10 * Math.PI * 2;
    return <Soft key={i} at={[-.10, Math.sin(angle) * .42, Math.cos(angle) * .45]} size={[.18, .22, .22]} color={color} />;
  })}</>;
}

/** Silhouette cues attached to the head group; body details remain in SpeciesDetail. */
export const PlushHeadFeatures = memo(function PlushHeadFeatures({ def, profile }: { def: AnimalDef; profile: PlushProfile }) {
  const f = new Set(profile.features);
  const horn = "#eadfc3";
  const fishFin = f.has("dorsal-fin") ? plushFishHeadFinLayout(profile) : undefined;
  const front = (y: number, z: number, fallback: number) => {
    const value = plushHeadSurfaceX(profile.headShape, y, z);
    return Number.isFinite(value) ? value : fallback;
  };
  const top = (x: number, z: number, fallback: number) => {
    const value = plushHeadSurfaceY(profile.headShape, x, z);
    return Number.isFinite(value) ? value : fallback;
  };
  const sideSurface = (x: number, y: number, fallback: number) => {
    const value = plushHeadSurfaceZ(profile.headShape, x, y);
    return Number.isFinite(value) ? value : fallback;
  };
  return <>
    {f.has("mane") && <Mane color={def.accent} />}
    {f.has("ridge-mane") && <>{[-.30, -.12, .06, .24].map((x, i) => <Cone key={i} at={[x, .43 + i * .018, 0]} size={[.10, .25, .12]} color={def.accent} rotate={[0, 0, -.10]} />)}</>}
    {f.has("fleece-cap") && <>{[
      [-.18, .40, -.21], [-.18, .45, 0], [-.18, .40, .21], [.04, .43, -.12], [.04, .43, .12],
    ].map((at, i) => <Soft key={i} at={at as V3} size={[.18, .14, .17]} color={def.fur} />)}</>}
    {f.has("forelock") && <Soft at={[.16, .39, 0]} size={[.20, .18, .18]} color={def.accent} rotate={[0, 0, -.3]} />}
    {f.has("beard") && <Soft at={[.38, -.39, 0]} size={[.17, .20, .19]} color={def.accent} />}
    {f.has("nose-ring") && <mesh position={[.90, -.24, 0]} rotation={[0, Math.PI / 2, -.25]} scale={[.10, .11, .10]} geometry={RING} material={material("#d9b04a")} dispose={null} castShadow />}
    {f.has("scarlet-nose") && <Soft at={[.64, -.02, 0]} size={[.27, .06, .07]} color={def.patternColor} rotate={[0, 0, -.16]} />}
    {f.has("back-fin") && <BackFin color={def.fur} />}
    {f.has("scale-brows") && <>{[-1, 1].map(side => <Soft key={side} at={[front(.22, side * .22, .28) + .018, .22, side * .22]} size={[.14, .07, .14]} color={def.accent} />)}</>}
    {f.has("eye-bulges") && <>{[-1, 1].map(side => <Soft key={side} at={[.24, .31, side * .24]} size={[.18, .16, .18]} color={def.fur} />)}</>}
    {f.has("gecko-eyes") && <>{[-1, 1].map(side => <Soft key={side} at={[front(.24, side * .23, .25) + .015, .24, side * .23]} size={[.12, .11, .12]} color={def.fur} />)}</>}
    {f.has("ear-flaps") && <>{[-1, 1].map(side => <Soft key={side} at={[-.10, .12, side * (sideSurface(-.10, .12, .38) + .025)]} size={[.08, .12, .075]} color={def.accent} rotate={[side * .25, 0, 0]} />)}</>}
    {f.has("dorsal-crest") && <>{[-.30, -.13, .04, .20].map((x, i) => <Cone key={i} at={[x, top(x, 0, .36) + .04 + (i === 2 ? .025 : 0), 0]} size={[.055, .13, .07]} color={def.accent} rotate={[0, 0, 0]} />)}</>}
    {f.has("orca-eye-patches") && <>{[-1, 1].map(side => <Soft key={side} at={[.15, .10, side * (sideSurface(.15, .10, .39) + .012)]} size={[.22, .09, .035]} color={def.accent} rotate={[side * .05, 0, 0]} />)}</>}
    {f.has("eye-stripe") && <>{[-1, 1].map(side => <Soft key={side} at={[.16, .13, side * (sideSurface(.16, .13, .39) + .010)]} size={[.27, .06, .027]} color="#292526" rotate={[side * .05, 0, 0]} />)}</>}
    {f.has("warm-throat") && <Soft at={[front(-.12, 0, .39) + .012, -.12, 0]} size={[.035, .20, .27]} color={def.accent} />}
    {f.has("short-crest") && <>{[-1, 0, 1].map((side, i) => <Cone key={side} at={[-.12 + i * .045, .45 + (i === 1 ? .025 : 0), side * .075]} size={[.085, .24, .075]} color={def.accent} rotate={[side * .12, 0, -.08]} />)}</>}
    {f.has("side-tusks") && <>{[-1, 1].map(side => <Cone key={side} at={[.67, -.28, side * .18]} size={[.055, .25, .055]} color={horn} rotate={[side * .12, 0, -.35]} />)}</>}
    {f.has("water-deer-tusks") && <>{[-1, 1].map(side => <Cone key={side} at={[.72, -.31, side * .17]} size={[.06, .44, .06]} color={horn} rotate={[side * .10, 0, -Math.PI + .48]} />)}</>}
    {f.has("walrus-tusks") && <>{[-1, 1].map(side => <Cone key={side} at={[.66, -.37, side * .12]} size={[.065, .52, .065]} color={horn} rotate={[0, 0, Math.PI]} />)}</>}
    {f.has("rooster-comb") && <>{[-.16, .02, .19].map((x, i) => <Soft key={i} at={[x, top(x, 0, .42) + .08 + (i === 1 ? .06 : 0), 0]} size={[.13, .20, .11]} color="#d5322f" />)}</>}
    {f.has("wattles") && <Soft at={[.49, -.34, 0]} size={[.11, .16, .13]} color="#d5322f" />}
    {(f.has("casque") || f.has("head-casque")) && <Soft at={[.06, .45, 0]} size={[.27, .22, .18]} color={f.has("head-casque") ? "#b34b37" : def.accent} rotate={[0, 0, -.16]} />}
    {f.has("crest-fan") && <>{[-2, -1, 0, 1, 2].map(i => <Cone key={i} at={[-.10, .50 - Math.abs(i) * .015, i * .085]} size={[.15, .42 - Math.abs(i) * .045, .085]} color={def.accent} rotate={[i * .12, 0, -.15]} />)}</>}
    {f.has("swept-crest") && <>{[0, 1, 2].map(i => <Soft key={i} at={[-.16 - i * .12, .43 + i * .035, 0]} size={[.22, .09, .12]} color={def.accent} rotate={[0, 0, .22]} />)}</>}
    {f.has("head-tuft") && <>{[-1, 1].map(side => <Cone key={side} at={[-.03, .45, side * .08]} size={[.10, .32, .08]} color={def.accent} rotate={[side * .16, 0, -.2]} />)}</>}
    {f.has("peacock-crown") && <>{[-1, 0, 1].map(i => <group key={i}><mesh position={[-.02, .51, i * .10]} scale={[.018, .30, .018]} geometry={CYLINDER} material={material("#267e70")} dispose={null} /><Soft at={[-.02, .67, i * .10]} size={[.055, .055, .055]} color="#2c8f70" /></group>)}</>}
    {fishFin && <Soft at={fishFin.at} size={fishFin.size} color={def.accent} rotate={fishFin.rotate} />}
    {f.has("blowhole") && <Soft at={[f.has("back-fin") ? .12 : .02, top(f.has("back-fin") ? .12 : .02, 0, .35) + .012, 0]} size={[.045, .025, .08]} color="#3a4146" />}
    {f.has("large-eyes") && <>{[-1, 1].map(side => <Soft key={side} at={[.40, .15, side * .205]} size={[.03, .17, .17]} color={def.accent} />)}</>}
  </>;
});

type TailLayoutPart = { kind?: "soft" | "stem"; at: V3; size: V3; rotate?: V3; tone: "fur" | "accent" | "pattern" | "gold" | "blue" };
type FanShape = "peacock-fan" | "fan";
interface FanAttachmentLayout {
  root: V3;
  featherCenters: V3[];
  stems: { from: V3; to: V3; at: V3; size: V3; rotate: V3 }[];
  parts: TailLayoutPart[];
}

const FAN_ROOT: V3 = [-.35, .16, 0];
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function stemLayout(from: V3, to: V3): FanAttachmentLayout["stems"][number] {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const delta = end.clone().sub(start);
  const midpoint = start.clone().add(end).multiplyScalar(.5);
  const rotation = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y_AXIS, delta.clone().normalize()));
  return { from, to, at: midpoint.toArray(), size: [.025, delta.length(), .025], rotate: [rotation.x, rotation.y, rotation.z] };
}

function makeFanLayout(count: number, peacock: boolean): FanAttachmentLayout {
  const feathers: TailLayoutPart[] = [];
  const featherCenters: V3[] = [];
  for (let i = 0; i < count; i++) {
    const centered = i - (count - 1) / 2;
    const spread = centered / Math.max(1, (count - 1) / 2);
    const y = .62 + (1 - Math.abs(spread)) * .28;
    const z = spread * .72;
    const angle = -spread * .54;
    const center: V3 = [-.60, y, z];
    featherCenters.push(center);
    feathers.push({ at: center, size: [.16, .48, .12], rotate: [angle, 0, 0], tone: i % 2 ? "accent" : "fur" });
    if (peacock) {
      feathers.push({ at: [-.75, y + .17, z], size: [.035, .105, .085], rotate: [angle, 0, 0], tone: "gold" });
      feathers.push({ at: [-.79, y + .18, z], size: [.025, .055, .045], rotate: [angle, 0, 0], tone: "blue" });
    }
  }
  const stems = featherCenters.map(to => stemLayout(FAN_ROOT, to));
  return {
    root: FAN_ROOT,
    featherCenters,
    stems,
    parts: [
      { at: FAN_ROOT, size: [.17, .13, .20], tone: "fur" },
      ...stems.map(stem => ({ kind: "stem" as const, at: stem.at, size: stem.size, rotate: stem.rotate, tone: "accent" as const })),
      ...feathers,
    ],
  };
}

const FAN_LAYOUTS: Readonly<Record<FanShape, FanAttachmentLayout>> = {
  "peacock-fan": makeFanLayout(9, true),
  fan: makeFanLayout(7, false),
};

/** Cached attachment centerlines used by the renderer and contact tests. */
export function plushFanAttachmentLayout(shape: FanShape): Pick<FanAttachmentLayout, "root" | "featherCenters" | "stems"> {
  return FAN_LAYOUTS[shape];
}

/** World-free transformed endpoints of the same unit cylinder rendered for a rachis. */
export function plushFanStemEndpoints(stem: FanAttachmentLayout["stems"][number]): [V3, V3] {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...stem.at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...stem.rotate)),
    new THREE.Vector3(...stem.size),
  );
  return [
    new THREE.Vector3(0, -.5, 0).applyMatrix4(matrix).toArray(),
    new THREE.Vector3(0, .5, 0).applyMatrix4(matrix).toArray(),
  ];
}

function featherLayout(count: number): TailLayoutPart[] {
  return Array.from({ length: count }, (_, i) => {
    const centered = i - (count - 1) / 2;
    const spread = centered * .085;
    return { at: [-.61 - Math.abs(centered) * .025, .22, spread], size: [.35, .10, .07], rotate: [spread * .8, 0, -.16], tone: i % 2 ? "accent" : "fur" };
  });
}

type SignatureTailShape = "manatee-paddle" | "orca-fluke" | "paradise-plume";

const SIGNATURE_TAIL_LAYOUTS: Readonly<Record<SignatureTailShape, readonly TailLayoutPart[]>> = {
  "manatee-paddle": [
    { at: [-.57, .13, 0], size: [.39, .085, .10], tone: "fur" },
    { at: [-.89, .13, 0], size: [.34, .09, .40], tone: "fur" },
  ],
  "orca-fluke": [
    { at: [-.62, .13, 0], size: [.42, .085, .10], tone: "fur" },
    { at: [-.99, .15, -.21], size: [.17, .065, .30], rotate: [0, -.5, 0], tone: "fur" },
    { at: [-.99, .15, .21], size: [.17, .065, .30], rotate: [0, .5, 0], tone: "fur" },
    { at: [-.97, .085, 0], size: [.13, .03, .26], tone: "accent" },
  ],
  "paradise-plume": [
    { at: [-.40, .18, 0], size: [.20, .12, .18], tone: "fur" },
    { at: [-.83, .27, -.20], size: [.58, .065, .055], rotate: [-.14, 0, -.14], tone: "accent" },
    { at: [-.89, .23, -.07], size: [.64, .060, .050], rotate: [-.05, 0, -.08], tone: "pattern" },
    { at: [-.89, .23, .07], size: [.64, .060, .050], rotate: [.05, 0, -.08], tone: "pattern" },
    { at: [-.83, .27, .20], size: [.58, .065, .055], rotate: [.14, 0, -.14], tone: "accent" },
  ],
};

/** Actual cached part transforms used for atlas-driven signature tails. */
export function plushSignatureTailLayout(shape: string): readonly TailLayoutPart[] | undefined {
  return SIGNATURE_TAIL_LAYOUTS[shape as SignatureTailShape];
}

function ringedLongLayout(): TailLayoutPart[] {
  return [
    { at: [-.58, .13, 0], size: [.43, .10, .12], rotate: [0, 0, .10], tone: "fur" },
    { at: [-.91, .08, 0], size: [.23, .075, .09], tone: "fur" },
    { at: [-.49, .15, 0], size: [.055, .105, .125], rotate: [0, 0, .10], tone: "pattern" },
    { at: [-.66, .115, 0], size: [.055, .095, .115], rotate: [0, 0, .10], tone: "pattern" },
    { at: [-.84, .085, 0], size: [.045, .080, .10], tone: "pattern" },
  ];
}

export function plushHighTailLayout(shape: string): TailLayoutPart[] | undefined {
  if (shape === "bushy" || shape === "ringed-bushy") {
    const parts: TailLayoutPart[] = [
      { at: [-.55, .24, 0], size: [.46, .25, .27], rotate: [0, 0, -.3], tone: "fur" },
      { at: [-.86, .34, 0], size: [.27, .21, .22], rotate: [0, 0, -.45], tone: "accent" },
    ];
    if (shape === "ringed-bushy") parts.push(
      { at: [-.42, .28, 0], size: [.065, .21, .275], rotate: [0, 0, -.3], tone: "pattern" },
      { at: [-.61, .34, 0], size: [.065, .19, .245], rotate: [0, 0, -.34], tone: "pattern" },
      { at: [-.80, .40, 0], size: [.055, .16, .215], rotate: [0, 0, -.40], tone: "pattern" },
    );
    return parts;
  }
  if (shape === "squirrel-plume") return [
    // It curls up past one hip, so the shirt number stays in view.
    { at: [-.50, .14, -.16], size: [.24, .15, .24], rotate: [0, -.5, -.3], tone: "fur" },
    { at: [-.66, .42, -.47], size: [.25, .36, .22], rotate: [0, 0, .18], tone: "fur" },
    { at: [-.74, .80, -.53], size: [.25, .32, .24], rotate: [0, 0, .05], tone: "fur" },
    { at: [-.91, 1.02, -.53], size: [.23, .18, .20], rotate: [0, 0, .3], tone: "accent" },
  ];
  if (shape === "up") return [
    { at: [-.47, .36, 0], size: [.15, .36, .16], rotate: [0, 0, -.18], tone: "fur" },
    { at: [-.58, .67, 0], size: [.13, .18, .14], tone: "accent" },
  ];
  if (shape === "peacock-fan" || shape === "fan") return FAN_LAYOUTS[shape].parts;
  return undefined;
}

function partColor(def: AnimalDef, tone: TailLayoutPart["tone"]) {
  if (tone === "fur") return def.fur;
  if (tone === "accent") return def.accent;
  if (tone === "pattern") return def.patternColor;
  return tone === "gold" ? "#d3a72c" : "#17658c";
}

function TailLayout({ def, parts }: { def: AnimalDef; parts: readonly TailLayoutPart[] }) {
  return <>{parts.map((part, i) => part.kind === "stem"
    ? <mesh key={i} position={part.at} scale={part.size} rotation={part.rotate} geometry={CYLINDER} material={material(partColor(def, part.tone))} dispose={null} castShadow />
    : <Soft key={i} at={part.at} size={part.size} rotate={part.rotate} color={partColor(def, part.tone)} />)}</>;
}

/** Tail replacement in upper-body local space, attached around x=-.4/y=.15. */
export const PlushTail = memo(function PlushTail({ def, profile }: { def: AnimalDef; profile: PlushProfile }) {
  const shape = profile.tailShape ?? (def.tail === "none" ? "none" : def.tail);
  if (shape === "none") return null;
  if (shape === "stub" || shape === "feather-short") return <Soft at={[-.43, .16, 0]} size={[.24, .16, .18]} color={def.fur} rotate={[0, 0, -.18]} />;
  const signatureParts = plushSignatureTailLayout(shape);
  if (signatureParts) return <TailLayout def={def} parts={signatureParts} />;
  const highParts = plushHighTailLayout(shape);
  if (highParts) return <TailLayout def={def} parts={highParts} />;
  if (shape === "ringed-long") return <TailLayout def={def} parts={ringedLongLayout()} />;
  if (shape === "long") return <><Soft at={[-.58, .13, 0]} size={[.43, .10, .12]} color={def.fur} rotate={[0, 0, .10]} /><Soft at={[-.91, .08, 0]} size={[.23, .075, .09]} color={def.fur} /></>;
  if (shape === "tufted") return <><Soft at={[-.61, .12, 0]} size={[.42, .075, .08]} color={def.fur} rotate={[0, 0, .12]} /><Soft at={[-.93, .08, 0]} size={[.16, .13, .14]} color={def.accent} /></>;
  if (shape === "curled") return <mesh position={[-.48, .24, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[.20, .20, .20]} geometry={CURL} material={material(def.fur)} dispose={null} castShadow />;
  if (shape === "paddle") return <><Soft at={[-.53, .14, 0]} size={[.25, .08, .09]} color={def.fur} /><Soft at={[-.86, .12, 0]} size={[.42, .11, .33]} color="#4a3527" /></>;
  if (shape === "horse") return <><Soft at={[-.54, .16, 0]} size={[.30, .09, .10]} color={def.accent} rotate={[0, 0, .18]} /><Soft at={[-.75, -.02, 0]} size={[.18, .32, .16]} color={def.accent} rotate={[0, 0, .12]} /></>;
  if (shape === "counterbalance" || shape === "reptile" || shape === "tapered") return <>
    <Soft at={[-.58, .12, 0]} size={[.42, shape === "counterbalance" ? .14 : .11, shape === "counterbalance" ? .16 : .12]} color={def.fur} rotate={[0, 0, .12]} />
    <Soft at={[-.94, .05, 0]} size={[.26, .07, .08]} color={def.fur} rotate={[0, 0, .08]} />
  </>;
  if (shape === "fin") return <><Soft at={[-.61, .14, 0]} size={[.43, .09, .10]} color={def.fur} /><Soft at={[-.80, .17, 0]} size={[.36, .18, .045]} color={def.accent} /></>;
  if (shape === "fluke") return <><Soft at={[-.62, .13, 0]} size={[.42, .085, .10]} color={def.fur} />{[-1, 1].map(side => <Soft key={side} at={[-.99, .15, side * .21]} size={[.17, .065, .30]} color={def.fur} rotate={[0, side * .5, 0]} />)}</>;
  if (shape === "fish-fin") return <><Soft at={[-.59, .13, 0]} size={[.38, .075, .09]} color={def.fur} />{[-1, 1].map(side => <Soft key={side} at={[-.99, .13 + side * .17, 0]} size={[.27, .12, .05]} color={def.accent} rotate={[0, 0, side * -.75]} />)}</>;
  if (shape === "hind-flippers") return <>{[-1, 1].map(side => <Soft key={side} at={[-.58, .05, side * .17]} size={[.35, .08, .15]} color={def.fur} rotate={[side * .22, 0, .06]} />)}</>;
  if (shape === "sickle-feathers") return <TailLayout def={def} parts={featherLayout(5)} />;
  if (shape === "feather-long") return <TailLayout def={def} parts={featherLayout(5)} />;
  return <Soft at={[-.58, .13, 0]} size={[.48, .11, .12]} color={def.fur} rotate={[0, 0, .12]} />;
});
