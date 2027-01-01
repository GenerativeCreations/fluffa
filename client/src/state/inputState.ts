// Pure shared intent state. Keyboard/touch updates cannot erase each other's held direction.
export type InputSource = "keyboard" | "touch" | "gamepad";
export interface Movement { x: number; z: number; sprint: boolean }
export class InputState {
  private held: Partial<Record<InputSource, Movement>> = {};
  charging = false;
  fouling = false;
  private kickHold = 0;
  private foulHold = 0;
  set(source: InputSource, movement: Movement) { this.held[source] = movement; return this.movement(); }
  movement(): Movement {
    let x = 0, z = 0, sprint = false;
    for (const value of Object.values(this.held)) { x += value.x; z += value.z; sprint ||= value.sprint; }
    const length = Math.max(1, Math.hypot(x, z));
    return { x: x / length, z: z / length, sprint };
  }
  active() { const m = this.movement(); return m.x !== 0 || m.z !== 0 || m.sprint || this.charging || this.fouling; }
  beginKickHold() { this.charging = true; return ++this.kickHold; }
  beginFoulHold() { this.fouling = true; return ++this.foulHold; }
  endKickHold() { const held = this.charging; this.charging = false; this.kickHold++; return held; }
  endFoulHold() { const held = this.fouling; this.fouling = false; this.foulHold++; return held; }
  rejectKickHold(ticket: number) {
    if (!this.charging || ticket !== this.kickHold) return false;
    this.charging = false;
    return true;
  }
  rejectFoulHold(ticket: number) {
    if (!this.fouling || ticket !== this.foulHold) return false;
    this.fouling = false;
    return true;
  }
  reset() { this.held = {}; this.endKickHold(); this.endFoulHold(); }
}

/** Screen-right/down into the camera's horizontal ground basis. */
export function screenToGround(x: number, y: number, yaw: number) {
  return { x: x * Math.cos(yaw) + y * Math.sin(yaw), z: -x * Math.sin(yaw) + y * Math.cos(yaw) };
}
