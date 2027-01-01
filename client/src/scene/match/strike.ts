/** The last kick that sent the ball flying, for the flash at the boot and the colour of the trail. Picture only. */
export const strike = { atMs: -1e9, team: 0 as 0 | 1, power: 0, x: 0, y: 0, z: 0, turn: 0, /** Off a goalkeeper's gloves, not a boot. */ gloves: false };

/** 0 for a tap or a pass along the floor, 1 for a shot hit with everything. */
export function strikePower(speed: number) {
  const t = Math.max(0, Math.min(1, (speed - 13) / 15));
  return Number.isFinite(t) ? t * t * (3 - 2 * t) : 0;
}

export function noteStrike(atMs: number, team: number, speed: number, x: number, y: number, z: number, gloves = false) {
  strike.gloves = gloves;
  strike.atMs = atMs; strike.team = team === 1 ? 1 : 0; strike.power = strikePower(speed);
  strike.x = x; strike.y = y; strike.z = z; strike.turn = (x * 12.9 + z * 78.2) % 6.283;
}

/** How far into their reaction to a save a bystander is, 0 to 1. Everyone needs a beat to take it in, and nobody reacts in step. */
export function saveMood(sinceMs: number, id: number) {
  const late = sinceMs - 90 - (Math.abs(id) % 4) * 45;
  if (!(late > 0) || late >= 1250) return 0;
  const rise = Math.min(1, late / 170), fall = Math.min(1, (1250 - late) / 260);
  return rise * rise * (3 - 2 * rise) * fall * fall * (3 - 2 * fall);
}
