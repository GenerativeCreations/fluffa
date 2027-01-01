import { describe, expect, test } from 'bun:test';
import { createFrameCapture, FRAME_CAPTURE_PRESETS, type RendererMetrics } from '../client/src/scene/stadium/frameCapture';
import { developerViewFlags, developerViewForHref, diagnosticBuildEnabled, rendererInstrumentationEnabled } from '../client/src/state/developerView';

const renderer: RendererMetrics = {
  scope: 'test scene', main: { target: 'main', calls: 20, triangles: 1000 },
  offscreen: { target: 'offscreen', calls: 3, triangles: 300 }, passes: [],
  memory: { geometries: 4, textures: 2, programs: 3 },
};

describe('bounded browser render-loop capture', () => {
  test('diagnostics require exact development opt-ins and fail closed for other builds', () => {
    expect(developerViewFlags('?match=0&perf=1&hud=0', 'development')).toEqual({ performancePanel: true, hideHud: true });
    for (const build of ['production', 'test', undefined]) {
      expect(developerViewFlags('?perf=1&hud=0', build)).toEqual({ performancePanel: false, hideHud: false });
    }
    for (const query of ['', '?perf=true&hud=false', '?perf=1&perf=0&hud=0&hud=1']) {
      expect(developerViewFlags(query, 'development')).toEqual({ performancePanel: false, hideHud: false });
    }
    expect(developerViewFlags('?perf=1&hud=0&match=18446744073709551615', 'development').performancePanel).toBe(true);
  });

  test('warmup and initial baseline do not create fake samples; percentiles use nearest rank', () => {
    const capture = createFrameCapture(0, { warmupMs: 100, durationMs: 1000, longFrameMs: 50 });
    capture.add(50, true);
    capture.add(100, true, renderer);
    for (const at of [110, 130, 160, 200, 250, 310, 380, 460, 550, 650]) capture.add(at, true, renderer);
    capture.stop(650);
    expect(capture.read()).toMatchObject({ samples: 10, longFrames: 5, intervalsMs: { p50: 50, p95: 100, max: 100, mean: 55 }, acceptance: 'not_evaluated' });
    expect(capture.read().renderer.first?.main.calls).toBe(20);
  });

  test('background gaps and warmup are excluded while genuine visible stalls are counted', () => {
    const capture = createFrameCapture(0, { warmupMs: 0 });
    capture.add(0, true);
    capture.add(16, true);
    capture.pause(); // visibilitychange fires even when hidden tabs stop rendering entirely
    capture.add(3000, true);
    capture.add(3016, true);
    capture.add(3100, true);
    expect(capture.read()).toMatchObject({ samples: 3, visibilityInterruptions: 1, longFrames: 1, intervalsMs: { max: 84 } });
    capture.add(3200, false);
    capture.add(6000, true);
    expect(capture.read().samples).toBe(3);
    expect(capture.read().hiddenFrames).toBe(1);
  });

  test('sample and time limits stop memory growth and preserve empty intervals truthfully', () => {
    const limited = createFrameCapture(0, { maxSamples: 2, warmupMs: 0 });
    for (let at = 0; at < 10000; at += 10) limited.add(at, true);
    expect(limited.read()).toMatchObject({ samples: 2, status: 'complete', stopReason: 'sample_limit', stoppedAtMonotonicMs: 20 });
    const timed = createFrameCapture(100, { durationMs: 100, warmupMs: 50 });
    timed.add(150, true);
    timed.add(250, true);
    expect(timed.read()).toMatchObject({ samples: 0, stopReason: 'duration', intervalsMs: { p50: null, p95: null, mean: null } });
  });

  test('six-minute preset covers 120 Hz until duration while high refresh stops truthfully at its sample cap', () => {
    const sustained = createFrameCapture(0, { ...FRAME_CAPTURE_PRESETS.sustained, warmupMs: 1000 });
    for (let frame = 0; frame < 43_200; frame++) sustained.add(1000 + frame * 1000 / 120, true);
    sustained.add(361_000, true);
    const report = sustained.read();
    expect(report.stopReason).toBe('duration');
    expect(report.samples).toBeGreaterThan(43_000);
    expect(report.intervalsMs.p95).toBeCloseTo(1000 / 120, 5);
    expect(report.options.maxSamples).toBe(60_000);

    const fast = createFrameCapture(0, { ...FRAME_CAPTURE_PRESETS.sustained, warmupMs: 0 });
    for (let at = 0; at <= 360_000; at += 4) fast.add(at, true);
    expect(fast.read()).toMatchObject({ stopReason: 'sample_limit', samples: 60_000, stoppedAtMonotonicMs: 240_000 });
    expect(fast.read().acceptance).toBe('not_evaluated');
  });

  test('extended capture excludes a hidden gap and exposes a terminal stall without changing the short default', () => {
    const capture = createFrameCapture(0, { ...FRAME_CAPTURE_PRESETS.sustained, warmupMs: 0 });
    capture.add(0, true);
    capture.add(16, true);
    capture.pause();
    capture.add(120_000, false);
    capture.add(180_000, true);
    capture.add(180_016, true);
    capture.add(359_900, true);
    capture.add(360_500, true);
    expect(capture.read()).toMatchObject({ stopReason: 'duration', samples: 3, hiddenFrames: 1,
      visibilityInterruptions: 1, durationOverrunMs: 500, terminalGap: { ms: 600, aboveLongFrameThreshold: true },
      intervalsMs: { max: 179_884 } });
    const short = createFrameCapture(0, FRAME_CAPTURE_PRESETS.short);
    expect(short.read().options).toMatchObject({ durationMs: 30_000, warmupMs: 1000, maxSamples: 10_000 });
    expect(createFrameCapture(0).read().options).toMatchObject({ durationMs: 10_000, maxSamples: 10_000 });
  });

  test('manual/unmount stopping is idempotent and renderer snapshots do not alias live objects', () => {
    const capture = createFrameCapture(0, { warmupMs: 0, context: { deviceEvidence: 'browser emulation', sourceCommit: 'abc' } });
    const live = structuredClone(renderer);
    capture.add(0, true, live);
    live.main.calls = 99;
    capture.add(16, true, live);
    live.main.calls = 123;
    capture.stop(20, 'unmounted');
    capture.stop(30);
    expect(capture.read()).toMatchObject({ stopReason: 'unmounted', stoppedAtMonotonicMs: 20, context: { deviceEvidence: 'browser emulation' }, renderer: { first: { main: { calls: 20 } }, last: { main: { calls: 99 } }, maxSubmissions: { mainCalls: 99 } } });
  });

  test('a stall crossing the deadline is exposed as an incomplete terminal interval and overrun', () => {
    const capture = createFrameCapture(0, { durationMs: 100, warmupMs: 0 });
    capture.add(0, true);
    capture.add(16, true);
    capture.add(1500, true);
    expect(capture.read()).toMatchObject({ samples: 1, durationOverrunMs: 1400, terminalGap: { ms: 1484, aboveLongFrameThreshold: true }, intervalsMs: { p95: 16 } });
  });

  test('nonfinite and negative renderer counters are flagged rather than serialized silently as null', () => {
    const capture = createFrameCapture(0, { warmupMs: 0 });
    capture.add(0, true, renderer);
    const invalid = structuredClone(renderer);
    invalid.main.calls = Infinity;
    invalid.offscreen.triangles = NaN;
    invalid.memory.textures = -1;
    invalid.passes = [{ target: 'main', calls: NaN, triangles: Infinity }];
    capture.add(16, true, invalid);
    capture.add(32, true, invalid);
    const report = JSON.parse(JSON.stringify(capture.read()));
    expect(report).toMatchObject({ samples: 2, renderer: {
      invalidSamples: 2, invalidCounters: { 'main.calls': 2, 'offscreen.triangles': 2, 'memory.textures': 2, 'passes.calls': 2, 'passes.triangles': 2 },
      first: { main: { calls: 20 } }, last: { main: { calls: 20 } }, maxSubmissions: { mainCalls: 20, offscreenTriangles: 300 },
    } });
    const onlyInvalid = createFrameCapture(0, { warmupMs: 0 });
    onlyInvalid.add(0, true, invalid);
    expect(onlyInvalid.read().renderer).toMatchObject({ first: null, last: null, maxSubmissions: null, invalidSamples: 1 });
  });

  test('rejects invalid or unbounded options and ignores duplicate/regressive timestamps', () => {
    for (const options of [{ durationMs: Infinity }, { durationMs: 360001 }, { warmupMs: -1 }, { maxSamples: 60001 }, { maxSamples: 2.5 }, { longFrameMs: NaN }]) expect(() => createFrameCapture(0, options)).toThrow();
    const capture = createFrameCapture(10, { warmupMs: 0 });
    for (const at of [NaN, 9, 10, 10, 8, 20]) capture.add(at, true);
    expect(capture.read()).toMatchObject({ samples: 1, invalidTimestamps: 4, intervalsMs: { p50: 10 } });
  });
});


test('production diagnostics require both exact build opt-ins and an actual loopback page', () => {
  const on = { productionCapture: '1', insecureLoopbackTest: '1' };
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
    expect(developerViewFlags('?perf=1&hud=0', 'production', { ...on, hostname })).toEqual({ performancePanel: true, hideHud: true });
  }
  for (const hostname of [undefined, '', 'localhost.example.com', '127.0.0.1.example.com', 'localhost.', '192.168.1.2', '::1', '127.1', 'LOCALHOST', '127.0.0.1:47049', 'evil@127.0.0.1']) {
    expect(developerViewFlags('?perf=1&hud=0', 'production', { ...on, hostname })).toEqual({ performancePanel: false, hideHud: false });
  }
  for (const policy of [{}, { productionCapture: '1' }, { insecureLoopbackTest: '1' },
    { productionCapture: 'true', insecureLoopbackTest: '1' }, { productionCapture: '1', insecureLoopbackTest: ' 1' }]) {
    expect(developerViewFlags('?perf=1&hud=0', 'production', { ...policy, hostname: '127.0.0.1' })).toEqual({ performancePanel: false, hideHud: false });
    expect(diagnosticBuildEnabled('production', policy)).toBe(false);
  }
  expect(developerViewFlags('?perf=1&perf=1&hud=0&hud=0', 'production', { ...on, hostname: '127.0.0.1' })).toEqual({ performancePanel: false, hideHud: false });
  expect(developerViewFlags('?perf=0&hud=1', 'production', { ...on, hostname: '127.0.0.1' })).toEqual({ performancePanel: false, hideHud: false });
  expect(developerViewForHref('http://127.0.0.1:47049/?perf=1&hud=0', 'production', on)).toEqual({ performancePanel: true, hideHud: true });
  for (const href of ['', 'not a URL', 'javascript:alert(1)', 'file:///tmp/local?perf=1',
    'http://127.0.0.1.example.com/?perf=1&hud=0',
    'https://example.com/?perf=1&hud=0']) {
    expect(developerViewForHref(href, 'production', on)).toEqual({ performancePanel: false, hideHud: false });
  }
  const credentialUrl = new URL('http://127.0.0.1/?perf=1&hud=0');
  credentialUrl.username = 'dummy-fixture';
  credentialUrl.password = 'dummy';
  expect(developerViewForHref(credentialUrl.href, 'production', on)).toEqual({ performancePanel: false, hideHud: false });
  // The server snapshot and initial hydration both stay ordinary, then the
  // location store supplies the real browser URL after hydration.
  expect(developerViewForHref('', 'development', on)).toEqual({ performancePanel: false, hideHud: false });
  expect(developerViewForHref('', 'production', on)).toEqual({ performancePanel: false, hideHud: false });
  expect(developerViewFlags('?hud=0', 'production', { ...on, hostname: '127.0.0.1' })).toEqual({ performancePanel: false, hideHud: true });
});


test('development scene and lab metrics remain available without a perf panel query', () => {
  const local = 'http://127.0.0.1:47049';
  const on = { productionCapture: '1', insecureLoopbackTest: '1' };
  for (const path of ['/?match=0', '/art-lab?animal=capybara', '/stadium-lab?stadium=1']) {
    expect(rendererInstrumentationEnabled(local + path, 'development')).toBe(true);
    expect(developerViewForHref(local + path, 'development').performancePanel).toBe(false);
    expect(rendererInstrumentationEnabled(local + path, 'production', on)).toBe(false);
  }
  expect(rendererInstrumentationEnabled(local + '/?perf=1', 'production', on)).toBe(true);
  expect(rendererInstrumentationEnabled(local + '/?perf=1', 'production')).toBe(false);
  expect(rendererInstrumentationEnabled('https://example.com/?perf=1', 'production', on)).toBe(false);
  expect(rendererInstrumentationEnabled(local + '/?perf=1&perf=1', 'production', on)).toBe(false);
  expect(rendererInstrumentationEnabled(local + '/?perf=1', 'test', on)).toBe(false);
});
