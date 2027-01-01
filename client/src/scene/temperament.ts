import type { AnimalDef } from "../state/countries";
import { kinIndex, type PlushProfile } from "./plushProfiles";

/** Cut of the eye. Lashes ride on the lid, and a starry eye swaps its round light for a four-pointed one. */
export type EyeShape = "plain" | "sparkle" | "lashes" | "sleepy" | "almond" | "starry";

/** Resting look of one species, so a team never shares a single face. */
export interface Temperament {
  iris: string;
  /** Eye width and height factors. */
  eye: readonly [width: number, height: number];
  /** Negative lowers the inner brow (keen), positive raises it (gentle). */
  brow: number;
  /** How far the upper lid opens; lower is sleepier or more focused. */
  lid: number;
  /** Brow thickness factor. */
  browWeight: number;
  /** Pupil height and width: round, a cat's upright slit or a goat's sideways bar. */
  pupil: readonly [height: number, width: number];
  /** One dark glossy bead with no white, like a stitched toy. */
  button: boolean;
  shape: EyeShape;
}

const ROUND = [.72, .57] as const, SLIT = [.84, .27] as const, BAR = [.34, .7] as const;
const KEEN = { eye: [1.06, .84], brow: -.26, lid: .44, browWeight: 1.05, pupil: ROUND, button: false } as const;
const BRIGHT = { eye: [1.14, 1.16], brow: -.02, lid: .96, browWeight: .8, pupil: ROUND, button: false } as const;
const GENTLE = { eye: [.96, 1.02], brow: 0, lid: .7, browWeight: .9, pupil: ROUND, button: false } as const;
const DROWSY = { eye: [1.06, .84], brow: .03, lid: .16, browWeight: .95, pupil: ROUND, button: false } as const;
const STERN = { eye: [.84, .74], brow: -.42, lid: .42, browWeight: 1.5, pupil: ROUND, button: false } as const;
/** Small dark button eyes under a soft heavy brow. */
const BUTTON = { eye: [.72, .78], brow: -.06, lid: .95, browWeight: 1.3, pupil: ROUND, button: true } as const;

type Mood = Omit<Temperament, "shape">;
const FAMILY: Record<string, Mood> = {
  feline: { ...KEEN, pupil: SLIT, iris: "#8fae1e" }, lion: { ...KEEN, iris: "#e09a18" }, canine: { ...KEEN, iris: "#e0901c" },
  dog: { ...BRIGHT, iris: "#7a4522" }, fox: { ...KEEN, pupil: SLIT, iris: "#d8761a" }, bear: { ...BUTTON, iris: "#4a2d1c" },
  "small-carnivore": { ...KEEN, eye: [.86, .84], iris: "#5b3a26" }, otter: { ...BUTTON, eye: [.86, .92], iris: "#3c2a22" }, rodent: { ...BUTTON, eye: [.92, 1], browWeight: .7, iris: "#3a2620" },
  spiny: { ...BUTTON, eye: [.84, .92], iris: "#33241f" }, primate: { ...GENTLE, iris: "#a05f22" }, sloth: { ...DROWSY, iris: "#5a3d26" },
  anteater: { ...DROWSY, eye: [.8, .8], iris: "#3f2f26" }, marsupial: { ...BRIGHT, iris: "#5c3621" }, boar: { ...STERN, eye: [.74, .72], iris: "#8a4a1c" },
  ungulate: { ...GENTLE, eye: [1.08, 1.16], iris: "#5f3a20" }, equine: { ...GENTLE, eye: [1.02, 1.08], iris: "#4a2f20" },
  "woolly-ungulate": { ...DROWSY, pupil: BAR, eye: [1, 1], lid: .4, iris: "#6a4a26" }, hippo: { ...DROWSY, iris: "#5a3a34" }, elephant: { ...GENTLE, lid: .5, iris: "#8a6a30" },
  reptile: { ...KEEN, pupil: SLIT, iris: "#c2cc22" }, frog: { ...DROWSY, pupil: BAR, lid: .34, iris: "#f0ae1e" }, tortoise: { ...DROWSY, iris: "#6a5a28" },
  raptor: { ...STERN, eye: [1, .86], iris: "#f5b514" }, owl: { ...BRIGHT, eye: [1.24, 1.22], iris: "#ff9f14" }, parrot: { ...BRIGHT, eye: [.94, .98], iris: "#d08a1c" },
  penguin: { ...BRIGHT, eye: [.96, 1.02], iris: "#8a4426" }, pinniped: { ...BUTTON, eye: [1.08, 1.1], browWeight: .7, iris: "#2a2228" },
};
/** Colours a family rule would get wrong. */
const IRIS: Record<string, string> = {
  Wolf: "#e8b52a", "Arctic Fox": "#4f93c4", "Snow Leopard": "#6fb0a6", Husky: "#4aa0dc", Panther: "#e2c61c", "Black Panther": "#e2c61c", Lynx: "#d8a21e", Tiger: "#e0a81c",
  // Warm colours that suit these better than the one they would be dealt.
  Cow: "#743f20", Koala: "#94702c", Yak: "#e0901c", Rhino: "#743f20", "Water Buffalo": "#743f20", Oryx: "#94702c",
  Lemur: "#f08a1a", Toucan: "#3a7ec4", Goat: "#d9a92a", "Mountain Goat": "#d9a92a", Ibex: "#d9a92a",
};
const STERN_NAMES = new Set(["Bull", "Bison", "Yak", "Musk Ox", "Buffalo", "Water Buffalo", "Rhino", "Eagle", "Falcon", "Condor", "Vulture", "Caracara"]);
const GOATS = new Set(["Ibex", "Mouflon", "Chamois", "Goat"]);
const FALLBACKS: readonly Mood[] = [
  { ...BRIGHT, iris: "#5c3a22" }, { ...KEEN, iris: "#b87420" }, { ...GENTLE, iris: "#3f6f8f" }, { ...DROWSY, iris: "#6f7a2a" }, { ...BUTTON, iris: "#33241f" },
];

const HUE = {
  amber: "#e0901c", gold: "#f0b820", leaf: "#739f24", teal: "#1f8f86", sky: "#3a86c8", dusk: "#5560bd", violet: "#7d52b0",
  rose: "#b8486e", ember: "#cc4f1e", hazel: "#94702c", cocoa: "#743f20", night: "#33232a", silver: "#7f909c",
} as const;
type Hue = keyof typeof HUE;
/** Shapes and colours a family shares out among its members, in squad-list order, so cousins rarely match. */
const SHARED: Record<string, readonly [shapes: readonly EyeShape[], hues: readonly Hue[]]> = {
  feline: [["almond", "sparkle", "lashes", "almond", "starry"], ["leaf", "amber", "sky", "gold", "teal", "hazel"]],
  canine: [["plain", "almond", "sparkle", "sleepy"], ["amber", "sky", "cocoa", "gold", "silver"]],
  dog: [["sleepy", "starry", "sparkle", "lashes", "plain"], ["cocoa", "hazel", "sky", "amber"]],
  fox: [["almond", "starry", "lashes", "sparkle"], ["amber", "leaf", "ember", "sky"]],
  bear: [["plain", "sparkle", "sleepy", "starry"], ["cocoa", "night", "hazel"]],
  "small-carnivore": [["sparkle", "almond", "plain", "starry", "lashes"], ["cocoa", "amber", "night", "hazel", "leaf"]],
  rodent: [["sparkle", "lashes", "starry", "plain", "sleepy"], ["night", "cocoa", "rose", "hazel"]],
  spiny: [["starry", "sparkle", "lashes"], ["night", "cocoa", "dusk"]],
  primate: [["plain", "sleepy", "sparkle", "lashes", "starry"], ["amber", "cocoa", "hazel", "ember", "gold"]],
  marsupial: [["lashes", "sleepy", "starry"], ["cocoa", "hazel", "night", "amber"]],
  ungulate: [["starry", "plain", "lashes", "sleepy", "lashes"], ["cocoa", "hazel", "night", "amber", "dusk", "gold"]],
  equine: [["lashes", "sleepy", "starry", "sparkle"], ["cocoa", "hazel", "sky", "night"]],
  "woolly-ungulate": [["sleepy", "lashes", "plain", "starry"], ["hazel", "cocoa", "sky", "amber"]],
  reptile: [["almond", "plain", "sleepy"], ["leaf", "gold", "ember", "teal", "amber"]],
  frog: [["sleepy", "plain", "starry"], ["gold", "ember", "teal"]],
  cetacean: [["sparkle", "lashes", "almond", "sleepy", "starry"], ["dusk", "violet", "sky", "teal", "cocoa"]],
  pinniped: [["starry", "sparkle", "sleepy"], ["night", "dusk", "cocoa"]],
  fish: [["starry", "sparkle", "plain"], ["gold", "teal", "silver"]],
  parrot: [["sparkle", "starry", "almond", "sleepy"], ["gold", "sky", "ember", "leaf"]],
  ratite: [["lashes", "lashes", "sleepy", "almond", "plain"], ["ember", "cocoa", "hazel", "amber"]],
  wader: [["plain", "almond", "sleepy", "lashes", "sparkle"], ["gold", "ember", "silver", "violet", "sky"]],
  bird: [["sparkle", "almond", "plain", "starry", "lashes", "sleepy"], ["night", "amber", "sky", "ember", "leaf", "violet", "gold"]],
  hummingbird: [["starry", "sparkle"], ["night", "violet"]],
  "specialist-bird": [["almond", "sparkle", "plain", "starry", "sleepy"], ["gold", "amber", "ember", "sky", "hazel"]],
};
/** Animals with few or no cousins, each given eyes of their own. */
const LONE: Readonly<Record<string, readonly [EyeShape, Hue]>> = {
  Lion: ["almond", "amber"], Elephant: ["lashes", "hazel"], Hippo: ["sleepy", "violet"], Penguin: ["sparkle", "sky"], Otter: ["starry", "night"],
  Sloth: ["sleepy", "silver"], Boar: ["plain", "ember"], Anteater: ["lashes", "night"], Tapir: ["sleepy", "amber"], Pangolin: ["sparkle", "ember"],
  Platypus: ["plain", "teal"], Axolotl: ["starry", "dusk"], Turtle: ["lashes", "leaf"], "Galapagos Tortoise": ["sleepy", "gold"],
  Hornbill: ["almond", "ember"], Toucan: ["sparkle", "sky"],
};
const MIXED: readonly [readonly EyeShape[], readonly Hue[]] = [["sparkle", "plain", "starry"], ["cocoa", "hazel", "amber"]];

/** The light that gathers in the lower half of an iris. */
const glows = new Map<string, string>();
export function eyeGlow(iris: string) {
  let glow = glows.get(iris);
  if (!glow) {
    const mix = [1, 3, 5].map(at => parseInt(iris.slice(at, at + 2), 16)).map((value, channel) => Math.round(value + ([255, 236, 190][channel] - value) * .42));
    glows.set(iris, glow = `#${mix.map(value => value.toString(16).padStart(2, "0")).join("")}`);
  }
  return glow;
}

/** Every animal's own eyes: its family's temper, with a cut and a colour close cousins rarely share. */
export function resolveTemperament(def: AnimalDef, profile: PlushProfile): Temperament {
  const mood = familyMood(def, profile), [shapes, hues] = SHARED[profile.family] ?? MIXED, kin = kinIndex(def.name);
  // Lists of one length would pair up the same way every time round, so the colours slip one place.
  const turn = shapes.length === hues.length ? kin + Math.floor(kin / shapes.length) : kin;
  const lone = LONE[def.name];
  const shape = lone ? lone[0] : STERN_NAMES.has(def.name) ? (["plain", "almond", "sleepy"] as const)[kin % 3] : shapes[kin % shapes.length];
  const iris = IRIS[def.name] ?? (GOATS.has(def.name) ? mood.iris : HUE[lone ? lone[1] : hues[turn % hues.length]]);
  const [width, height] = mood.eye;
  switch (shape) {
    case "sleepy": return { ...mood, shape, iris, lid: Math.min(mood.lid, .24) };
    case "almond": return { ...mood, shape, iris, eye: [width * 1.1, height * .9] };
    case "lashes": return { ...mood, shape, iris, lid: Math.max(mood.lid, .62), browWeight: mood.browWeight * .85 };
    case "sparkle": case "starry": return { ...mood, shape, iris, eye: [width * 1.05, height * 1.05], lid: Math.max(mood.lid, .6) };
    default: return { ...mood, shape, iris };
  }
}

function familyMood(def: AnimalDef, profile: PlushProfile): Mood {
  const family = FAMILY[profile.family];
  if (STERN_NAMES.has(def.name)) return { ...STERN, iris: IRIS[def.name] ?? family?.iris ?? "#8a4a1a" };
  if (GOATS.has(def.name)) return { ...GENTLE, eye: [1, .96], pupil: BAR, iris: "#d9a92a" };
  if (family) return IRIS[def.name] ? { ...family, iris: IRIS[def.name] } : family;
  let hash = 0;
  for (const letter of def.name) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return FALLBACKS[hash % FALLBACKS.length];
}
