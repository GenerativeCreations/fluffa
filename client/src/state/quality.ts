// Rendering tier. Phones and slow machines keep the same art with cheaper effects;
// a running match steps down automatically when frames stay slow.

export type Quality = "high" | "medium" | "low";
const ORDER: readonly Quality[] = ["low", "medium", "high"];
const KEY = "fluffa-quality";

export interface QualitySettings { shadowMap: number; post: boolean; samples: number; maxDpr: number; crowd: number }
export const QUALITY: Readonly<Record<Quality, QualitySettings>> = {
  high: { shadowMap: 2048, post: true, samples: 4, maxDpr: 2, crowd: 1 },
  medium: { shadowMap: 1024, post: true, samples: 2, maxDpr: 1.5, crowd: .7 },
  low: { shadowMap: 1024, post: false, samples: 0, maxDpr: 1.25, crowd: .45 },
};

export function parseQuality(value: string | null | undefined): Quality | null {
  return ORDER.includes(value as Quality) ? value as Quality : null;
}

export function lowerQuality(value: Quality): Quality {
  return ORDER[Math.max(0, ORDER.indexOf(value) - 1)];
}

/** Conservative first guess; the frame monitor corrects it downward during play. */
export function guessQuality(device: { coarsePointer: boolean; cores: number; memoryGb?: number }): Quality {
  if (device.coarsePointer) return device.cores >= 8 && (device.memoryGb ?? 4) >= 6 ? "medium" : "low";
  return device.cores >= 6 ? "high" : "medium";
}

let current: Quality | null = null;
let pinned = false;
const listeners = new Set<() => void>();

function initial(): Quality {
  const query = parseQuality(new URLSearchParams(window.location.search).get("quality"));
  if (query) { pinned = true; return query; }
  if (drawsWithoutGraphicsCard()) return "low";
  try {
    const saved = parseQuality(window.localStorage.getItem(KEY));
    if (saved) return saved;
  } catch {}
  const nav = navigator as Navigator & { deviceMemory?: number };
  return guessQuality({ coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false, cores: nav.hardwareConcurrency ?? 4, memoryGb: nav.deviceMemory });
}

export function getQuality(): Quality {
  if (typeof window === "undefined") return "high";
  return current ??= initial();
}

export function setQuality(value: Quality, options: { persist?: boolean } = {}) {
  if (getQuality() === value) return;
  current = value;
  if (options.persist) try { window.localStorage.setItem(KEY, value); } catch {}
  listeners.forEach(listener => listener());
}

/** Step down once unless the tier was pinned in the URL. */
export function reportSlowFrames() {
  if (!pinned) setQuality(lowerQuality(getQuality()));
}

export function subscribeQuality(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Drivers that draw on the processor; everything runs, but only the lightest tier stays usable. */
export function isSoftwareRenderer(name: string) {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
/** Asked on a throwaway canvas, because the match canvas and its heavier shaders are built for the answer. */
function drawsWithoutGraphicsCard() {
  const context = document.createElement("canvas").getContext("webgl2");
  if (!context) return false;
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const name = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER));
  context.getExtension("WEBGL_lose_context")?.loseContext();
  return isSoftwareRenderer(name);
}

const STALLED_FRAMES = 8;

export class SlowFrameMonitor {
  private elapsed = 0;
  private frames = 0;
  private stalls = 0;
  /** Returns true when a full window averaged below the target frame rate. */
  sample(dt: number, windowSeconds = 4, targetFps = 40): boolean {
    // Background tabs and one-off shader compiles are not evidence of a slow device, but a long
    // unbroken run of such frames is: a machine without a usable GPU never draws a fast one.
    if (!(dt > 0)) return false;
    if (dt > .25) {
      if (++this.stalls < STALLED_FRAMES) return false;
      this.stalls = 0;
      return true;
    }
    this.stalls = 0;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < windowSeconds) return false;
    const slow = this.frames / this.elapsed < targetFps;
    this.elapsed = 0;
    this.frames = 0;
    return slow;
  }
}
