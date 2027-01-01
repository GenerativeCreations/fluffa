import type { PitchGeometry } from "./pitchGeometry";

/** World-space pitch bounds for follow limits and future whole-format camera framing. */
export function pitchFramingBounds(pitch: PitchGeometry) {
  return { minX: -pitch.halfX, maxX: pitch.halfX, minZ: -pitch.halfZ, maxZ: pitch.halfZ,
    width: pitch.halfX * 2, depth: pitch.halfZ * 2 };
}
export function clampPitchFollow(pitch: PitchGeometry, x: number, z: number) {
  const bounds = pitchFramingBounds(pitch);
  return {x: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, z))};
}
