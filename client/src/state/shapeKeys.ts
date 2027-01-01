import type { Shape } from "./charge";

/** A direction key: which way, and which of the two sets of direction keys it belongs to. */
export interface Step { move: readonly [number, number]; set: 0 | 1 }

/** Direction keys come in two sets. One runs; while a shot is held, the other shapes it. */
export class ShapeKeys {
  private runsWith: 0 | 1 = 0;
  /** Shaping keys still down. They must not turn into running when the shot goes and the key repeats. */
  private held = new Set<string>();

  /** What this key press puts on the shot, or null if it is an ordinary key. */
  down(key: string, step: Step | null, shooting: boolean): Partial<Shape> | null {
    if (!step) return null;
    const { move, set } = step;
    if (!shooting) {
      if (this.held.has(key)) return {};
      this.runsWith = set;
      return null;
    }
    if (set === this.runsWith) return null;
    this.held.add(key);
    if (move[0]) return { side: move[0] };
    // Up lifts it. Down thinks better of it all.
    return move[1] < 0 ? { lift: true } : { side: 0, lift: false };
  }

  up(key: string): void { this.held.delete(key); }
}
