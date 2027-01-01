import type { PitchGeometry } from "@/state/pitchGeometry";

interface Point { x: number; y: number; z: number }

/** Ground kept between the lens and the ball, so the athletes fill the picture without crossing it. */
const CLOSE = 15;

/**
 * Where the replay camera stands and looks. It runs along a rail beside the pitch, near enough to
 * see faces, and settles a few strides off the post in time to watch the ball go in.
 */
export function replayShot(pitch: PitchGeometry, ball: Point, side: number): { from: Point; to: Point } {
  // Metres in front of the ball toward the goal, so the shot always comes at the lens.
  const ahead = Math.min(pitch.halfX - 5, ball.x * side + 9);
  return {
    from: { x: side * ahead, y: 2.7, z: Math.min(pitch.halfZ - 2, ball.z + CLOSE) },
    to: { x: ball.x + side * 1.5, y: 1.7 + ball.y * .6, z: ball.z },
  };
}
