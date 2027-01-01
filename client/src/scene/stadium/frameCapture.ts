export type RenderPass = { target: 'main' | 'offscreen'; calls: number; triangles: number };
export type RendererMetrics = {
  scope: string; main: RenderPass; offscreen: RenderPass; passes: RenderPass[];
  memory: { geometries: number; textures: number; programs: number };
};
export type FrameCaptureOptions = {
  durationMs?: number; warmupMs?: number; maxSamples?: number; longFrameMs?: number;
  context?: Record<string, string | number | boolean | null>;
};
export const FRAME_CAPTURE_PRESETS = {
  short: { durationMs: 30_000, maxSamples: 10_000 },
  sustained: { durationMs: 360_000, maxSamples: 60_000 },
} as const;

const bounded = (value: number | undefined, fallback: number, min: number, max: number) => {
  const n = value ?? fallback;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Capture option must be between ${min} and ${max}`);
  return n;
};
const percentile = (sorted: number[], fraction: number) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] : null;
const validCounter = (n: number) => Number.isFinite(n) && n >= 0;

/** Browser render-loop intervals, not GPU timings or physical-device certification. */
export function createFrameCapture(now: number, options: FrameCaptureOptions = {}) {
  const durationMs = bounded(options.durationMs, 10_000, 1, 360_000);
  const warmupMs = bounded(options.warmupMs, 1_000, 0, 10_000);
  const maxSamples = bounded(options.maxSamples, 10_000, 1, 60_000);
  if (!Number.isInteger(maxSamples)) throw new Error('maxSamples must be an integer');
  const longFrameMs = bounded(options.longFrameMs, 50, 1, 1_000);
  if (!Number.isFinite(now)) throw new Error('Invalid start timestamp');
  const samplingAt = now + warmupMs;
  const deadline = samplingAt + durationMs;
  const intervals: number[] = [];
  let previous: number | null = null;
  let stoppedAt: number | null = null;
  let reason: string | null = null;
  let hiddenFrames = 0;
  let visibilityInterruptions = 0;
  let invalidTimestamps = 0;
  let invalidRendererSamples = 0;
  const invalidRendererCounters: Record<string, number> = {};
  let firstRenderer: RendererMetrics | null = null;
  let lastRenderer: RendererMetrics | null = null;
  const maxSubmissions = { mainCalls: 0, mainTriangles: 0, offscreenCalls: 0, offscreenTriangles: 0 };
  function stop(at: number, why = 'manual') {
    if (stoppedAt === null) { stoppedAt = Number.isFinite(at) ? Math.max(now, at) : now; reason = why; }
  }
  function pause() { if (stoppedAt === null) { previous = null; visibilityInterruptions++; } }
  function add(at: number, visible: boolean, renderer?: RendererMetrics) {
    if (stoppedAt !== null) return;
    if (!Number.isFinite(at) || at < now || (previous !== null && at <= previous)) { invalidTimestamps++; return; }
    if (at >= deadline) { stop(at, 'duration'); return; }
    if (!visible) { hiddenFrames++; previous = null; return; }
    if (at < samplingAt) return;
    if (renderer) {
      const counters = {
        'main.calls': validCounter(renderer.main.calls), 'main.triangles': validCounter(renderer.main.triangles),
        'offscreen.calls': validCounter(renderer.offscreen.calls), 'offscreen.triangles': validCounter(renderer.offscreen.triangles),
        'memory.geometries': validCounter(renderer.memory.geometries), 'memory.textures': validCounter(renderer.memory.textures),
        'memory.programs': validCounter(renderer.memory.programs),
        'passes.calls': renderer.passes.every(pass => validCounter(pass.calls)),
        'passes.triangles': renderer.passes.every(pass => validCounter(pass.triangles)),
      };
      const invalid = Object.entries(counters).filter(([, valid]) => !valid).map(([name]) => name);
      if (invalid.length) {
        invalidRendererSamples++;
        for (const name of invalid) invalidRendererCounters[name] = (invalidRendererCounters[name] ?? 0) + 1;
      } else {
        // Retain only first/last snapshots; do not alias mutable renderer.info counters.
        const copy = { ...renderer, main: { ...renderer.main }, offscreen: { ...renderer.offscreen }, passes: renderer.passes.map(pass => ({ ...pass })), memory: { ...renderer.memory } };
        firstRenderer ??= copy;
        lastRenderer = copy;
        maxSubmissions.mainCalls = Math.max(maxSubmissions.mainCalls, copy.main.calls);
        maxSubmissions.mainTriangles = Math.max(maxSubmissions.mainTriangles, copy.main.triangles);
        maxSubmissions.offscreenCalls = Math.max(maxSubmissions.offscreenCalls, copy.offscreen.calls);
        maxSubmissions.offscreenTriangles = Math.max(maxSubmissions.offscreenTriangles, copy.offscreen.triangles);
      }
    }
    if (previous !== null) intervals.push(at - previous);
    previous = at;
    if (intervals.length >= maxSamples) stop(at, 'sample_limit');
  }
  function read() {
    const sorted = [...intervals].sort((a, b) => a - b);
    return {
      scope: 'Visible R3F render-loop intervals in this browser; includes browser/CPU scheduling, not isolated GPU time. Emulation is not physical-device evidence.',
      status: stoppedAt === null ? 'collecting' : 'complete', stopReason: reason,
      options: { durationMs, warmupMs, maxSamples, longFrameMs }, context: { ...options.context },
      startedAtMonotonicMs: now, stoppedAtMonotonicMs: stoppedAt,
      durationOverrunMs: stoppedAt === null ? null : Math.max(0, stoppedAt - deadline),
      terminalGap: stoppedAt !== null && previous !== null ? {
        ms: Math.max(0, stoppedAt - previous), aboveLongFrameThreshold: stoppedAt - previous > longFrameMs,
        scope: 'Time since last observed visible frame until stop; incomplete interval excluded from percentiles. Inspect it for a stall at the end of capture.',
      } : null,
      samples: intervals.length, hiddenFrames, visibilityInterruptions, invalidTimestamps,
      intervalsMs: { p50: percentile(sorted, .5), p95: percentile(sorted, .95), max: sorted.at(-1) ?? null, mean: sorted.length ? sorted.reduce((sum, n) => sum + n, 0) / sorted.length : null },
      longFrames: sorted.filter(ms => ms > longFrameMs).length,
      longFrameDefinition: `Interval strictly greater than ${longFrameMs}ms; diagnostic threshold, not an acceptance target.`,
      renderer: { first: firstRenderer, last: lastRenderer, maxSubmissions: firstRenderer ? { ...maxSubmissions } : null, invalidSamples: invalidRendererSamples, invalidCounters: { ...invalidRendererCounters }, invalidPolicy: 'Non-finite or negative counters invalidate the entire renderer snapshot; frame intervals remain collected. Only valid snapshots contribute maxima.' },
      acceptance: 'not_evaluated',
    };
  }
  return { add, pause, stop, read, deadline };
}

export type FrameCapture = ReturnType<typeof createFrameCapture>;
