import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createFrameCapture } from '../src/scene/stadium/frameCapture';
import FrameCapturePanel, { FrameCaptureResult } from '../src/scene/stadium/FrameCapturePanel';
const renderer = {
  scope: 'test scene', main: { target: 'main', calls: 20, triangles: 1000 },
  offscreen: { target: 'offscreen', calls: 3, triangles: 300 }, passes: [],
  memory: { geometries: 4, textures: 2, programs: 3 },
};

test('duration choice preserves the short initial workflow without claiming full-match coverage', () => {
  const markup = renderToStaticMarkup(createElement(FrameCapturePanel));
  expect(markup).toContain('aria-label="Capture duration"');
  expect(markup).toContain('<option value="short" selected="">30 seconds</option>');
  expect(markup).toContain('<option value="sustained">6 minutes</option>');
  expect(markup).toContain('Start 30s capture');
  expect(markup).not.toContain('Start 6min capture');
  expect(markup).not.toContain('Start full match');
});

test('visible results preserve missing timings, capture context and a terminal stall warning', () => {
  const empty = createFrameCapture(0, { warmupMs: 0 });
  empty.stop(1);
  const emptyMarkup = renderToStaticMarkup(createElement(FrameCaptureResult, { report: empty.read() }));
  expect(emptyMarkup).toContain('0 intervals');
  expect(emptyMarkup).toContain('unavailable / unavailable ms');
  expect(emptyMarkup).toContain('unavailable / unavailable / unavailable');
  expect(emptyMarkup).toContain('not_evaluated');
  expect(emptyMarkup).toContain('10 seconds / 10000 intervals');
  const measured = createFrameCapture(0, { warmupMs: 0, durationMs: 100, context: {
    viewportWidth: 1800, viewportHeight: 1250, devicePixelRatio: .8, buildMode: 'development',
    subscribedPlayersAtStart: 22, subscribedPlayersAtCompletionObserved: 22, teamSizeAtStart: 11, phaseAtStart: 2,
  } });
  measured.add(0, true, renderer);
  measured.add(16, true, renderer);
  measured.add(1500, true, renderer);
  const markup = renderToStaticMarkup(createElement(FrameCaptureResult, { report: measured.read() }));
  expect(markup).toContain('1800 × 1250; DPR 0.8');
  expect(markup).toContain('22 / 22');
  expect(markup).toContain('11v11; phase 2');
  expect(markup).toContain('20 / 20 / 20');
  expect(markup).toContain('1484.00 / 1400.00 ms');
  expect(markup).toContain('Terminal gap exceeds');
  expect(markup).toContain('not a drawn-player count');
});
