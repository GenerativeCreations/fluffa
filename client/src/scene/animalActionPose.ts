/** Cosmetic poses for confirmed ball contacts, in the rig's local +X-forward frame. */
export type AnimalActionKind = "kick" | "header";

export interface AnimalActionPose {
  weight: number;
  upperZ: number;
  headZ: number;
  legLZ: number;
  legRZ: number;
  armLZ: number;
  armRZ: number;
}

export function createAnimalActionPose(): AnimalActionPose {
  return { weight: 0, upperZ: 0, headZ: 0, legLZ: 0, legRZ: 0, armLZ: 0, armRZ: 0 };
}

export interface AnimalCelebrationPose {
  shoulderOutX: number;
  upperZ: number;
  headZ: number;
}

export function createAnimalCelebrationPose(): AnimalCelebrationPose {
  return { shoulderOutX: 0, upperZ: 0, headZ: 0 };
}

/**
 * Cosmetic cheer layered over locomotion: no root, leg, scale or physics channel.
 * X shoulder spread moves hands away from the face in the +X-forward rig.
 * Contact anticipation/recovery owns the whole pose, even at low contact weight.
 */
export function writeAnimalCelebrationPose(
  emote: number, hurt: boolean, sliding: boolean, contactActive: boolean,
  seconds: number, speed: number, wideLimbs: boolean, out: AnimalCelebrationPose,
): boolean {
  out.shoulderOutX = out.upperZ = out.headZ = 0;
  if (emote !== 3 || hurt || sliding || contactActive || !Number.isFinite(seconds) || !Number.isFinite(speed)) return false;
  const moving = Math.min(1, Math.max(0, speed) / 6);
  const pulse = Math.sin(seconds * Math.PI * 2);
  // Paws reach up in a wide V; longer wings/flippers stop just above the shoulder.
  // A moving player keeps a smaller cheer while the normal stride continues.
  out.shoulderOutX = (wideLimbs ? 1.6 + .1 * pulse : 2 + .1 * pulse) * (1 - .25 * moving);
  out.upperZ = .045 * (1 - .5 * moving);
  out.headZ = .075;
  return true;
}

// Time zero is authoritative contact, not input acceptance. The short negative
// window is visible only if the confirmed contact is ahead of the interpolated
// render clock. Late packets enter recovery directly; they never replay a windup.
type Key = readonly [ms: number, weight: number, upperZ: number, headZ: number, legLZ: number, legRZ: number, armLZ: number, armRZ: number];
const KICK: readonly Key[] = [
  [-90, 0, 0, 0, 0, 0, 0, 0],
  [-45, 1, .08, -.04, -.32, .08, .25, -.25],
  [0, 1, -.12, -.06, .95, -.10, -.42, .36],
  [70, 1, -.17, -.04, 1.10, -.12, -.50, .42],
  [185, .95, -.10, 0, .98, -.10, -.35, .30],
  [320, 0, 0, 0, 0, 0, 0, 0],
];
const HEADER: readonly Key[] = [
  [-90, 0, 0, 0, 0, 0, 0, 0],
  [-50, 1, .13, .10, -.10, -.10, -.25, -.25],
  [0, 1, -.20, -.20, .10, .10, -.48, -.48],
  [60, 1, -.24, -.16, .12, .12, -.40, -.40],
  [165, .75, -.06, .04, .03, .03, -.15, -.15],
  [330, 0, 0, 0, 0, 0, 0, 0],
];

export const ANIMAL_ACTION_WINDOW = { anticipationMs: 90, kickRecoveryMs: 320, headerRecoveryMs: 330 } as const;

/**
 * Deterministic, allocation-free sampler. The caller owns `out`; every field is
 * overwritten, including on invalid/stale input, so an old contact cannot stick.
 * Pass renderTimeMs() - actionContactAtMs, using the same clock as entity poses.
 * There is no world displacement or scale channel: these poses do not imply a
 * physics jump. Wings/flippers use the same shoulder pivots as paws.
 */
export function writeAnimalActionPose(kind: AnimalActionKind | undefined, ageMs: number, out: AnimalActionPose): boolean {
  out.weight = out.upperZ = out.headZ = out.legLZ = out.legRZ = out.armLZ = out.armRZ = 0;
  if ((kind !== "kick" && kind !== "header") || !Number.isFinite(ageMs)) return false;
  const keys = kind === "kick" ? KICK : HEADER;
  if (ageMs <= keys[0][0] || ageMs >= keys[keys.length - 1][0]) return false;
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (ageMs > b[0]) continue;
    const a = keys[i - 1];
    const t = (ageMs - a[0]) / (b[0] - a[0]);
    const f = t * t * (3 - 2 * t); // zero velocity at contact/hold/recovery keys
    out.weight = a[1] + (b[1] - a[1]) * f;
    out.upperZ = a[2] + (b[2] - a[2]) * f;
    out.headZ = a[3] + (b[3] - a[3]) * f;
    out.legLZ = a[4] + (b[4] - a[4]) * f;
    out.legRZ = a[5] + (b[5] - a[5]) * f;
    out.armLZ = a[6] + (b[6] - a[6]) * f;
    out.armRZ = a[7] + (b[7] - a[7]) * f;
    return true;
  }
  return false;
}
