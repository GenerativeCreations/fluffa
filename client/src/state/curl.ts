// Where a curled shot goes. The server decides the real one (aimed_shot and curled_shot in
// server/src/lib.rs, `lead` in server/src/curl.rs); this mirrors them so that the line can be drawn
// before the ball is struck, and picks the side for a player who only asked for "a curl".

/** Radians turned per unit travelled at full spin, and the share of the spin each unit rubs off. */
export const BEND = .036, FADE = .012;
const HELP_COS = .9, HELP_RANGE = 48, POST_GAP = 2, GOAL_HALF_Z = 9, MIDDLE = 3, FOOT = 1.7;

export interface ShotFrom { x: number; z: number; facing: number; /** Goal line being attacked; its sign is the direction of play. */ goalX: number }

// The lifted shot, as in server/src/curl.rs and the match step.
const KICK = 48, CHARGE = .85, PACE_COST = .16, LIFT_COST = .05, AT_GOAL = 2.7, LIFT_LEAST = 11, LIFT_MOST = 26, LONGER = .0022;
const LOFT = 15, GRAVITY = 32, AIR_DRAG = .1, TICK = 1 / 25;

/** Direction a straight shot would take, and where it would cross the goal line if it is helped or on target. */
function aimed({ x, z, facing, goalX }: ShotFrom) {
  const ax = Math.cos(facing), az = Math.sin(facing), depth = Math.abs(goalX - x);
  if (depth > HELP_RANGE || ax * goalX <= 0) return { ax, az, depth, crosses: null };
  const crosses = z + az / Math.abs(ax) * depth, inside = GOAL_HALF_Z - POST_GAP;
  if (Math.abs(crosses) <= inside) return { ax, az, depth, crosses };
  const to = Math.sign(crosses) * inside, tx = goalX - x, tz = to - z, n = Math.hypot(tx, tz) || 1;
  if ((tx * ax + tz * az) / n >= HELP_COS) return { ax: tx / n, az: tz / n, depth, crosses: to };
  return { ax, az, depth, crosses };
}

/** Spin that takes the ball outside the keeper and back into the corner being aimed at. */
export function autoSpin(from: ShotFrom, keeperZ: number): number {
  const { crosses } = aimed(from);
  const corner = crosses != null && Math.abs(crosses) > MIDDLE && Math.abs(crosses) <= GOAL_HALF_Z + 4 ? Math.sign(crosses) : keeperZ > 0 ? -1 : 1;
  return -corner * Math.sign(from.goalX);
}

/** Angle the ball has come round from its launch direction after `reach` units as the crow flies from the kicker. */
export function lead(spin: number, reach: number): number {
  let x = FOOT, z = 0, heading = 0;
  for (let i = 0; i < 120; i++) {
    const left = reach - Math.hypot(x, z), step = Math.min(1, left);
    if (left <= .001) break;
    const turn = spin * BEND * step;
    x += Math.cos(heading + turn / 2) * step; z += Math.sin(heading + turn / 2) * step;
    heading += turn; spin *= 1 - FADE * step;
  }
  return Math.atan2(z, x);
}

/** Fill `path` with x,z pairs from the boot to the goal line (or the end of the array). Returns how many points were used. */
export function curlPath(from: ShotFrom, spin: number, path: Float32Array): number {
  const { x, z, goalX } = from;
  let { ax, az } = aimed(from), reach = HELP_RANGE;
  const { depth, crosses } = aimed(from);
  if (crosses != null) {
    let target = crosses;
    if (Math.abs(target) <= MIDDLE) {
      target += (-Math.sign(spin) * Math.sign(goalX) * (GOAL_HALF_Z - POST_GAP) - target) * Math.abs(spin);
      const n = Math.hypot(depth, target - z) || 1;
      ax = (goalX - x) / n; az = (target - z) / n;
    }
    if (Math.abs(target) <= GOAL_HALF_Z) reach = Math.hypot(depth, target - z);
  }
  let heading = Math.atan2(az, ax) - lead(spin, reach), left = spin;
  let px = x + Math.cos(heading) * FOOT, pz = z + Math.sin(heading) * FOOT, count = 0;
  const room = path.length / 2;
  while (count < room) {
    path[count * 2] = px; path[count * 2 + 1] = pz; count++;
    if ((goalX - px) * Math.sign(goalX) <= 0) break;
    const mid = heading + left * BEND / 2;
    heading += left * BEND; left *= 1 - FADE;
    // The last step stops on the line.
    const across = Math.cos(mid) * Math.sign(goalX), gap = Math.abs(goalX - px), step = across > 0 ? Math.min(1, gap / across + .001) : 1;
    px += Math.cos(mid) * step; pz += Math.sin(mid) * step;
  }
  return count;
}

/** Seconds a ball struck at `power` takes to cover some ground through the air. */
const flight = (power: number, ground: number) => -Math.log(Math.max(.05, 1 - AIR_DRAG * Math.max(0, ground) / power)) / AIR_DRAG;

/** How high a lifted shot is after covering `ground` from the boot, for a hold of `charge` (0 to 1). */
export function liftHeight(from: ShotFrom, spin: number, charge: number): (ground: number) => number {
  const power = KICK * (1 + charge * CHARGE) * (1 - PACE_COST * Math.abs(spin)) * (1 - LIFT_COST), { ax, depth, crosses } = aimed(from);
  let rise = LOFT;
  if (crosses != null && Math.abs(crosses) <= GOAL_HALF_Z + .001) {
    const reach = depth / Math.abs(ax) - FOOT, time = Math.max(.05, flight(power, reach * (1 + LONGER * spin * spin * reach)));
    rise = Math.min(LIFT_MOST, Math.max(LIFT_LEAST, AT_GOAL / time + GRAVITY / 2 * (time + TICK)));
  }
  return ground => { const t = flight(power, ground); return Math.max(0, rise * t - GRAVITY / 2 * t * (t + TICK)); };
}
