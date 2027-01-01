import type { PitchGeometry } from "@/state/pitchGeometry";
import type { StadiumSpec } from "@/state/stadiums";
import { BOWL } from "./geometry";

/** Concourse between the touchline and the front row. */
const MARGIN = { x: 16, z: 13 };

/** Bowls are authored for one size; draw every format's stands close around its own pitch. */
export function stadiumFit(pitch: PitchGeometry): [number, number, number] {
  const x = (pitch.halfX + MARGIN.x) / BOWL.x, z = (pitch.halfZ + MARGIN.z) / BOWL.z;
  return [x, (x + z) / 2, z];
}

/** Haze distances were authored for a camera about 300 units further out. */
export function matchFog(spec: StadiumSpec): [near: number, far: number] {
  return [Math.max(120, spec.sky.fogNear - 380), Math.max(360, spec.sky.fogFar - 420)];
}
