// Which team-mate a pass would go to right now, and whether the way there is open. The server
// decides the real pass (aimed_pass_target and lane_clearance in server/src/lib.rs); this mirrors
// those rules only so the picture can show the answer before the button is pressed.

export interface PassSpot { id: number; team: number; x: number; z: number; /** Flat out or sent off. */ out: boolean; /** Steered by chat, which never gets a pass but can still block one. */ chat: boolean }

const FRICTION = .55, ARRIVE = 22, SLOWEST = 27, HARDEST = 46, CLOSING = 14 * .55, OPEN = 3.6;

const passPower = (distance: number) => Math.min(HARDEST, Math.max(SLOWEST, ARRIVE + distance * FRICTION));
const passTime = (distance: number, power: number) => -Math.log(Math.max(.05, 1 - distance * FRICTION / power)) / FRICTION;

/** The team-mate the player is pointing at: a near one well off the aim loses to a further one along it. */
export function passTarget(me: PassSpot, facing: number, players: readonly PassSpot[]): PassSpot | null {
  const fx = Math.cos(facing), fz = Math.sin(facing);
  let best: PassSpot | null = null, least = Infinity;
  for (const mate of players) {
    if (mate.team !== me.team || mate.id === me.id || mate.out || mate.chat) continue;
    const dx = mate.x - me.x, dz = mate.z - me.z, d = Math.hypot(dx, dz) || 1;
    const cost = (1 - (dx * fx + dz * fz) / d) * 60 + d * .4;
    if (cost < least || (cost === least && best && mate.id < best.id)) { least = cost; best = mate; }
  }
  return best;
}

/** True when no opponent can reach the ball's path before it has gone by. */
export function laneOpen(me: PassSpot, to: PassSpot, players: readonly PassSpot[]): boolean {
  const length = Math.hypot(to.x - me.x, to.z - me.z);
  if (length < .001) return false;
  const dx = (to.x - me.x) / length, dz = (to.z - me.z) / length, power = passPower(length);
  return players.every(other => {
    if (other.team === me.team || other.out) return true;
    const reach = (other.x - me.x) * dx + (other.z - me.z) * dz;
    if (reach >= length) return true;
    const along = Math.max(0, reach);
    const away = Math.hypot(other.x - me.x - dx * along, other.z - me.z - dz * along);
    return away - CLOSING * Math.max(0, passTime(along, power) - .2) >= OPEN;
  });
}
