import { describe, test, expect, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { OrthographicCamera, Vector3 } from 'three';
import { InputState, screenToGround } from '../src/state/inputState';
import { indicatorForProjection } from '../src/state/ballIndicator';
import { EventSoundGate, isAuthenticationFailure, joinBlockReason, runJoinRequest } from '../src/state/sessionPolicy';
import { useGameStore } from '../src/state/gameStore';
import { beginCharge, beginFoulCharge, chargeFrac, foulChargeFrac, resetCharges } from '../src/state/charge';
import { setMatchClock, getMatchClock, resetMatchClock } from '../src/state/matchClock';
import { pushSnapshot, hasClock, getBuffer, resetClock, clearAll, noteServerClock, serverClockOffsetMs, interpolationDelayMs } from '../src/state/worldBuffer';
import { MAX_MATCH_ID, callbackBelongsToWorld, matchIdFromSearch, matchUrl, parseMatchId, rowBelongsToSelection, selectedWorldQueries } from '../src/state/matchSelection';

describe('match selection boundaries', () => {
  test('accepts only canonical decimal u64 values', () => {
    expect(parseMatchId('0')).toBe(0n);
    expect(parseMatchId(MAX_MATCH_ID.toString())).toBe(MAX_MATCH_ID);
    for (const value of [null, '', '-1', '+1', '01', '1.0', '1e3', '1'.repeat(100_000), (MAX_MATCH_ID + 1n).toString()]) {
      expect(parseMatchId(value)).toBeNull();
    }
    expect(matchIdFromSearch('?match=18446744073709551615')).toBe(MAX_MATCH_ID);
  });
  test('match URLs preserve unrelated query parameters and exact bigint digits', () => {
    const selected = matchUrl('http://localhost:47040/?testdb=fixture', 9007199254740993n);
    expect(selected).toBe('http://localhost:47040/?testdb=fixture&match=9007199254740993');
    expect(matchUrl(selected, null)).toBe('http://localhost:47040/?testdb=fixture');
  });
  test('every world query is scoped to the same exact bigint and stale rows are rejected', () => {
    const id = 9007199254740993n;
    const queries = selectedWorldQueries(id);
    expect(queries).toHaveLength(6);
    for (const query of queries) expect(query).toContain('9007199254740993');
    expect(queries.filter((query) => query.includes('match_id ='))).toHaveLength(2);
    expect(queries.filter((query) => query.includes('id ='))).toHaveLength(6);
    expect(rowBelongsToSelection(id.toString(), id)).toBe(true);
    expect(rowBelongsToSelection('9007199254740992', id)).toBe(false);
    expect(callbackBelongsToWorld(7, 7, id.toString(), id)).toBe(true);
    expect(callbackBelongsToWorld(6, 7, id.toString(), id)).toBe(false);
    expect(() => selectedWorldQueries(MAX_MATCH_ID + 1n)).toThrow(RangeError);
  });
});

describe('held input and AFK activity', () => {
  test('unchanged held movement stays active, neutral idle does not', () => {
    const state = new InputState();
    expect(state.active()).toBe(false);
    state.set('keyboard', { x: 1, z: 0, sprint: false });
    for (let i = 0; i < 40; i++) expect(state.active()).toBe(true); // 20 seconds of heartbeat polls
    state.set('keyboard', { x: 0, z: 0, sprint: false });
    expect(state.active()).toBe(false);
    state.charging = true;
    expect(state.active()).toBe(true);
    state.reset();
    expect(state.active()).toBe(false);
    expect(state.charging).toBe(false);
  });
  test('keyboard camera notifications cannot cancel a held joystick', () => {
    const state = new InputState();
    state.set('touch', { x: .6, z: .8, sprint: true });
    expect(state.set('keyboard', { x: 0, z: 0, sprint: false })).toEqual({ x: .6, z: .8, sprint: true });
    const combined = state.set('keyboard', { x: 1, z: 1, sprint: false });
    expect(Math.hypot(combined.x, combined.z)).toBeCloseTo(1);
    state.fouling = true;
    state.reset();
    expect(state.movement()).toEqual({ x: 0, z: 0, sprint: false });
    expect(state.fouling).toBe(false);
  });
});

describe('real-camera ball indicator and controls', () => {
  for (const yaw of [Math.PI / 4, Math.PI * 3 / 4, -Math.PI / 4, Math.PI * 5 / 4]) {
    for (const pitch of [.32, .68, 1.28]) {
      for (const zoom of [6, 11, 30]) {
        test(`projection remains correct at yaw=${yaw}, pitch=${pitch}, zoom=${zoom}`, () => {
          const width = 812, height = 390;
          const camera = new OrthographicCamera(-width/2, width/2, height/2, -height/2, .1, 1000);
          const pivot = new Vector3(-14, 0, 21);
          camera.position.set(Math.sin(yaw) * Math.cos(pitch) * 64, Math.sin(pitch) * 64, Math.cos(yaw) * Math.cos(pitch) * 64).add(pivot);
          camera.lookAt(pivot);
          camera.zoom = zoom;
          camera.updateProjectionMatrix(); camera.updateMatrixWorld();
          const point = new Vector3(180, 3, -150).project(camera);
          const arrow = indicatorForProjection(point.x, point.y, width, height);
          expect(arrow).not.toBeNull();
          const angle = Math.atan2(-point.y * height, point.x * width);
          expect(arrow.rot * Math.PI / 180).toBeCloseTo(angle);
          expect(arrow.x).toBeGreaterThanOrEqual(41.999);
          expect(arrow.x).toBeLessThanOrEqual(width-41.999);
          expect(arrow.y).toBeGreaterThanOrEqual(41.999);
          expect(arrow.y).toBeLessThanOrEqual(height-41.999);
          const up = screenToGround(0, -1, yaw);
          const start = pivot.clone().project(camera);
          const end = pivot.clone().add(new Vector3(up.x, 0, up.z)).project(camera);
          expect(end.x).toBeCloseTo(start.x);
          expect(end.y).toBeGreaterThan(start.y);
        });
      }
    }
  }
  test('no arrow for a visible ball or invalid viewport', () => {
    expect(indicatorForProjection(.9, -.8, 812, 390)).toBeNull();
    expect(indicatorForProjection(2, 2, 0, 0)).toBeNull();
    expect(indicatorForProjection(NaN, 2, 812, 390)).toBeNull();
  });
  test('rendered goal height matches authoritative scoring height', () => {
    const scene = readFileSync(new URL('../src/scene/match/Goals.tsx', import.meta.url), 'utf8');
    const server = readFileSync(new URL('../../server/src/lib.rs', import.meta.url), 'utf8');
    expect(Number(scene.match(/const GOAL_HEIGHT = ([\d.]+)/)[1])).toBe(Number(server.match(/const CROSSBAR_HEIGHT:\s*f32\s*=\s*([\d.]+)/)[1]));
  });
});

describe('session isolation and recovery', () => {
  afterEach(() => { useGameStore.getState().resetWorld(); resetCharges(); resetMatchClock(); resetClock(); clearAll(); });
  test('reconnect reset removes match, ownership and HUD state', () => {
    const store = useGameStore.getState();
    store.setIdentity('old'); store.setMyPlayer(12, 1); store.setMatch(4, 3, 5, 2, true);
    store.setSides({ team0Country: 3, team1Country: 4, team0Custom: true, team1Custom: false, team0Kit: 1, team1Kit: 2, team0Animals: [1,2,3], team1Animals: [], host: 1, teamSize: 11, team0Name: 'Old', team1Name: '' });
    store.resetWorld();
    const state = useGameStore.getState();
    expect([state.identity, state.myPlayerId, state.myTeam]).toEqual([null,null,null]);
    expect([state.score0, state.score1, state.phase, state.half, state.overtime]).toEqual([0,0,0,1,false]);
    expect(state.team0Animals).toEqual([]); expect(state.team0Custom).toBe(false); expect(state.teamSize).toBe(5);
    beginCharge(); beginFoulCharge(); setMatchClock(80000, 2, 100000);
    pushSnapshot('ball', {t: Date.now(), x: 1, z: 2, facing: 0});
    expect(hasClock()).toBe(true);
    resetCharges(); resetMatchClock(); clearAll(); resetClock();
    expect(chargeFrac()).toBe(0); expect(foulChargeFrac()).toBe(0);
    expect(getMatchClock()).toEqual({clockMs: 0, half: 1, pauseUntil: 0});
    expect(hasClock()).toBe(false); expect(getBuffer('ball')).toBeUndefined();
  });
  test('match-only reset preserves directory, profile, identity, and selection', () => {
    const store = useGameStore.getState();
    store.setIdentity('same');
    store.setSelection('9007199254740993', 'ready');
    store.upsertMatchListing({ matchId: '9007199254740993', phase: 2, teamSize: 7, connectedHumans: 3, availableSlots: 11, createdMs: 1, expiryDeadlineMs: 2 });
    store.setLeaderboard([{ identity: 'same', name: 'Keeper', goals: 2, matches: 3, wins: 1 }]);
    store.setMyPlayer(12, 1);
    store.setMatch(4, 3, 2, 2, true);
    store.resetMatchWorld();
    const state = useGameStore.getState();
    expect([state.identity, state.selectedMatchId, state.worldStatus]).toEqual(['same', '9007199254740993', 'ready']);
    expect(state.matchListings.map((row) => row.matchId)).toEqual(['9007199254740993']);
    expect(state.profiles.map((row) => row.identity)).toEqual(['same']);
    expect([state.myPlayerId, state.phase, state.score0]).toEqual([null, 0, 0]);
  });
  test('fresh game clock replaces stale initial rows and ignores later stale entity arrivals', () => {
    const now = Date.now();
    resetClock();
    pushSnapshot('old-player', {t: now - 300000, x: 0, z: 0, facing: 0});
    expect(serverClockOffsetMs()).toBeLessThan(-299000);
    noteServerClock(Date.now());
    expect(Math.abs(serverClockOffsetMs())).toBeLessThan(100);
    pushSnapshot('another-old-player', {t: now - 300000, x: 0, z: 0, facing: 0});
    expect(Math.abs(serverClockOffsetMs())).toBeLessThan(100);
  });
  test('the picture runs closer to live on a steady line, waits longer on a rough one, and never jumps between the two', () => {
    const real = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    try {
      const settle = (late) => {
        resetClock();
        let before = interpolationDelayMs(), step = 0;
        for (let i = 0; i < 1500; i++) {
          now += 40;
          noteServerClock(now - 30 - (i % 5 === 0 ? late : 0));
          const delay = interpolationDelayMs();
          if (i > 5) step = Math.max(step, Math.abs(delay - before));
          before = delay;
        }
        return { delay: before, step };
      };
      const steady = settle(0), rough = settle(60);
      expect(steady.delay).toBeGreaterThanOrEqual(60);
      expect(steady.delay).toBeLessThan(70);
      expect(rough.delay).toBeGreaterThan(steady.delay + 10);
      expect(rough.delay).toBeLessThanOrEqual(140);
      expect(Math.max(steady.step, rough.step)).toBeLessThanOrEqual(2.001);
    } finally { Date.now = real; resetClock(); }
  });
  test('history and duplicate events are silent, fresh live events sound once', () => {
    const gate = new EventSoundGate();
    expect(gate.accept('1', 'SubscribeApplied', 1000, 1000)).toBe(false);
    expect(gate.accept('1', 'Transaction', 1000, 1100)).toBe(false);
    expect(gate.accept('2', 'Transaction', 1100, 1200)).toBe(true);
    expect(gate.accept('2', 'Reducer', 1100, 1200)).toBe(false);
    expect(gate.accept('3', 'Transaction', 1000, 9000)).toBe(false);
    gate.reset();
    expect(gate.accept('2', 'SubscribeApplied', 1100, 1300)).toBe(false);
    expect(gate.accept('4', 'Reducer', 1300, 1400)).toBe(true);
  });
  test('network failures do not imply identity rejection', () => {
    for (const message of ['Network unreachable', 'WebSocket closed', 'Event', 'Server unavailable 503']) expect(isAuthenticationFailure(message)).toBe(false);
    for (const message of ['invalid token', 'JWT expired', 'unauthorized', 'HTTP 401']) expect(isAuthenticationFailure(message)).toBe(true);
  });
});

describe('join readiness contract', () => {
  test('blocks both join surfaces until the selected world is ready', () => {
    expect(joinBlockReason('connecting', '0', 'loading')).toBe('Reconnect before joining the match.');
    expect(joinBlockReason('connected', null, 'idle')).toBe('Select a match before joining.');
    expect(joinBlockReason('connected', '0', 'loading')).toBe('Match is still loading. Try again.');
    expect(joinBlockReason('connected', '0', 'ready')).toBeNull();
  });
  test('does not send while loading, sends once when ready, and preserves rejection feedback', async () => {
    let calls = 0;
    let error = null;
    const setError = (message) => { error = message; };
    const send = async () => { calls += 1; return true; };
    expect(await runJoinRequest(joinBlockReason('connected', '0', 'loading'), send, setError)).toBe(false);
    expect(calls).toBe(0);
    expect(error).toBe('Match is still loading. Try again.');

    expect(await runJoinRequest(joinBlockReason('connected', '0', 'ready'), send, setError)).toBe(true);
    expect(calls).toBe(1);
    expect(error).toBeNull();

    const reject = async () => { calls += 1; setError('No playable slot is available; watch until next lobby'); return false; };
    expect(await runJoinRequest(null, reject, setError)).toBe(false);
    expect(calls).toBe(2);
    expect(error).toBe('No playable slot is available; watch until next lobby');
  });
});
