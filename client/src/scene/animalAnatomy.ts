import type { AnimalDef } from "@/state/countries";

export type AnatomyKind = "capybara" | "fox" | "toucan" | "elephant" | "penguin";
export interface AnimalAnatomy {
  kind: AnatomyKind;
  depth: number;
  width: number;
  hipHeight: number;
  headHeight: number;
  headScale: [number, number, number];
  eyeX: number;
  eyeY: number;
  eyeSpacing: number;
  limb: "paw" | "wing" | "flipper";
}

export type FoxEarScale = [number, number, number];
const STANDARD_FOX_EARS: FoxEarScale = [1, 1, 1];
const TALL_FOX_EARS: FoxEarScale = [1.18, 1.42, 1.16];

/** Preserve the approved fox silhouette while honoring a tall-eared fox-family definition. */
export function foxEarScale(def: AnimalDef): FoxEarScale {
  return def.ear === "tall" ? TALL_FOX_EARS : STANDARD_FOX_EARS;
}

// Anatomical families are resolved from stable registry names, never roster slots:
// a custom lineup or a different national kit must not change an animal's body.
const ANATOMY: Record<AnatomyKind, AnimalAnatomy> = {
  capybara: { kind: "capybara", depth: 0.91, width: 1.13, hipHeight: 0.72, headHeight: 1.49, headScale: [0.57, 0.53, 0.58], eyeX: 0.45, eyeY: 0.09, eyeSpacing: 0.38, limb: "paw" },
  fox: { kind: "fox", depth: 0.70, width: 0.89, hipHeight: 0.77, headHeight: 1.44, headScale: [0.46, 0.49, 0.49], eyeX: 0.38, eyeY: 0.05, eyeSpacing: 0.30, limb: "paw" },
  toucan: { kind: "toucan", depth: 0.77, width: 0.92, hipHeight: 0.68, headHeight: 1.41, headScale: [0.47, 0.53, 0.47], eyeX: 0.33, eyeY: 0.11, eyeSpacing: 0.36, limb: "wing" },
  elephant: { kind: "elephant", depth: 1.00, width: 1.25, hipHeight: 0.72, headHeight: 1.54, headScale: [0.57, 0.55, 0.61], eyeX: 0.45, eyeY: 0.06, eyeSpacing: 0.40, limb: "paw" },
  penguin: { kind: "penguin", depth: 0.88, width: 1.01, hipHeight: 0.54, headHeight: 1.26, headScale: [0.46, 0.49, 0.48], eyeX: 0.40, eyeY: 0.04, eyeSpacing: 0.25, limb: "flipper" },
};

export function resolveAnimalAnatomy(def: AnimalDef): AnimalAnatomy | undefined {
  const name = def.name.toLowerCase();
  if (name === "capybara") return ANATOMY.capybara;
  if (name === "fox" || name.endsWith(" fox") || name === "fennec") return ANATOMY.fox;
  if (name === "toucan") return ANATOMY.toucan;
  if (name === "elephant" || name.endsWith(" elephant")) return ANATOMY.elephant;
  if (name === "penguin" || name.endsWith(" penguin")) return ANATOMY.penguin;
  return undefined;
}
