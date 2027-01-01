/** Works out what there is to hear from what the ball is seen doing. Pure, so it can be tested without a speaker. */
export type Heard = { kind: "bounce"; strength: number } | null;
export interface BallEar { y: number; falling: number; ms: number }
export const newEar = (): BallEar => ({ y: 0, falling: 0, ms: 0 });

/** A bounce is a fall that turned round near the grass; a ball that merely rolls stays silent. */
export function listenToBall(ear: BallEar, y: number, ms: number): Heard {
  const elapsed = ms - ear.ms, speed = elapsed > 0 && elapsed < 250 ? (y - ear.y) / elapsed * 1000 : 0, fell = ear.falling;
  if (elapsed <= 0) return null;
  ear.y = y; ear.ms = ms; ear.falling = speed < -1 ? Math.max(ear.falling * .9, -speed) : 0;
  return fell > 3 && speed > -1 && y < 1.2 ? { kind: "bounce", strength: Math.min(1, (fell - 3) / 14) } : null;
}

/** How close the ball is to a goal and dead centre: 0 in midfield, 1 on the six-yard line. */
export function danger(x: number, z: number, halfX: number) {
  const ramp = (value: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
  return ramp(Math.abs(x) / halfX, .4, .88) * (1 - ramp(Math.abs(z), 14, 32));
}

/** Where the ball sits in the stereo picture and how loud: the camera looks along -z, tilted by `yaw`. */
export function placeSound(x: number, z: number, focusX: number, focusZ: number, yaw: number) {
  const dx = x - focusX, dz = z - focusZ;
  return { pan: (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / 26, near: 1 - Math.min(1, Math.hypot(dx, dz) / 70) };
}

const SIZES: Record<string, number> = { tiny: .05, normal: .42, lean: .35, tall: .6, stocky: .85 };
export const voiceSize = (build: string) => SIZES[build] ?? .42;
