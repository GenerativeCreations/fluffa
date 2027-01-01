/** Bounded committed-component counts, not render attempts or Profiler timings. */
export type CommitObservation = { phase: number; players: number; matchId: string | null };
export type PlayerMetadataChange = { id: number; fields: string[] };
export const requiredCommitProbeIds = (playerIds: readonly number[]) =>
  ['Home', 'Clock', 'Players', 'Arena', ...playerIds.map(id => `Animal:${id}`)];

/** Mount lifetimes are separate from commit effects, whose cleanup runs on every render. */
export function createCommitProbeRegistry(onUnmount: (id: string) => void) {
  const registrations = new Map<string, number>();
  return {
    ids: () => [...registrations.keys()].sort(),
    hasAll: (ids: readonly string[]) => ids.every(id => registrations.has(id)),
    mount(id: string) {
      registrations.set(id, (registrations.get(id) ?? 0) + 1);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        const remaining = (registrations.get(id) ?? 1) - 1;
        if (remaining > 0) registrations.set(id, remaining);
        else { registrations.delete(id); onUnmount(id); }
      };
    },
  };
}
export function createReactCommitCapture(startMs: number, durationMs: number, context: Record<string, unknown>) {
  if (!Number.isFinite(startMs) || !Number.isFinite(durationMs) || durationMs < 1 || durationMs > 360_000)
    throw Error('Invalid commit capture duration');
  const warmupMs = 1000;
  const endMs = startMs + warmupMs + durationMs;
  const counts = new Map<string, { visible: number; hidden: number; firstMs: number | null; lastMs: number | null }>();
  const validId = (id: string) => /^(Home|Clock|Players|Arena|Animal:[0-9]+)$/.test(id);
  if (Array.isArray(context.registeredCommitProbesAtStart)) {
    for (const id of context.registeredCommitProbesAtStart) {
      if (typeof id !== 'string' || !validId(id) || counts.size >= 64) throw Error('Invalid registered probe coverage');
      counts.set(id, { visible: 0, hidden: 0, firstMs: null, lastMs: null });
    }
  }
  const required = new Set<string>();
  if (Array.isArray(context.requiredCommitProbesAtStart)) {
    for (const id of context.requiredCommitProbesAtStart) {
      if (typeof id !== 'string' || !counts.has(id)) throw Error('Required probe is not registered');
      required.add(id);
    }
  }
  const coverageLosses: Array<{ id: string; atMs: number }> = [];
  const annotations: Array<{ atMs: number; fields: string[]; observation: CommitObservation; playerChanges: PlayerMetadataChange[] }> = [];
  const referenceOnly = { team0Animals: 0, team1Animals: 0 };
  let annotationsDropped = 0, total = 0, hiddenTransitions = 0, invalidTimes = 0;
  let status: 'collecting' | 'complete' = 'collecting';
  let reason: string | null = null;
  let stoppedMs: number | null = null;
  let visible = true;
  let hiddenStart: number | null = null;
  let hiddenMs = 0;
  let lastPoll = startMs;
  let maxPollGapMs = 0;
  const stop = (atMs: number, why: string) => {
    if (status === 'complete') return;
    stoppedMs = Number.isFinite(atMs) ? atMs : lastPoll;
    status = 'complete'; reason = why;
  };
  function time(atMs: number) {
    if (!Number.isFinite(atMs) || atMs < startMs) { invalidTimes++; return false; }
    if (atMs >= endMs) { stop(atMs, 'duration'); return false; }
    return status === 'collecting' && atMs >= startMs + warmupMs;
  }
  return {
    stop,
    coverageLost(id: string, atMs: number) {
      if (status === 'complete' || !required.has(id)) return;
      const observedAt = Number.isFinite(atMs) && atMs >= startMs ? atMs : lastPoll;
      // Record loss even during warmup; a later remount cannot restore this capture.
      coverageLosses.push({ id, atMs: observedAt - startMs });
      stop(observedAt, 'coverage_lost');
    },
    poll(atMs: number) {
      if (status === 'complete') return;
      if (!Number.isFinite(atMs) || atMs < lastPoll) { invalidTimes++; stop(lastPoll, 'invalid_poll'); return; }
      maxPollGapMs = Math.max(maxPollGapMs, atMs - lastPoll); lastPoll = atMs;
      time(atMs);
    },
    visibility(atMs: number, isVisible: boolean) {
      if (status === 'complete') return;
      if (!Number.isFinite(atMs) || atMs < startMs) { invalidTimes++; return; }
      if (visible && !isVisible) { hiddenTransitions++; hiddenStart = atMs; }
      if (!visible && isVisible && hiddenStart != null) {
        hiddenMs += Math.max(0, Math.min(atMs, endMs) - Math.max(hiddenStart, startMs + warmupMs));
        hiddenStart = null;
      }
      visible = isVisible;
      time(atMs);
    },
    commit(id: string, atMs: number) {
      if (!time(atMs)) return;
      if (!validId(id)) { stop(atMs, 'invalid_probe_id'); return; }
      if (!counts.has(id) && counts.size >= 64) { stop(atMs, 'component_limit'); return; }
      if (total >= 2_000_000) { stop(atMs, 'count_limit'); return; }
      const row = counts.get(id) ?? { visible: 0, hidden: 0, firstMs: atMs - startMs, lastMs: atMs - startMs };
      if (visible) row.visible++; else row.hidden++;
      row.firstMs ??= atMs - startMs;
      row.lastMs = atMs - startMs; counts.set(id, row); total++;
    },
    metadata(atMs: number, fields: string[], observation: CommitObservation, refs: Array<'team0Animals' | 'team1Animals'> = [], playerChanges: PlayerMetadataChange[] = []) {
      if (!time(atMs)) return;
      for (const key of refs) referenceOnly[key]++;
      if (!fields.length) return;
      if (annotations.length >= 256) { annotationsDropped++; return; }
      annotations.push({ atMs: atMs - startMs, fields: [...fields], observation: { ...observation },
        playerChanges: playerChanges.slice(0, 44).map(p => ({ id: p.id, fields: [...p.fields] })) });
    },
    read() {
      const observedMs = Math.max(0, Math.min(stoppedMs ?? lastPoll, endMs) - (startMs + warmupMs));
      const hiddenDurationMs = Math.min(observedMs, hiddenMs + (hiddenStart == null ? 0 :
        Math.max(0, Math.min(stoppedMs ?? lastPoll, endMs) - Math.max(hiddenStart, startMs + warmupMs))));
      return { status, stopReason: reason, durationMs, warmupMs,
        coverageIntegrity: coverageLosses.length ? 'lost' : required.size ? 'preserved' : 'unverified',
        measurementValidity: coverageLosses.length ? 'invalid_coverage' : 'not_evaluated',
        requiredCommitProbes: [...required].sort(), coverageLosses: coverageLosses.map(row => ({ ...row })),
        elapsedMs: (stoppedMs ?? lastPoll) - startMs, durationOverrunMs: stoppedMs == null ? null : Math.max(0, stoppedMs - endMs),
        metric: 'committed component renders (layout effects), not root commits or render attempts',
        counts: Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b))), total,
        referenceOnlyArrayUpdates: { ...referenceOnly },
        metadataStable: annotations.length === 0 && annotationsDropped === 0,
        annotations: annotations.map(row => ({ ...row, fields: [...row.fields], observation: { ...row.observation },
          playerChanges: row.playerChanges.map(p => ({ id: p.id, fields: [...p.fields] })) })),
        annotationsDropped, hiddenTransitions, hiddenDurationMs, observedVisibleMs: observedMs - hiddenDurationMs,
        invalidTimes, maxPollGapMs,
        observationGap: maxPollGapMs > 2000,
        context: { ...context }, acceptance: 'not_evaluated',
        limits: 'Only Home/Clock/Players/Arena/Animal are probed. No CPU durations, attempted/aborted renders, GPU timings or whole-app commit total. Diagnostic panel is excluded; instrumentation adds overhead.' };
    },
  };
}
export type ReactCommitCapture = ReturnType<typeof createReactCommitCapture>;
