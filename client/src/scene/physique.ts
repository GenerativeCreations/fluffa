import type { AnimalDef } from "../state/countries";
import type { PlushProfile } from "./plushProfiles";

/** Silhouette of one athlete, applied on top of the authored build dimensions. */
export interface Physique {
  kind: "athlete" | "heavy" | "lanky" | "tiny" | "hunched" | "bird" | "wader" | "long" | "squat";
  scale: number;
  /** Leg length, trunk height, chest depth and shoulder width factors. */
  hip: number; trunk: number; depth: number; width: number;
  head: number;
  /** Bare neck between collar and jaw, in rig units. */
  neck: number;
  arm: readonly [thickness: number, length: number];
  leg: number;
  /** Resting forward lean in radians. */
  lean: number;
  birdLegs: boolean;
  /** Outline of the shirt, so a bear, a cat and a stork never share one torso. */
  torso: Torso;
  /** Hand and boot size factors. */
  hand: number; foot: number;
}

/** Depth and width factors plus a forward shift, at the hem, belly, chest and shoulders. */
export type TorsoStop = readonly [depth: number, width: number, forward: number];
export type Torso = readonly [hem: TorsoStop, belly: TorsoStop, chest: TorsoStop, shoulders: TorsoStop];
const TORSO: Record<Physique["kind"], Torso> = {
  athlete: [[.86, .84, 0], [.88, .86, 0], [1.08, 1.06, .02], [1.12, 1.2, .01]],
  heavy: [[1.06, 1.02, .04], [1.22, 1.14, .08], [1.12, 1.12, .04], [1.14, 1.26, 0]],
  lanky: [[.88, .84, 0], [.82, .8, 0], [.98, .94, .02], [.96, 1.04, .01]],
  tiny: [[1.1, 1.08, .02], [1.16, 1.14, .05], [.98, .96, .02], [.86, .86, 0]],
  hunched: [[.88, .84, 0], [.96, .92, .02], [1.12, 1.12, -.04], [1.22, 1.32, -.06]],
  bird: [[.78, .8, -.03], [1.02, 1.0, .03], [1.2, 1.12, .09], [1.0, .96, .03]],
  wader: [[.8, .82, -.05], [1.16, 1.1, 0], [1.14, 1.06, .05], [.82, .84, .04]],
  long: [[1.04, 1.04, .01], [1.0, .98, .02], [.94, .92, .01], [.92, .94, 0]],
  squat: [[1.14, 1.12, .03], [1.24, 1.18, .06], [1.02, 1.0, .03], [.84, .86, 0]],
};

const BASE: Physique = { kind: "athlete", scale: 1.02, hip: 1.06, trunk: 1, depth: .98, width: .96, head: 1, neck: 0, arm: [1, 1], leg: 1, lean: 0, birdLegs: false, torso: TORSO.athlete, hand: 1.08, foot: 1.08 };
const KINDS: Record<Physique["kind"], Physique> = {
  athlete: BASE,
  heavy: { ...BASE, kind: "heavy", scale: 1.17, hip: .84, trunk: 1.02, depth: 1.26, width: 1.24, head: .98, arm: [1.34, .98], leg: 1.34, lean: .04, torso: TORSO.heavy, hand: 1.26, foot: 1.24 },
  lanky: { ...BASE, kind: "lanky", scale: 1.08, hip: 1.3, trunk: .98, depth: .86, width: .84, head: .9, neck: .14, arm: [.86, 1.1], leg: .84, torso: TORSO.lanky, hand: 1.0, foot: 1.02 },
  tiny: { ...BASE, kind: "tiny", scale: .84, hip: .72, trunk: .76, depth: 1.04, width: .98, head: 1.2, arm: [.92, .76], leg: 1.02, torso: TORSO.tiny, hand: 1.12, foot: 1.14 },
  hunched: { ...BASE, kind: "hunched", scale: 1.04, hip: .82, trunk: 1, depth: 1.06, width: 1.12, head: .98, arm: [1.12, 1.26], leg: 1.02, lean: .13, torso: TORSO.hunched, hand: 1.32, foot: 1.14 },
  bird: { ...BASE, kind: "bird", scale: .96, hip: .92, trunk: .86, depth: 1.18, width: 1.02, head: 1.04, arm: [1.08, .92], leg: .72, birdLegs: true, torso: TORSO.bird, hand: 1, foot: 1.1 },
  wader: { ...BASE, kind: "wader", scale: 1.06, hip: 1.42, trunk: .74, depth: 1.16, width: .92, head: .84, neck: .4, arm: [1, .86], leg: .6, birdLegs: true, torso: TORSO.wader, hand: 1, foot: 1.14 },
  long: { ...BASE, kind: "long", scale: .99, hip: .78, trunk: 1.14, depth: .98, width: .94, head: 1, neck: .05, arm: [1, .88], leg: 1.1, torso: TORSO.long, hand: 1.12, foot: 1.12 },
  squat: { ...BASE, kind: "squat", scale: 1, hip: .74, trunk: .76, depth: 1.24, width: 1.28, head: 1.12, arm: [1.02, .92], leg: 1.16, torso: TORSO.squat, hand: 1.2, foot: 1.22 },
};

const HEAVY = new Set(["Bull", "Cow", "Bison", "Yak", "Musk Ox", "Buffalo", "Water Buffalo", "Rhino", "Gorilla", "Goliath Frog", "St. Bernard", "Bulldog", "Orangutan", "Walrus", "Capybara", "Bengal Tiger", "Tiger"]);
const LANKY = new Set(["Maned Wolf", "Kangaroo", "Saluki", "Wolfhound", "Cheetah", "Gibbon", "Serval"]);
const TINY = new Set(["Chihuahua", "Corgi", "Dachshund", "Meerkat", "Stoat", "Marmoset", "Golden Tamarin", "Tarsier", "Gecko", "Golden Frog", "Robin", "Kiwi", "Puffin", "Fantail", "Sand Cat", "Quoll", "Pudu"]);
const HEAVY_FAMILIES = new Set(["bear", "lion", "hippo", "elephant", "boar", "tapir", "pinniped"]);
const TINY_FAMILIES = new Set(["rodent", "spiny", "hummingbird"]);
const LONG_FAMILIES = new Set(["reptile", "otter", "small-carnivore", "cetacean", "fish", "monotreme", "amphibian"]);

export function resolvePhysique(def: AnimalDef, profile: PlushProfile): Physique {
  const { name } = def, { family } = profile;
  if (LANKY.has(name)) return KINDS.lanky;
  if (HEAVY.has(name)) return KINDS.heavy;
  if (TINY.has(name)) return profile.limb === "wing" ? { ...KINDS.tiny, birdLegs: true, leg: .7 } : KINDS.tiny;
  if (family === "wader" || family === "ratite") return KINDS.wader;
  if (HEAVY_FAMILIES.has(family)) return KINDS.heavy;
  if (family === "woolly-ungulate") return name === "Sheep" ? KINDS.squat : { ...KINDS.lanky, neck: .34, trunk: .9 };
  if (family === "ungulate" || family === "equine") return KINDS.lanky;
  if (TINY_FAMILIES.has(family)) return family === "hummingbird" ? { ...KINDS.tiny, birdLegs: true, leg: .6 } : KINDS.tiny;
  if (family === "primate" || family === "sloth" || family === "anteater") return KINDS.hunched;
  if (["frog", "tortoise", "sea-turtle", "armored-mammal"].includes(family) || name === "Wombat" || name === "Koala") return KINDS.squat;
  if (LONG_FAMILIES.has(family)) return KINDS.long;
  return profile.limb === "wing" || family === "penguin" ? KINDS.bird : KINDS.athlete;
}
