export interface BallIndicator { x: number; y: number; rot: number }
let current: BallIndicator | null = null;
export function setBallIndicator(value: BallIndicator | null) { current = value; }
export function getBallIndicator() { return current; }
/** The same edge marker for the person's own athlete, when play has moved on without them. */
let mine: BallIndicator | null = null;
export function setMyIndicator(value: BallIndicator | null) { mine = value; }
export function getMyIndicator() { return mine; }
/** NDC from the ACTUAL camera, including follow position, zoom, pitch and ball height. */
export function indicatorForProjection(nx: number, ny: number, width: number, height: number): BallIndicator | null {
  if (![nx, ny, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) return null;
  const dx = nx * width / 2, dy = -ny * height / 2;
  const rx = Math.max(1, width / 2 - 42), ry = Math.max(1, height / 2 - 42);
  const scale = Math.min(rx / Math.abs(dx), ry / Math.abs(dy));
  return { x: width / 2 + dx * scale, y: height / 2 + dy * scale, rot: Math.atan2(dy, dx) * 180 / Math.PI };
}
