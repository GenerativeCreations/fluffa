import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { hash, TAU } from "./geometry";
import type { BowlLayout, BowlPath } from "./bowlGeometry";

export const REGIONAL_SEATS_PER_ROW = 96;
export const REGIONAL_FLAG_COUNT = 24;

type CrowdSpec = NonNullable<StadiumSpec["crowd"]>;

export interface RegionalCrowdGeometry {
  geometry: THREE.BufferGeometry;
  count: number;
  triangles: number;
}

export interface GoalPulseTracker {
  sessionKey: string | null;
  previousScore: number;
  armed: boolean;
  lastGoalAt: number;
}

export interface GoalPulseRef {
  current: GoalPulseTracker;
}

export function createGoalPulseTracker(): GoalPulseTracker {
  return { sessionKey: null, previousScore: 0, armed: false, lastGoalAt: -100 };
}

/** Hydration, reconnect, and match switches establish a baseline instead of replaying an old goal. */
export function advanceGoalPulse(
  tracker: GoalPulseTracker,
  sessionKey: string,
  ready: boolean,
  score: number,
  elapsed: number,
) {
  if (!Number.isFinite(score) || !Number.isFinite(elapsed)) throw new RangeError("goal pulse inputs must be finite");
  if (!ready || tracker.sessionKey !== sessionKey) {
    tracker.sessionKey = sessionKey;
    tracker.previousScore = score;
    tracker.armed = ready;
    tracker.lastGoalAt = -100;
    return false;
  }
  if (!tracker.armed) {
    tracker.previousScore = score;
    tracker.armed = true;
    return false;
  }
  const scored = score > tracker.previousScore;
  tracker.previousScore = score;
  if (scored) tracker.lastGoalAt = elapsed;
  return scored;
}

/** A short goal-only celebration envelope; stale or future timestamps stay fully suppressed. */
export function goalCelebrationOpacity(tracker: GoalPulseTracker, elapsed: number, duration = 4) {
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0) {
    throw new RangeError("celebration timing must be finite with a positive duration");
  }
  const age = elapsed - tracker.lastGoalAt;
  if (age < 0 || age >= duration) return 0;
  return Math.min(1, (duration - age) / 0.8);
}

function validateOpenUltras(crowd: CrowdSpec, path: BowlPath) {
  if (path.isOpening && crowd.ultrasEnd === "far") {
    throw new RangeError("Open stadium paths require crowd.ultrasEnd=near; the far end is the view opening");
  }
}

export function regionalSectionColor(
  pattern: CrowdSpec["tifoPattern"],
  section: number,
  tier: number,
  row: number,
  ultras: boolean,
) {
  switch (pattern) {
    case "stripes": return section % 4 === 0 || (ultras && row % 2 === 0);
    case "checker": return (section + tier + row) % 2 === 0;
    case "fern": return (section * 3 + tier + row * 2) % 7 < 2;
    case "wall": return ultras || section % 6 === 0;
  }
}

/** One merged six-triangle animal silhouette per spectator, placed on the shared bowl path. */
export function buildRegionalCrowd(
  crowd: CrowdSpec,
  path: BowlPath,
  layout: BowlLayout,
  away: string,
  furs: readonly string[],
): RegionalCrowdGeometry {
  validateOpenUltras(crowd, path);
  const positions: number[] = [], centers: number[] = [], colors: number[] = [], angles: number[] = [], ultras: number[] = [];
  const palette = furs.length ? furs : ["#8b674b"];
  const quad = [-.55, 0, .55, 0, .55, 1, -.55, 0, .55, 1, -.55, 1];
  const head = [-.48, 1, .48, 1, .48, 1.85, -.48, 1, .48, 1.85, -.48, 1.85];
  const ears = [-.45, 1.8, -.4, 2.3, -.1, 1.8, .1, 1.8, .4, 2.3, .45, 1.8];
  let count = 0;
  for (const tier of layout.tiers) for (const row of tier.rows) for (let seat = 0; seat < REGIONAL_SEATS_PER_ROW; seat++) {
    const fraction = (seat + .5) / REGIONAL_SEATS_PER_ROW;
    const point = path.pointAt(fraction, row.radial);
    const section = Math.floor(seat / 6);
    const isAway = section === 1 || section === 2;
    const isUltras = crowd.ultrasEnd === "far" ? point.z < 0 : point.z > 0;
    const accent = regionalSectionColor(crowd.tifoPattern, section, tier.index, row.row, isUltras);
    const isNeutralBand = !isAway && !isUltras && row.row === layout.rowsPerTier - 1;
    const shirt = new THREE.Color(isAway ? away : isNeutralBand ? palette[(section + tier.index) % palette.length] : accent ? crowd.accent : crowd.home);
    const fur = new THREE.Color(palette[(seat + row.row + tier.index) % palette.length]);
    const size = .85 + hash(seat * 3 + row.row * 17 + tier.index * 101 + 11) * .3;
    for (const [vertices, color] of [[quad, shirt], [head, fur], [ears, fur]] as const) {
      for (let vertex = 0; vertex < vertices.length; vertex += 2) {
        positions.push(vertices[vertex] * size, vertices[vertex + 1] * size, 0);
        centers.push(point.x, row.y + .1, point.z);
        colors.push(color.r, color.g, color.b);
        angles.push(fraction * TAU);
        ultras.push(isUltras ? crowd.bounce ?? 1 : 0);
      }
    }
    count++;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("center", new THREE.Float32BufferAttribute(centers, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("angle", new THREE.Float32BufferAttribute(angles, 1));
  geometry.setAttribute("ultras", new THREE.Float32BufferAttribute(ultras, 1));
  return { geometry, count, triangles: positions.length / 9 };
}

const FLAG_FOLDS = 5;
/** National-color band flags share the same open/closed perimeter as the seats and canopy. */
export function buildRegionalFlags(
  crowd: CrowdSpec,
  path: BowlPath,
  layout: BowlLayout,
): THREE.BufferGeometry | null {
  validateOpenUltras(crowd, path);
  if (!crowd.flagRing) return null;
  const positions: number[] = [], colors: number[] = [], centers: number[] = [], angles: number[] = [];
  const triangle = (coords: readonly number[], color: string, center: readonly number[], angle: number) => {
    const parsed = new THREE.Color(color);
    for (let index = 0; index < coords.length; index += 2) {
      positions.push(coords[index], coords[index + 1], 0);
      colors.push(parsed.r, parsed.g, parsed.b);
      centers.push(...center);
      angles.push(angle);
    }
  };
  for (let flag = 0; flag < REGIONAL_FLAG_COUNT; flag++) {
    const fraction = (flag + .5) / REGIONAL_FLAG_COUNT;
    const point = path.pointAt(fraction, layout.outerRadial + 3);
    const center = [point.x, layout.topY + 6, point.z];
    if (crowd.tifoPattern === "checker") {
      // Supporters' checks: a plain three-band flag could be mistaken for another nation's.
      for (let row = 0; row < 3; row++) for (let fold = 0; fold < FLAG_FOLDS; fold++) {
        const left = fold / FLAG_FOLDS * 3.6, right = (fold + 1) / FLAG_FOLDS * 3.6, low = row * .8, high = low + .8;
        triangle([left, low, right, low, right, high, left, low, right, high, left, high], (row + fold) % 2 ? crowd.accent : crowd.home, center, fraction * TAU);
      }
      continue;
    }
    // Bands butt together instead of overlapping, so distant flags never flicker between layers.
    for (const [low, high, color] of [[0, .85, crowd.home], [.85, 1.55, crowd.accent], [1.55, 2.4, crowd.home]] as const)
      for (let fold = 0; fold < FLAG_FOLDS; fold++) {
        const left = fold / FLAG_FOLDS * 3.6, right = (fold + 1) / FLAG_FOLDS * 3.6;
        triangle([left, low, right, low, right, high, left, low, right, high, left, high], color, center, fraction * TAU);
      }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("center", new THREE.Float32BufferAttribute(centers, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("angle", new THREE.Float32BufferAttribute(angles, 1));
  return geometry;
}
