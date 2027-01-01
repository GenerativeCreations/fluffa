// Local-only super-kick charge tracking for the HUD bar. The server is the
// authority on actual kick power (computed from its own hold timing); this is
// purely for instant visual feedback.

const MAX_CHARGE_MS = 700; // must match server MAX_CHARGE_MS

let start = 0;

// What has been put on the shot being held. `side` is the way it bends as its kicker sees it: -1 a full
// bend to the left, 1 to the right, "auto" round the keeper. scene/curlAim.ts turns it into a number.
export interface Shape { side: number | "auto"; lift: boolean }
const shape: Shape = { side: 0, lift: false };

export function beginCharge(side: Shape["side"] = 0, lift = false): void {
  start = Date.now();
  shape.side = side; shape.lift = lift;
}

export function endCharge(): void {
  start = 0;
  shape.side = 0; shape.lift = false;
}

/** Change what is on the shot being held. Does nothing when there is none. */
export function shapeCharge(change: Partial<Shape>): void { if (start) Object.assign(shape, change); }

/** The shot being held, or null. */
export function heldShape(): Readonly<Shape> | null { return start ? shape : null; }

export function chargeFrac(): number {
  return start ? Math.min(1, (Date.now() - start) / MAX_CHARGE_MS) : 0;
}

// Foul charge (mirrors server MAX_FOUL_CHARGE_MS) — drives the FOUL button meter.
const MAX_FOUL_CHARGE_MS = 650;
let foulStart = 0;

export function beginFoulCharge(): void {
  foulStart = Date.now();
}

export function endFoulCharge(): void {
  foulStart = 0;
}

export function foulChargeFrac(): number {
  return foulStart ? Math.min(1, (Date.now() - foulStart) / MAX_FOUL_CHARGE_MS) : 0;
}

export function resetCharges(): void { endCharge(); foulStart = 0; }
