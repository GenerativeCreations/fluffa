"use client";

import { useLayoutEffect } from 'react';
import { configuredDeveloperView, configuredDiagnosticBuildEnabled } from './developerView';
import { useGameStore } from './gameStore';
import { createCommitProbeRegistry, createReactCommitCapture, requiredCommitProbeIds, type ReactCommitCapture, type PlayerMetadataChange } from './reactCommitCapture';

let current: ReactCommitCapture | null = null;
const mounted = createCommitProbeRegistry(id => current?.coverageLost(id, performance.now()));
const allowed = () => typeof window !== 'undefined' && configuredDeveloperView(window.location.href).performancePanel;
function useEnabledCommitProbe(id: string) {
  useLayoutEffect(() => {
    if (!allowed()) return;
    return mounted.mount(id);
  }, [id]);
  // No dependency array: one count after each committed render of this component.
  // This does not run in useFrame and never schedules React/store updates.
  useLayoutEffect(() => {
    if (!allowed()) return;
    if (current) current.commit(id, performance.now());
  });
}
function useDisabledCommitProbe(id: string) { void id; }
// Build-constant selection preserves hook order. Default production uses no hook.
export const useCommitProbe = configuredDiagnosticBuildEnabled() ? useEnabledCommitProbe : useDisabledCommitProbe;

export function startReactCommitCapture(durationMs: number) {
  if (!allowed()) throw Error('Local diagnostic policy denied React commit capture');
  if (current) throw Error('A React commit capture is already active');
  const start = useGameStore.getState();
  if (start.worldStatus !== 'ready' || start.roster.length !== 22 || start.teamSize !== 11)
    throw Error('Load a ready 22-player 11v11 scene before capturing React commits');
  if (document.visibilityState !== 'visible') throw Error('Keep the capture page visible');
  const required = requiredCommitProbeIds(start.roster.map(p => p.id));
  if (!mounted.hasAll(required))
    throw Error('Commit probe coverage incomplete; load the actual game scene before capture');
  const snapshot = () => {
    const s = useGameStore.getState();
    return { phase: s.phase, players: s.roster.length, matchId: s.selectedMatchId };
  };
  const capture = createReactCommitCapture(performance.now(), durationMs, {
    buildMode: process.env.NODE_ENV, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio, startedAtUtc: new Date().toISOString(),
    phaseAtStart: start.phase, subscribedPlayersAtStart: start.roster.length, matchIdAtStart: start.selectedMatchId,
    teamSize: start.teamSize, geometryVersion: start.geometryVersion,
    registeredCommitProbesAtStart: mounted.ids(), requiredCommitProbesAtStart: required,
    coverage: 'component-local committed render counts, DOM and R3F roots separately identified',
  });
  current = capture;
  const fields = ['selectedMatchId', 'worldStatus', 'status', 'authRecovery', 'actionError', 'matchNotice', 'identity',
    'phase', 'half', 'overtime', 'score0', 'score1', 'host', 'teamSize', 'geometryVersion',
    'team0Country', 'team1Country', 'team0Custom', 'team1Custom', 'team0Kit', 'team1Kit', 'team0Formation', 'team1Formation',
    'team0Name', 'team1Name', 'team0Animals', 'team1Animals', 'roster', 'myPlayerId', 'myTeam'] as const;
  const unsubscribe = useGameStore.subscribe((next, previous) => {
    const changed: string[] = [];
    const refs: Array<'team0Animals' | 'team1Animals'> = [];
    const playerChanges: PlayerMetadataChange[] = [];
    for (const key of fields) {
      if (Object.is(next[key], previous[key])) continue;
      if (['team0Animals', 'team1Animals', 'roster'].includes(key) && JSON.stringify(next[key]) === JSON.stringify(previous[key])) {
        if (key === 'team0Animals' || key === 'team1Animals') refs.push(key);
      } else changed.push(key);
    }
    if (next.roster !== previous.roster) {
      const old = new Map(previous.roster.map(p => [p.id, p]));
      for (const p of next.roster) {
        const before = old.get(p.id);
        const keys = before ? (Object.keys(p) as Array<keyof typeof p>).filter(key => p[key] !== before[key]) : ['added'];
        if (keys.length) playerChanges.push({ id: p.id, fields: keys });
        old.delete(p.id);
      }
      for (const id of old.keys()) playerChanges.push({ id, fields: ['removed'] });
    }
    capture.metadata(performance.now(), changed, snapshot(), refs, playerChanges);
  });
  const visibility = () => capture.visibility(performance.now(), document.visibilityState === 'visible');
  visibility(); document.addEventListener('visibilitychange', visibility);
  let cleaned = false;
  const clean = () => {
    if (cleaned) return;
    cleaned = true; clearInterval(timer); unsubscribe(); document.removeEventListener('visibilitychange', visibility);
    if (current === capture) current = null;
  };
  const timer = setInterval(() => {
    if (!allowed()) capture.stop(performance.now(), 'policy_changed');
    else if (useGameStore.getState().selectedMatchId !== start.selectedMatchId || useGameStore.getState().worldStatus !== 'ready')
      capture.stop(performance.now(), 'scene_unavailable');
    else if (!mounted.hasAll(required)) {
      for (const id of required) if (!mounted.hasAll([id])) capture.coverageLost(id, performance.now());
    }
    capture.poll(performance.now());
    if (capture.read().status === 'complete') clean();
  }, 250);
  return {
    read: () => {
      const report = capture.read();
      return { ...report, trackedMetadataFields: [...fields],
        completionObservation: report.status === 'complete' ? { ...snapshot(), observedAtUtc: new Date().toISOString() } : null };
    },
    stop: (reason = 'manual') => { capture.stop(performance.now(), reason); clean(); },
  };
}
