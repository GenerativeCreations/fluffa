import { useContext } from "react";
import * as THREE from "three";
import { Coat } from "./coat";
import { PELT, PELT_MARKING } from "./toyShading";
import type {} from "@react-three/fiber";
import type { AnimalDef } from "../state/countries";
import type { PlushHeadShape } from "./plushHeadGeometry";
import {
  buildCoatForearmGeometry,
  buildCoatHeadGeometry,
  type CoatForearmStyle,
  type CoatHeadStyle,
} from "./coatMarkingsGeometry";

export interface CoatMarkingProfile {
  head?: CoatHeadStyle;
  forearm?: CoatForearmStyle;
  color: string;
  /** Solid natural regions that would otherwise inherit the pale base fur. */
  browColor?: string;
  forearmColor?: string;
}

const NO_MARKINGS: CoatMarkingProfile = { color: "#ffffff" };

/** Resolve from stable animal identity; country, kit, slot and player id never affect natural markings. */
export function resolveCoatMarkings(def: AnimalDef): CoatMarkingProfile {
  if (def.name === "Panda") return { head: "panda-mask", forearm: "patch", color: def.patternColor };
  if (def.name === "Spectacled Bear") return { head: "spectacles", color: def.accent };
  if (def.name === "Tanuki" || def.name === "Raccoon") return { head: "tanuki-mask", forearm: "patch", color: def.patternColor };
  if (def.name === "Badger") return { head: "badger-mask", color: def.patternColor, browColor: def.patternColor, forearmColor: def.patternColor };
  if (def.name === "Honey Badger") return { head: "honey-badger-mantle", color: def.patternColor };
  // Under a coat of quills the face is one pale mask; bands there read as a wasp.
  if (def.name === "Hedgehog") return { head: "patch", color: def.accent };
  if (def.name === "Porcupine" || def.name === "Echidna") return NO_MARKINGS;
  if (def.name === "Cow") return { head: "cow-patches", forearm: "patch", color: def.patternColor };
  if (def.name === "Koi") return { head: "koi-patches", forearm: "patch", color: def.patternColor };
  if (def.name === "Red Panda") return { head: "red-panda-mask", color: def.patternColor, forearmColor: "#3a211a" };
  if (def.name === "Mandrill") return NO_MARKINGS;
  if (def.pattern === "spots") return { head: "spots", forearm: "spots", color: def.patternColor };
  if (def.pattern === "stripes") return { head: "stripes", forearm: "stripes", color: def.patternColor };
  if (def.pattern === "patch") return { head: "patch", forearm: "patch", color: def.patternColor };
  return NO_MARKINGS;
}

/** Root includes this in the procedural batch contract; colors remain per-instance appearance. */
export function coatMarkingTopology(def: AnimalDef): string {
  const profile = resolveCoatMarkings(def);
  return `${profile.head ?? "none"}:${profile.forearm ?? "none"}`;
}

const headGeometry = new Map<string, THREE.BufferGeometry>();
const forearmGeometry = new Map<CoatForearmStyle, THREE.BufferGeometry>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

function material(color: string, surface: number) {
  const key = `${color}:${surface}`;
  let value = materials.get(key);
  if (!value) {
    // Markings on a furry animal grow the same fur, or the coat beneath would bury them.
    value = new THREE.MeshStandardMaterial({ color, roughness: surface === PELT ? PELT_MARKING : .86, metalness: 0 });
    materials.set(key, value);
  }
  return value;
}

export function CoatHeadMarkings({ def, headShape = "rounded" }: { def: AnimalDef; headShape?: PlushHeadShape }) {
  const profile = resolveCoatMarkings(def), { surface } = useContext(Coat);
  if (!profile.head) return null;
  const key = `${profile.head}:${headShape}`;
  let geometry = headGeometry.get(key);
  if (!geometry) {
    geometry = buildCoatHeadGeometry(profile.head, headShape);
    headGeometry.set(key, geometry);
  }
  return <mesh name={`coat-head-${profile.head}`} geometry={geometry} material={material(profile.color, surface)} dispose={null} />;
}

export function CoatForearmMarking({ def }: { def: AnimalDef }) {
  const profile = resolveCoatMarkings(def), { surface } = useContext(Coat);
  if (!profile.forearm) return null;
  let geometry = forearmGeometry.get(profile.forearm);
  if (!geometry) {
    geometry = buildCoatForearmGeometry(profile.forearm);
    forearmGeometry.set(profile.forearm, geometry);
  }
  return <mesh name={`coat-forearm-${profile.forearm}`} geometry={geometry} material={material(profile.color, surface)} dispose={null} />;
}
