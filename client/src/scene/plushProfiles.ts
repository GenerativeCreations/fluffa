import type { AnimalDef } from "../state/countries";
import type { PlushHeadShape } from "./plushHeadGeometry";

export type PlushLimb = "paw" | "wing" | "flipper";
export type PlushMuzzle =
  | "cat" | "canine" | "bear" | "rodent" | "ungulate" | "hippo"
  | "primate" | "reptile" | "frog" | "marine" | "fish" | "beak";
export type PlushFeature =
  | "anteater-snout" | "back-fin" | "beard" | "bill-curved" | "bill-hooked" | "bill-long"
  | "bill-needle" | "bill-wide" | "blowhole" | "broad-croc-snout"
  | "buck-teeth" | "casque" | "crest-fan" | "dorsal-fin" | "duck-bill"
  | "dorsal-crest" | "ear-flaps" | "echidna-snout" | "eye-bulges" | "eye-stripe"
  | "fleece-cap" | "forelock" | "gecko-eyes" | "head-casque" | "head-tuft"
  | "large-eyes" | "long-primate-muzzle" | "mane" | "nose-ring" | "orca-eye-patches"
  | "pale-muzzle" | "peacock-crown" | "ridge-mane" | "rooster-comb" | "scarlet-nose"
  | "scale-brows" | "short-crest" | "side-tusks" | "swept-crest" | "tapir-trunk"
  | "turtle-beak" | "walrus-tusks" | "warm-throat" | "water-deer-tusks"
  | "wattles" | "whiskers";

export interface PlushProfile {
  family: string;
  headShape: PlushHeadShape;
  /** Factors around the complete .84 x .8 x .88 local head assembly. */
  headScale: [number, number, number];
  /** Width and depth factors applied to the authored build dimensions. */
  bodyScale: [number, number];
  limb: PlushLimb;
  muzzle: PlushMuzzle;
  features: PlushFeature[];
  tailShape?: string;
  eyeX?: number;
  eyeY?: number;
  eyeSpacing?: number;
  /** Multiplies the complete white/pupil/catchlight eye groups around their anchors. */
  eyeScale?: [number, number, number];
}

type ProfileSeed = Omit<PlushProfile, "features" | "headShape"> & { features?: readonly PlushFeature[]; headShape?: PlushHeadShape };

// These groups deliberately name every registry animal. Membership is based on the
// immutable display name because squads and custom teams can reuse a definition.
const GROUPS: readonly { names: readonly string[]; profile: ProfileSeed }[] = [
  { names: ["Jaguar", "Puma", "Lynx", "Tiger", "Panther", "Ocelot", "Cheetah", "Leopard", "Persian Leopard", "Bengal Tiger", "Iberian Lynx", "Sand Cat", "Van Cat", "Sphynx Cat"], profile: { family: "feline", headScale: [1.02, .97, 1], bodyScale: [.94, .94], limb: "paw", muzzle: "cat", features: ["whiskers"], tailShape: "long" } },
  { names: ["Lion"], profile: { family: "lion", headScale: [1.12, 1.1, 1.12], bodyScale: [1.08, 1.05], limb: "paw", muzzle: "cat", features: ["mane", "whiskers"], tailShape: "tufted" } },
  { names: ["Fox", "Fennec", "Pampas Fox", "Arctic Fox"], profile: { family: "fox", headScale: [.96, 1, 1], bodyScale: [.94, .92], limb: "paw", muzzle: "canine", features: ["whiskers"], tailShape: "bushy" } },
  { names: ["Wolf", "Xolo", "Shiba", "Maned Wolf", "Coyote", "Jackal", "Dingo", "Malinois", "Jindo", "Chihuahua", "Hyena"], profile: { family: "canine", headScale: [1.04, 1, .98], bodyScale: [.97, .94], limb: "paw", muzzle: "canine", tailShape: "bushy" } },
  { names: ["Bulldog", "Dachshund", "Dalmatian", "Corgi", "Saluki", "Kangal", "St. Bernard", "Wolfhound"], profile: { family: "dog", headScale: [1.05, 1, 1.04], bodyScale: [1, .98], limb: "paw", muzzle: "canine", tailShape: "long" } },
  { names: ["Bear", "Grizzly", "Wolverine", "Spectacled Bear", "Sloth Bear", "Polar Bear", "Panda"], profile: { family: "bear", headScale: [1.08, 1.05, 1.08], bodyScale: [1.1, 1.08], limb: "paw", muzzle: "bear", tailShape: "stub" } },
  { names: ["Badger", "Raccoon", "Coati", "Tanuki", "Marten", "Meerkat", "Mongoose", "Civet", "Honey Badger", "Stoat", "Mink", "Red Panda", "Quoll"], profile: { family: "small-carnivore", headScale: [1, .98, .98], bodyScale: [.94, .92], limb: "paw", muzzle: "canine", features: ["whiskers"], tailShape: "long" } },
  { names: ["Otter"], profile: { family: "otter", headShape: "seal", headScale: [1.03, .98, 1.04], bodyScale: [1.03, 1], limb: "flipper", muzzle: "marine", features: ["whiskers"], tailShape: "tapered" } },
  { names: ["Capybara", "Viscacha", "Hare", "Beaver", "Squirrel", "Marmot", "Jerboa", "Mara", "Lemming", "Chinchilla", "Guinea Pig", "Quokka"], profile: { family: "rodent", headScale: [1.04, 1.01, 1.05], bodyScale: [1, 1], limb: "paw", muzzle: "rodent", features: ["whiskers"], tailShape: "stub" } },
  { names: ["Hedgehog", "Porcupine", "Echidna"], profile: { family: "spiny", headScale: [1, .98, .96], bodyScale: [1.06, 1.04], limb: "paw", muzzle: "rodent", tailShape: "stub" } },
  { names: ["Sloth"], profile: { family: "sloth", headScale: [1.08, 1.04, 1.06], bodyScale: [1.04, 1.02], limb: "paw", muzzle: "primate", tailShape: "none" } },
  { names: ["Anteater"], profile: { family: "anteater", headScale: [1.18, .92, .9], bodyScale: [1.03, .96], limb: "paw", muzzle: "rodent", features: ["anteater-snout"], tailShape: "bushy" } },
  { names: ["Pangolin", "Armadillo"], profile: { family: "armored-mammal", headScale: [1.06, .94, .94], bodyScale: [1.08, 1.04], limb: "paw", muzzle: "rodent", tailShape: "tapered" } },
  { names: ["Boar"], profile: { family: "boar", headScale: [1.12, 1, 1.06], bodyScale: [1.1, 1.06], limb: "paw", muzzle: "ungulate", features: ["side-tusks"], tailShape: "curled" } },
  { names: ["Stag", "Ibex", "Deer", "Bull", "Cow", "Bison", "Antelope", "Gazelle", "Moose", "Sika Deer", "Reindeer", "Mouflon", "Chamois", "Addax", "Oryx", "Springbok", "Blackbuck", "Huemul", "Pudu", "Musk Ox", "Yak", "Water Buffalo", "Buffalo", "Rhino", "Water Deer"], profile: { family: "ungulate", headScale: [1.1, 1, .98], bodyScale: [1.08, 1.04], limb: "paw", muzzle: "ungulate", tailShape: "stub" } },
  { names: ["Guanaco", "Camel", "Llama", "Alpaca", "Sheep"], profile: { family: "woolly-ungulate", headScale: [1.07, 1.04, .96], bodyScale: [1.04, 1.02], limb: "paw", muzzle: "ungulate", features: ["forelock"], tailShape: "stub" } },
  { names: ["Zebra", "Onager", "Mustang", "Pony", "Donkey"], profile: { family: "equine", headScale: [1.14, 1.02, .92], bodyScale: [1.05, .98], limb: "paw", muzzle: "ungulate", features: ["ridge-mane", "forelock"], tailShape: "horse" } },
  { names: ["Tapir"], profile: { family: "tapir", headScale: [1.14, 1, 1.02], bodyScale: [1.08, 1.04], limb: "paw", muzzle: "ungulate", features: ["tapir-trunk"], tailShape: "stub" } },
  { names: ["Hippo", "Pygmy Hippo"], profile: { family: "hippo", headScale: [1.13, 1.02, 1.14], bodyScale: [1.12, 1.1], limb: "paw", muzzle: "hippo", tailShape: "stub" } },
  { names: ["Elephant", "Ivory Elephant", "White Elephant"], profile: { family: "elephant", headScale: [1.08, 1.04, 1.1], bodyScale: [1.12, 1.1], limb: "paw", muzzle: "ungulate", tailShape: "tufted" } },
  { names: ["Snow Monkey", "Gorilla", "Marmoset", "Golden Tamarin", "Baboon", "Mandrill", "Chimpanzee", "Langur", "Macaque", "Barbary Macaque", "Colobus", "Gibbon", "Orangutan", "Tarsier"], profile: { family: "primate", headScale: [1.05, 1.07, 1.03], bodyScale: [1.04, 1.02], limb: "paw", muzzle: "primate", tailShape: "long" } },
  { names: ["Kangaroo"], profile: { family: "marsupial", headScale: [1.08, 1.02, .94], bodyScale: [.96, .92], limb: "paw", muzzle: "rodent", tailShape: "counterbalance" } },
  { names: ["Koala", "Wombat"], profile: { family: "marsupial", headScale: [1.08, 1.08, 1.1], bodyScale: [1.08, 1.07], limb: "paw", muzzle: "bear", tailShape: "none" } },
  { names: ["Platypus"], profile: { family: "monotreme", headShape: "seal", headScale: [1.08, 1, 1.05], bodyScale: [1.05, 1.02], limb: "flipper", muzzle: "marine", features: ["duck-bill"], tailShape: "paddle" } },
  { names: ["Axolotl"], profile: { family: "amphibian", headScale: [1.08, 1.02, 1.1], bodyScale: [.94, 1.02], limb: "flipper", muzzle: "frog", tailShape: "fin" } },
  { names: ["Frog", "Golden Frog", "Goliath Frog"], profile: { family: "frog", headScale: [1.08, .96, 1.14], bodyScale: [1.08, 1.08], limb: "paw", muzzle: "frog", features: ["eye-bulges"], tailShape: "none", eyeX: .39, eyeY: .25, eyeSpacing: .24 } },
  { names: ["Alligator", "Iguana", "Monitor Lizard", "Komodo Dragon", "Tuatara", "Gecko"], profile: { family: "reptile", headShape: "reptile", headScale: [1.2, 1.1, 1.16], bodyScale: [1.08, .98], limb: "paw", muzzle: "reptile", features: ["scale-brows"], tailShape: "reptile" } },
  { names: ["Turtle"], profile: { family: "sea-turtle", headShape: "turtle", headScale: [1.02, .96, .96], bodyScale: [1.12, 1.12], limb: "flipper", muzzle: "reptile", features: ["turtle-beak"], tailShape: "stub" } },
  { names: ["Galapagos Tortoise"], profile: { family: "tortoise", headShape: "turtle", headScale: [1.02, .96, .96], bodyScale: [1.12, 1.12], limb: "paw", muzzle: "reptile", features: ["turtle-beak"], tailShape: "stub" } },
  { names: ["Boto", "Dolphin", "Orca", "Manatee", "Dugong"], profile: { family: "cetacean", headShape: "whale", headScale: [1.26, 1.22, 1.24], bodyScale: [1.08, 1.02], limb: "flipper", muzzle: "marine", features: ["blowhole"], tailShape: "fluke" } },
  { names: ["Sea Lion", "Seal", "Walrus"], profile: { family: "pinniped", headShape: "seal", headScale: [1.08, 1.01, 1.08], bodyScale: [1.12, 1.08], limb: "flipper", muzzle: "marine", features: ["whiskers"], tailShape: "hind-flippers" } },
  { names: ["Koi", "Salmon", "Sardine"], profile: { family: "fish", headShape: "fish", headScale: [1.24, 1.26, 1.2], bodyScale: [1.08, .94], limb: "flipper", muzzle: "fish", features: ["dorsal-fin"], tailShape: "fish-fin" } },
  { names: ["Toucan"], profile: { family: "toucan", headShape: "avian", headScale: [1, 1, 1], bodyScale: [1, 1], limb: "wing", muzzle: "beak", features: ["bill-wide"], tailShape: "feather-short" } },
  { names: ["Penguin"], profile: { family: "penguin", headShape: "avian", headScale: [1, 1, 1], bodyScale: [1, 1], limb: "flipper", muzzle: "beak", tailShape: "feather-short" } },
  { names: ["Macaw", "Parrot", "Cockatoo", "Kea"], profile: { family: "parrot", headShape: "avian", headScale: [1.03, 1.04, 1.04], bodyScale: [.94, .96], limb: "wing", muzzle: "beak", features: ["bill-hooked"], tailShape: "feather-long" } },
  { names: ["Rhea", "Emu", "Ostrich", "Cassowary", "Moa"], profile: { family: "ratite", headShape: "wader", headScale: [.95, 1.04, .92], bodyScale: [.94, .92], limb: "wing", muzzle: "beak", tailShape: "feather-short" } },
  { names: ["Stork", "Crane", "Heron", "Flamingo", "Ibis"], profile: { family: "wader", headShape: "wader", headScale: [.98, 1.04, .94], bodyScale: [.94, .92], limb: "wing", muzzle: "beak", features: ["bill-long"], tailShape: "feather-short" } },
  { names: ["Hornero", "Rooster", "Magpie", "Goose", "Loon", "Robin", "Seagull", "Partridge", "Roadrunner", "Peacock", "Golden Pheasant", "Houbara", "Arctic Tern", "Ptarmigan", "Raven", "Fantail", "Tunki", "Blue-footed Booby", "Guineafowl", "Bird of Paradise", "Tero"], profile: { family: "bird", headShape: "avian", headScale: [1, 1.02, .98], bodyScale: [.96, .96], limb: "wing", muzzle: "beak", tailShape: "feather-short" } },
  { names: ["Hummingbird", "Doctor Bird"], profile: { family: "hummingbird", headShape: "wader", headScale: [.98, 1.02, .95], bodyScale: [.9, .92], limb: "wing", muzzle: "beak", features: ["bill-needle"], tailShape: "feather-long" } },
  { names: ["Hornbill"], profile: { family: "hornbill", headShape: "avian", headScale: [1.08, 1.06, 1.02], bodyScale: [1, .98], limb: "wing", muzzle: "beak", features: ["bill-wide", "casque"], tailShape: "feather-long" } },
  { names: ["Eagle", "Owl", "Condor", "Caracara", "Falcon", "Saker Falcon", "Super Eagle", "White Eagle", "Athena's Owl", "Osprey", "Pelican", "Puffin", "Kiwi"], profile: { family: "specialist-bird", headShape: "raptor", headScale: [1.03, 1.04, 1.02], bodyScale: [1, .98], limb: "wing", muzzle: "beak", tailShape: "feather-short" } },
];

const FEATURE_OVERRIDES: Readonly<Record<string, readonly PlushFeature[]>> = {
  "Maned Wolf": ["ridge-mane"],
  "Hyena": ["ridge-mane"],
  "St. Bernard": [], // barrel comes from speciesIdentity
  "Panda": ["pale-muzzle"],
  "Beaver": ["whiskers", "buck-teeth"],
  "Echidna": ["echidna-snout"],
  "Anteater": ["anteater-snout"],
  "Water Deer": ["water-deer-tusks"],
  "Musk Ox": ["forelock", "beard"],
  "Yak": ["forelock", "beard"],
  "Bison": ["mane", "forelock", "beard"],
  "Zebra": ["ridge-mane", "forelock"],
  "Mustang": ["ridge-mane", "forelock"],
  "Pony": ["ridge-mane", "forelock"],
  "Donkey": ["ridge-mane", "forelock"],
  "Sheep": ["fleece-cap"],
  "Rhino": [], // horn comes from speciesIdentity
  "Ivory Elephant": [], // tusks come from speciesIdentity
  "White Elephant": [], // gold trim comes from speciesIdentity
  "Tarsier": ["large-eyes"],
  "Baboon": ["long-primate-muzzle"],
  "Alligator": ["scale-brows", "broad-croc-snout"],
  "Gecko": ["scale-brows", "gecko-eyes"],
  "Sea Lion": ["whiskers", "ear-flaps"],
  "Walrus": ["whiskers", "walrus-tusks"],
  "Orca": ["blowhole", "orca-eye-patches", "back-fin"],
  "Dolphin": ["blowhole", "back-fin"],
  "Boto": ["blowhole", "back-fin"],
  "Bull": ["nose-ring"],
  "Mandrill": ["long-primate-muzzle", "scarlet-nose"],
  "Manatee": ["whiskers"],
  "Dugong": ["whiskers"],
  "Iguana": ["scale-brows", "dorsal-crest"],
  "Tuatara": ["scale-brows", "dorsal-crest"],
  "Rooster": ["rooster-comb", "wattles"],
  "Flamingo": ["bill-curved"],
  "Ibis": ["bill-curved"],
  "Roadrunner": ["bill-long", "head-tuft"],
  "Robin": ["warm-throat"],
  "Cassowary": ["casque"],
  "Cockatoo": ["bill-hooked", "crest-fan"],
  "Peacock": ["peacock-crown"],
  "Golden Pheasant": ["swept-crest"],
  "Tunki": ["crest-fan"],
  "Blue-footed Booby": ["bill-long"],
  "Guineafowl": ["head-casque"],
  "Houbara": ["short-crest"],
  "Bird of Paradise": ["swept-crest"],
  "Tero": ["short-crest"],
  "Osprey": ["eye-stripe"],
  "White Eagle": [], // crest comes from speciesIdentity
  "Doctor Bird": ["bill-needle"], // streamers come from speciesIdentity
};

const TAIL_OVERRIDES: Readonly<Record<string, string>> = {
  "Beaver": "paddle", "Squirrel": "squirrel-plume", "Red Panda": "ringed-bushy",
  "Raccoon": "ringed-long", "Coati": "ringed-long",
  "Anteater": "bushy", "Kangaroo": "counterbalance", "Platypus": "paddle",
  "Peacock": "peacock-fan", "Fantail": "fan", "Rooster": "sickle-feathers",
  "Golden Pheasant": "feather-long", "Bird of Paradise": "paradise-plume",
  "Magpie": "feather-long", "Roadrunner": "feather-long", "Arctic Tern": "feather-long",
  "Rhea": "none", "Owl": "none", "Emu": "none", "Ostrich": "none",
  "Cassowary": "none", "Moa": "none", "Athena's Owl": "none", "Kiwi": "none",
  "Orca": "orca-fluke", "Manatee": "manatee-paddle", "Dugong": "fluke",
};

const SIGNATURE_TAILS = new Set([
  "tufted", "curled", "tapered", "horse", "counterbalance", "paddle", "fin",
  "reptile", "fluke", "hind-flippers", "fish-fin", "feather-short", "feather-long",
]);

const EYE_SCALE_OVERRIDES: Readonly<Record<string, [number, number, number]>> = {
  "Tarsier": [1.08, 1.35, 1.35],
};

/** Eyes set out to the sides, clear of a dolphin's domed forehead. */
const EYE_SPACING: Readonly<Record<string, number>> = { "Boto": .25, "Dolphin": .25 };

const PROFILE_BY_NAME = new Map<string, PlushProfile>();
for (const group of GROUPS) {
  for (const name of group.names) {
    if (PROFILE_BY_NAME.has(name)) throw new Error(`Duplicate plush profile: ${name}`);
    PROFILE_BY_NAME.set(name, {
      ...group.profile,
      headShape: name === "Alligator" ? "crocodilian"
        : name === "Kiwi" ? "wader"
        : ["Pelican", "Puffin"].includes(name) ? "avian"
        : group.profile.headShape ?? "rounded",
      headScale: [...group.profile.headScale],
      bodyScale: [...group.profile.bodyScale],
      features: [...(FEATURE_OVERRIDES[name] ?? group.profile.features ?? [])],
      // Ordinary long/stub/bushy/none tails continue to honor AnimalDef. Only a
      // genuinely different silhouette replaces the authored vocabulary.
      tailShape: TAIL_OVERRIDES[name] ?? (SIGNATURE_TAILS.has(group.profile.tailShape ?? "") ? group.profile.tailShape : undefined),
      eyeSpacing: EYE_SPACING[name] ?? group.profile.eyeSpacing,
      eyeScale: EYE_SCALE_OVERRIDES[name] ?? group.profile.eyeScale,
    });
  }
}

const KIN = new Map(GROUPS.flatMap(group => group.names.map((name, i) => [name, i] as const)));
/** Place among its own family, for traits that are shared out so cousins differ. */
export function kinIndex(name: string) {
  return KIN.get(name) ?? 0;
}

export const PLUSH_PROFILE_NAMES: readonly string[] = [...PROFILE_BY_NAME.keys()];

export function resolvePlushProfile(def: AnimalDef): PlushProfile {
  const profile = PROFILE_BY_NAME.get(def.name);
  if (!profile) throw new Error(`No plush morphology profile for animal ${JSON.stringify(def.name)}`);
  return profile;
}
