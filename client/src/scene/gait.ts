/** Four ways to run, told apart at a glance from the main camera. */
export const GAITS = ["sprinter", "waddler", "high-stepper", "charger"] as const;
const LEGS = [0, 2, 3] as const;

/** Wings and flippers always waddle; everyone else keeps one style for the whole match. Ids can be negative (the referee). */
export function gaitFor(id: number, wideLimbs: boolean): number {
  return wideLimbs ? 1 : LEGS[Math.abs(Math.trunc(id) || 0) % LEGS.length];
}
