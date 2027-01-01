// Snapshot interpolation: render 60 to 140 ms in the past, as steady as the connection allows, and lerp between the two
// straddling server snapshots, turning the 25Hz feed into smooth 60fps motion.

import {
  getBuffer,
  hasClock,
  interpolationDelayMs,
  serverClockOffsetMs,
  type Snapshot,
} from "@/state/worldBuffer";
import { replay } from "@/state/replay";

export interface Pose {
  x: number;
  z: number;
  y: number;
  facing: number;
}

export function renderTimeMs(): number {
  return replay.on ? replay.atMs : Date.now() + serverClockOffsetMs() - interpolationDelayMs();
}

/** The latest row at or before the moment on screen: live play or a replay. */
export function shownSnapshot(key: string): Snapshot | undefined {
  const snaps = getBuffer(key);
  if (!snaps || !replay.on) return snaps?.at(-1);
  let i = snaps.length - 1;
  while (i > 0 && snaps[i].t > replay.atMs) i--;
  return snaps[i];
}

/** Shortest-arc angle interpolation (handles the ±π wrap). */
function lerpAngle(a: number, b: number, f: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * f;
}

/** Interpolated pose for an entity ("ball" or "p:<id>"), or null if no data. */
export function sampleEntity(key: string): Pose | null {
  const snaps = getBuffer(key);
  if (!snaps || snaps.length === 0 || !hasClock()) return null;

  const t = renderTimeMs();

  const first = snaps[0];
  if (t <= first.t) return { x: first.x, z: first.z, y: first.y ?? 0, facing: first.facing };

  const last = snaps[snaps.length - 1];
  if (t >= last.t) return { x: last.x, z: last.z, y: last.y ?? 0, facing: last.facing };

  for (let i = snaps.length - 2; i >= 0; i--) {
    const a = snaps[i];
    const b = snaps[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      const f = span > 0 ? (t - a.t) / span : 0;
      return {
        x: a.x + (b.x - a.x) * f,
        z: a.z + (b.z - a.z) * f,
        y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * f,
        facing: lerpAngle(a.facing, b.facing, f),
      };
    }
  }
  return { x: last.x, z: last.z, y: last.y ?? 0, facing: last.facing };
}
