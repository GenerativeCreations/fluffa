import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCommitProbeRegistry, createReactCommitCapture, requiredCommitProbeIds } from '../src/state/reactCommitCapture';

const observation = { phase: 2, players: 22, matchId: '0' };
test('registered quiet probes stay explicitly zero; warmup is excluded and actual commits are counted', () => {
  const c = createReactCommitCapture(0, 30_000, { registeredCommitProbesAtStart: ['Players', 'Arena', 'Clock', 'Animal:42'] });
  c.commit('Players', 500);
  c.commit('Clock', 1000); c.commit('Clock', 1250);
  c.commit('Animal:42', 1500);
  c.poll(2000);
  const result = c.read();
  assert.equal(result.counts.Players.visible, 0);
  assert.equal(result.counts.Arena.lastMs, null);
  assert.equal(result.counts.Clock.visible, 2);
  assert.equal(result.counts['Animal:42'].visible, 1);
  assert.equal(result.total, 3);
  assert.match(result.metric, /not root commits or render attempts/);
});
test('equal-value array churn remains separate from legitimate per-player slide/card changes', () => {
  const c = createReactCommitCapture(0, 30_000, {});
  c.metadata(1100, [], observation, ['team0Animals', 'team1Animals']);
  assert.equal(c.read().metadataStable, true);
  assert.deepEqual(c.read().referenceOnlyArrayUpdates, { team0Animals: 1, team1Animals: 1 });
  c.metadata(1200, ['roster'], observation, [], [{ id: 42, fields: ['slideUntilMs', 'yellow'] }]);
  assert.equal(c.read().metadataStable, false);
  assert.deepEqual(c.read().annotations[0].playerChanges, [{ id: 42, fields: ['slideUntilMs', 'yellow'] }]);
});
test('visibility and long observation gaps remain visible in a delayed terminal result', () => {
  const c = createReactCommitCapture(0, 30_000, {});
  c.poll(1000); c.visibility(1100, false); c.commit('Players', 1200);
  c.visibility(1500, true); c.commit('Players', 1600); c.poll(35_000);
  const r = c.read();
  assert.equal(r.counts.Players.visible, 1); assert.equal(r.counts.Players.hidden, 1);
  assert.equal(r.hiddenTransitions, 1);
  assert.equal(r.hiddenDurationMs, 400);
  assert.equal(r.observationGap, true);
  assert.equal(r.stopReason, 'duration');
  assert.equal(r.durationOverrunMs, 4000);
  assert.equal(r.acceptance, 'not_evaluated');
});
test('six-minute bounded capture reaches duration; annotation overflow cannot be called stable metadata', () => {
  const c = createReactCommitCapture(0, 360_000, {});
  for (let i = 0; i < 257; i++) c.metadata(1000 + i, ['phase'], observation);
  for (let at = 1000; at <= 361_000; at += 1000) c.poll(at);
  const r = c.read();
  assert.equal(r.status, 'complete'); assert.equal(r.stopReason, 'duration');
  assert.equal(r.annotations.length, 256); assert.equal(r.annotationsDropped, 1);
  assert.equal(r.metadataStable, false); assert.equal(r.maxPollGapMs, 1000);
});
test('unknown probes and excess component generations stop rather than growing or throwing into gameplay', () => {
  const invalid = createReactCommitCapture(0, 30_000, {}); invalid.commit('Unreviewed', 1001);
  assert.equal(invalid.read().stopReason, 'invalid_probe_id');
  const capped = createReactCommitCapture(0, 30_000, {});
  for (let id = 0; id < 65; id++) capped.commit(`Animal:${id}`, 1001);
  assert.equal(capped.read().stopReason, 'component_limit');
  assert.equal(Object.keys(capped.read().counts).length, 64);
});

test('required scene coverage includes Clock and rejects missing instrumentation at startup', () => {
  const required = requiredCommitProbeIds(Array.from({ length: 22 }, (_, id) => id));
  const registry = createCommitProbeRegistry(() => assert.fail('No unmount expected'));
  for (const id of required.filter(id => id !== 'Clock')) registry.mount(id);
  assert.equal(registry.hasAll(required), false);
  assert.throws(() => createReactCommitCapture(0, 30_000, {
    registeredCommitProbesAtStart: registry.ids(), requiredCommitProbesAtStart: required,
  }), /Required probe is not registered/);
  registry.mount('Clock');
  assert.equal(registry.hasAll(required), true);
});

test('transient unmount and remount between polls permanently invalidates seeded quiet counts', () => {
  let at = 0;
  let capture: ReturnType<typeof createReactCommitCapture> | null = null;
  const registry = createCommitProbeRegistry(id => capture?.coverageLost(id, at));
  const required = requiredCommitProbeIds([42]);
  const disposers = new Map(required.map(id => [id, registry.mount(id)]));
  capture = createReactCommitCapture(0, 30_000, {
    registeredCommitProbesAtStart: registry.ids(), requiredCommitProbesAtStart: required,
  });
  capture.poll(1000);
  at = 1100; disposers.get('Animal:42')!();
  registry.mount('Animal:42');
  assert.equal(registry.hasAll(required), true);
  capture.poll(1250); capture.commit('Animal:42', 1300); capture.stop(1400, 'manual');
  const result = capture.read();
  assert.equal(result.status, 'complete');
  assert.equal(result.stopReason, 'coverage_lost');
  assert.equal(result.measurementValidity, 'invalid_coverage');
  assert.equal(result.coverageIntegrity, 'lost');
  assert.deepEqual(result.coverageLosses, [{ id: 'Animal:42', atMs: 1100 }]);
  assert.equal(result.counts['Animal:42'].visible, 0);
});

test('warmup coverage loss is retained and normal commits do not end mount registration', () => {
  let at = 500;
  let capture: ReturnType<typeof createReactCommitCapture> | null = null;
  const registry = createCommitProbeRegistry(id => capture?.coverageLost(id, at));
  const dispose = registry.mount('Clock');
  const duplicate = registry.mount('Clock');
  capture = createReactCommitCapture(0, 30_000, {
    registeredCommitProbesAtStart: registry.ids(), requiredCommitProbesAtStart: ['Clock'],
  });
  capture.commit('Clock', 200); capture.commit('Clock', 300);
  assert.equal(registry.hasAll(['Clock']), true);
  duplicate(); duplicate();
  assert.equal(capture.read().coverageIntegrity, 'preserved');
  dispose(); at = 700; registry.mount('Clock');
  assert.equal(capture.read().measurementValidity, 'invalid_coverage');
  assert.deepEqual(capture.read().coverageLosses, [{ id: 'Clock', atMs: 500 }]);
  // A new capture after re-registration does not inherit the previous failure.
  capture = createReactCommitCapture(700, 30_000, {
    registeredCommitProbesAtStart: registry.ids(), requiredCommitProbesAtStart: ['Clock'],
  });
  capture.commit('Clock', 1700); capture.poll(31_700);
  assert.equal(capture.read().coverageIntegrity, 'preserved');
  assert.equal(capture.read().stopReason, 'duration');
  assert.equal(capture.read().counts.Clock.visible, 1);
});
