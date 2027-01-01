import type { AnimalDef } from "../state/countries";

export type BirdFaceKind = "generic" | "raptor" | "puffin" | "kiwi" | "pelican";

export interface BirdFaceProfile {
  kind: BirdFaceKind;
  billColor: string;
  maskColor?: string;
  tipColor?: string;
  pouchColor?: string;
}

// Explicit names prevent non-birds that share the registry's broad `beak` enum
// (echidna, turtle and tortoise) from acquiring bird geometry.
const GENERIC_BIRDS: ReadonlySet<string> = new Set([
  "Macaw", "Rhea", "Hornero", "Rooster", "Stork", "Crane", "Magpie", "Parrot", "Goose", "Loon", "Emu",
  "Heron", "Flamingo", "Robin", "Seagull", "Partridge", "Roadrunner", "Ibis", "Ostrich", "Cassowary", "Moa",
  "Cockatoo", "Peacock", "Golden Pheasant", "Houbara", "Arctic Tern", "Ptarmigan", "Raven", "Fantail", "Kea",
  "Hornbill", "Tunki", "Hummingbird", "Doctor Bird", "Blue-footed Booby", "Guineafowl", "Bird of Paradise", "Tero",
] as const);

const RAPTORS: ReadonlySet<string> = new Set([
  "Eagle", "Condor", "Caracara", "Falcon", "Saker Falcon", "Super Eagle", "White Eagle", "Athena's Owl", "Osprey", "Owl",
] as const);

export function resolveBirdFaceProfile(def: AnimalDef): BirdFaceProfile | undefined {
  if (def.face !== "beak") return undefined;
  if (def.name === "Puffin") {
    return { kind: "puffin", billColor: def.patternColor, tipColor: "#292321", maskColor: def.accent };
  }
  if (def.name === "Kiwi") {
    return { kind: "kiwi", billColor: def.accent, tipColor: "#272321" };
  }
  if (def.name === "Pelican") {
    return { kind: "pelican", billColor: def.accent, pouchColor: def.accent, maskColor: "#f2ead8" };
  }
  if (RAPTORS.has(def.name)) {
    return { kind: "raptor", billColor: "#e0a036", tipColor: "#2a2520", maskColor: def.accent };
  }
  if (GENERIC_BIRDS.has(def.name)) {
    return { kind: "generic", billColor: "#f2a23a", tipColor: "#9a5725", maskColor: def.accent };
  }
  return undefined;
}

export function birdFaceTopology(def: AnimalDef): string {
  const profile = resolveBirdFaceProfile(def);
  return profile ? `${profile.kind}:${profile.maskColor ? "mask" : "plain"}:${profile.tipColor ? "tip" : "plain"}:${profile.pouchColor ? "pouch" : "plain"}` : "none";
}

export const GENERIC_BIRD_NAMES: readonly string[] = [...GENERIC_BIRDS];
export const RAPTOR_NAMES: readonly string[] = [...RAPTORS];
