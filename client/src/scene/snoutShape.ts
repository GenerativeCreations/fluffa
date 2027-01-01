import type { PlushProfile } from "./plushProfiles";

/** Share of a long muzzle that survives on a cuddly head. */
const PLUSH_REACH = .62;

type Shape = readonly [length: number, height: number, width: number];
/** Where the snout meets the skull; it grows forward and down from here, away from the eyes. */
const ROOT = [.40, -.04, 0] as const;
const NEUTRAL: Shape = [1, 1, 1];

const MUZZLE: Partial<Record<PlushProfile["muzzle"], Shape>> = {
  cat: [.88, 1.06, 1.22], canine: [1.42, 1, .88], bear: [1.24, 1.14, 1.06], rodent: [.9, 1.12, 1.16], primate: [1.05, .96, 1.06],
};
const FAMILY: Record<string, Shape> = {
  fox: [1.62, .86, .7], "small-carnivore": [1.3, .84, .74], dog: [1.34, 1.2, 1.1], equine: [1.16, 1.06, .86], "woolly-ungulate": [1.12, 1.1, .92], lion: [1.1, 1.24, 1.34],
};
const NAMED: Record<string, Shape> = {
  // Short and broad.
  Bulldog: [.72, 1.34, 1.5], Chihuahua: [.92, .84, .84], "St. Bernard": [1.24, 1.42, 1.36], "Red Panda": [.92, .92, .94], Panda: [1, 1.08, 1.1], "Sand Cat": [.8, .9, 1.05], Koala: [.86, 1.2, 1], Wombat: [1, 1.14, 1.2],
  // Long and fine.
  Dachshund: [1.74, .92, .84], Saluki: [1.8, .86, .74], Wolfhound: [1.7, 1.02, .84], Wolf: [1.56, 1.04, .92], "Maned Wolf": [1.72, .86, .72], Coati: [1.8, .78, .64], Pangolin: [1.9, .8, .66], "Honey Badger": [1.12, 1, .98], Hyena: [1.36, 1.2, 1.08],
  // Hoofed animals, by how heavy the muzzle hangs.
  Moose: [1.5, 1.4, 1.14], Stag: [1.26, 1, .86], Deer: [1.2, .94, .82], "Sika Deer": [1.18, .94, .82], Reindeer: [1.24, 1.1, .96], Gazelle: [1.22, .86, .76], Springbok: [1.22, .86, .76], Antelope: [1.24, .88, .78], Pudu: [1, .86, .82],
  Bull: [1.12, 1.24, 1.24], Cow: [1.14, 1.22, 1.24], Bison: [1.06, 1.2, 1.18], Buffalo: [1.12, 1.22, 1.2], "Water Buffalo": [1.16, 1.2, 1.2], Yak: [1.06, 1.14, 1.12], Camel: [1.4, 1.26, 1.06],
  "Grizzly": [1.36, 1.14, 1.02], "Polar Bear": [1.06, 1.08, 1.02], "Sloth Bear": [1.5, 1.04, .9],
  Gorilla: [1, .98, 1.18], Tarsier: [.8, .84, .86], Marmoset: [.86, .9, .9], Orangutan: [1.1, 1, 1.16],
};
/** Tusks, horns, trunks and special snouts are authored against the neutral muzzle. */
const FIXED = new Set(["Rhino", "Water Deer", "Boar", "Kangaroo"]);
const FIXED_FEATURES = new Set<PlushProfile["features"][number]>(["anteater-snout", "echidna-snout", "turtle-beak", "duck-bill", "tapir-trunk", "buck-teeth", "beard", "long-primate-muzzle", "side-tusks"]);

/** Length, height and width of one species' muzzle, so two animals with one head never share a profile. */
export function snoutShape(name: string, profile: PlushProfile): Shape {
  if (FIXED.has(name) || profile.features.some(feature => FIXED_FEATURES.has(feature))) return NEUTRAL;
  const [length, height, width] = NAMED[name] ?? FAMILY[profile.family] ?? MUZZLE[profile.muzzle] ?? NEUTRAL;
  // The tables describe the real animal; a plush keeps the character but not the full reach.
  return [length > 1 ? 1 + (length - 1) * PLUSH_REACH : length, height, width];
}
export function snoutOffset([length, height, width]: Shape): [number, number, number] {
  return [ROOT[0] * (1 - length), ROOT[1] * (1 - height), ROOT[2] * (1 - width)];
}
