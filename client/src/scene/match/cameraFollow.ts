import type { PitchGeometry } from "@/state/pitchGeometry";

interface Ground { x: number; z: number }
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Ground the frame shows either side of its centre before the camera has to pull back. */
const COMFORT = 21;
/** How far toward the lens the ball may sit from the centre of the picture. */
const NEAR_ROOM = 9;

/**
 * Ball-led framing, as on television. The camera leans toward your own athlete and, when the
 * two are far apart, `pull` widens the shot so both stay in frame. `lead` looks ahead of a struck
 * ball, so the goal and its keeper are in the picture before the shot arrives.
 */
export function followTarget(pitch: PitchGeometry, me: Ground | null, ball: Ground | null, scale = 1, lead = 0): Ground & { pull: number } {
  const focus = ball ?? me ?? { x: 0, z: 0 };
  let x = focus.x + (ball ? lead : 0), z = focus.z, pull = 1;
  if (me && ball) {
    const dx = me.x - ball.x, dz = me.z - ball.z, reach = COMFORT * scale;
    pull = Math.min(1.45, Math.max(1, Math.abs(dx) / (2 * reach), Math.abs(dz) / (1.7 * reach)));
    x = ball.x + clamp(dx * .42, reach * pull * .7) + lead;
    z = ball.z + clamp(dz * .42, reach * pull * .8);
    // The map and the key guide own the bottom of the picture, so the ball is never left down there.
    z = Math.max(z, ball.z - NEAR_ROOM * scale * pull);
  }
  // Stop short of the byline and touchline so the frame stays full of pitch, not concourse. The far
  // line gets less of a margin: play along it would otherwise sit at the top of an empty lawn.
  return { x: clamp(x, Math.max(0, pitch.halfX - 8 * scale)), z: Math.max(-Math.max(0, pitch.halfZ - 7 * scale), Math.min(Math.max(0, pitch.halfZ - NEAR_ROOM * scale), z)), pull };
}

/** Radius around the camera kept free of bystanders during the goal close-up; 0 otherwise. */
export const lensClearance = { current: 0 };

/** The goal close-up's stage: who it is built around and which way the lens looks. Picture only, never simulation. */
export const goalStage = { on: false, /** The trophy lift at full time, instead of a goal. */ final: false, x: 0, z: 0, yaw: 0, limitX: 0, limitZ: 0,
  /** How tall the scorer stands against the tallest athletes, written by the scorer, so a tiny owl fills the frame like a deer. */ size: 1,
  /** Lens distance at the end of the swoop. */ reach: 15.3 };
/** Hip-to-head height of the tallest athletes; the goal close-up frames everyone against it. */
const TALLEST = 4.2;
export function frameScorer(height: number) { goalStage.size = height / TALLEST; }
/** Where athletes who ran in to celebrate are drawn, so their shade follows them. */
export const stagedAt = new Map<string, Ground>();
/** Athletes and officials stepped out of a close-up, whose shade must go with them. */
export const offstage = new Set<string>();
/**
 * Places around the scorer by shirt number: sideways and away from the lens. Each has a sight line of its
 * own (side / (lens distance + back)), and those on the left stand back so their boots clear the
 * banner. Nobody stands behind anybody, the banner or the hero.
 */
const HUDDLE: readonly (readonly [side: number, back: number])[] = [
  [-13.4, 9.5], [4.2, 3.8], [-7.2, 8.6], [-10.8, 11.6], [-3, 10.4], [7.8, 6.4], [4, 12], [-1.7, 9], [12.2, 13], [-10.4, 14], [-16, 13],
];
/** The trophy photograph: a shallow arc either side of the step, nobody behind the captain or the raised bowl. */
const PARADE: readonly (readonly [side: number, back: number])[] = [
  [8.2, 4.8], [-4.1, 2.8], [4.9, 2.4], [-5.4, 6.4], [-7, 3.2], [-2.8, 6.2], [6.9, 7.8], [-7.6, 4.8], [8.9, 7], [-8, 8.4], [-10, 6.4],
];
export function huddleSpot(num: number, from: Ground, out: Ground) {
  const sin = Math.sin(goalStage.yaw), cos = Math.cos(goalStage.yaw), dx = from.x - goalStage.x, dz = from.z - goalStage.z;
  const places = goalStage.final ? PARADE : HUDDLE;
  let [side, back] = places[Math.abs(Math.trunc(num) - 1) % places.length];
  // Anyone on the lens side goes round the scorer first instead of crossing the picture.
  const across = dx * cos - dz * sin, behind = -(dx * sin + dz * cos);
  if (!goalStage.final && behind < 1.4 && (across * side < 0 || behind < 0)) { side = (across < 0 ? -1 : 1) * Math.max(4.8, Math.min(8, Math.abs(across))); back = 2.4; }
  // Marks are laid out for the widest framing and close up with the lens.
  if (!goalStage.final) side *= (goalStage.reach + back) / (15.3 + back);
  out.x = clamp(goalStage.x + side * cos - back * sin, goalStage.limitX);
  out.z = clamp(goalStage.z - side * sin - back * cos, goalStage.limitZ);
  return out;
}

/** Warmth of the picture grade: 1 golden evening, 0 neutral, -1 cold floodlight. Written by the light rig. */
export const lightGrade = { warmth: 0 };

/** Background blur behind a posed subject: distance in focus and strength, 0 for a sharp picture. */
export const lensBlur = { focus: 20, strength: 0, /** How far the stand steps back behind open play, 0 to 1. */ hush: 0 };

/** True while an athlete runs behind the small map at the bottom of the picture. */
export const mapCover = { on: false };
