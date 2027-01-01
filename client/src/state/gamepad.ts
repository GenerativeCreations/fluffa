// Reading a standard-layout controller. Pure: the component that polls it lives in scene/GamepadControls.
import { create } from "zustand";

/** Button numbers in the browser's standard gamepad layout, named for what they do here unless changed. */
export const PAD = { pass: 0, shoot: 1, slideOrLob: 2, through: 3, switch: 4, dash: 5, foul: 6, sprint: 7, start: 9, camera: 11, up: 12, down: 13, left: 14, right: 15 } as const;

/** The makes of controller whose buttons have different names printed on them. */
export type PadMake = "xbox" | "playstation" | "nintendo";
const LABELS: Record<PadMake, readonly string[]> = {
  xbox: ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "L stick", "R stick"],
  playstation: ["✕", "○", "□", "△", "L1", "R1", "L2", "R2", "Create", "Options", "L3", "R3"],
  nintendo: ["B", "A", "Y", "X", "L", "R", "ZL", "ZR", "−", "+", "L stick", "R stick"],
};
export function padMake(id: string): PadMake {
  if (/054c|playstation|dualshock|dualsense|sony/i.test(id)) return "playstation";
  return /057e|nintendo|joy-?con|switch|^pro controller/i.test(id) ? "nintendo" : "xbox";
}
/** What is printed on a button. Without the standard layout only its number is known. */
export function padLabel(button: number, make: PadMake = "xbox", standard = true): string {
  return (standard && LABELS[make][button]) || `Button ${button + 1}`;
}

const DEAD = .22, FULL = .92;

export interface PadLike { mapping?: string; index?: number; connected?: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }
export interface PadState { x: number; y: number; down: Set<number> }

/** Stick as a direction of up to length 1 (dead in the middle, full before the rim), or the d-pad. */
export function readPad(pad: PadLike): PadState {
  const down = new Set<number>();
  pad.buttons.forEach((button, i) => { if (button.pressed || button.value > .4) down.add(i); });
  let x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
  const length = Math.hypot(x, y);
  if (!(length > DEAD)) { x = 0; y = 0; }
  else { const reach = Math.min(1, (length - DEAD) / (FULL - DEAD)) / length; x *= reach; y *= reach; }
  const dx = Number(down.has(PAD.right)) - Number(down.has(PAD.left)), dy = Number(down.has(PAD.down)) - Number(down.has(PAD.up));
  if (dx || dy) { const n = Math.hypot(dx, dy); x = dx / n; y = dy / n; }
  return { x, y, down };
}

/** The right stick, for the camera. Only the standard layout says which axes those are. */
export function readLook(pad: PadLike): { x: number; y: number } {
  if (pad.mapping !== "standard") return { x: 0, y: 0 };
  const x = pad.axes[2] ?? 0, y = pad.axes[3] ?? 0, length = Math.hypot(x, y);
  if (!(length > DEAD)) return { x: 0, y: 0 };
  const reach = Math.min(1, (length - DEAD) / (1 - DEAD)) / length;
  return { x: x * reach, y: y * reach };
}

/**
 * Which controller to listen to: the one whose button was last pressed. `held` is what each had down a moment ago, so
 * a button stuck down on one never takes over from the one being played. Wheels, headsets and adapters also show up here, often with
 * a stick stuck to one side, so anything without the standard layout has to have a button pressed before it counts.
 */
export function choosePad<P extends PadLike>(pads: readonly (P | null | undefined)[], current: number | null, held: ReadonlyMap<number, ReadonlySet<number>>): P | null {
  const there = pads.filter((pad): pad is P => !!pad?.connected);
  const now = there.find(pad => pad.index === current);
  const pressed = (pad: P) => { const was = held.get(pad.index ?? -1); return !!was && pad.buttons.some((button, i) => button.pressed && !was.has(i)); };
  return there.find(pad => pad !== now && pressed(pad)) ?? now ?? there.find(pad => pad.mapping === "standard") ?? null;
}

export interface Box { left: number; right: number; top: number; bottom: number }
/** The nearest control in the direction pushed, favouring ones straight ahead. -1 when there is none. */
export function nextInDirection(from: Box, boxes: readonly Box[], dx: number, dy: number): number {
  let best = -1, least = Infinity;
  const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1);
  boxes.forEach((box, i) => {
    const ahead = dx ? ((box.left + box.right) - (from.left + from.right)) / 2 * dx : ((box.top + box.bottom) - (from.top + from.bottom)) / 2 * dy;
    if (ahead <= 4) return;
    const near = dx ? gap(from.left, from.right, box.left, box.right) : gap(from.top, from.bottom, box.top, box.bottom);
    const aside = dx ? gap(from.top, from.bottom, box.top, box.bottom) : gap(from.left, from.right, box.left, box.right);
    // Another row's button must not win just because it is level with the edge of this one.
    const overlaps = dx ? box.bottom > from.top && box.top < from.bottom : box.right > from.left && box.left < from.right;
    const cost = near + aside * 2.5 + (overlaps ? 0 : 30) + ahead * .05;
    if (cost < least) { least = cost; best = i; }
  });
  return best;
}

/** `on` is whether a controller was the last thing touched, so the screen can show its buttons. */
export const usePad = create<{ on: boolean; connected: boolean; make: PadMake; standard: boolean }>(() => ({ on: false, connected: false, make: "xbox", standard: true }));

let wanted: ((button: number) => void) | null = null;
/** Hand the next button pressed to `take` instead of to the game. Null stops waiting. */
export function askForButton(take: ((button: number) => void) | null): void { wanted = take; }
export const buttonWanted = () => wanted;
