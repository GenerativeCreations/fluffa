// The ONLY module that touches the SpacetimeDB SDK / generated bindings.

import { leaderboardSubscription } from "@/state/leaderboard";
import { DbConnection, type SubscriptionHandle } from "@/module_bindings";
import type { Player as PRow } from "@/module_bindings/types";
import { useGameStore, type MatchListingLite, type PlayerMeta } from "@/state/gameStore";
import { pushSnapshot, removeEntity, clearAll, resetClock, noteServerClock } from "@/state/worldBuffer";
import { setMatchClock, resetMatchClock, serverNowMs } from "@/state/matchClock";
import { endCharge, endFoulCharge, resetCharges } from "@/state/charge";
import { setBallIndicator, setMyIndicator } from "@/state/ballIndicator";
import { selectTestDatabase } from "@/state/controlPolicy";
import { InputState, type InputSource } from "@/state/inputState";
import { EventSoundGate, isAuthenticationFailure, joinBlockReason, runJoinRequest } from "@/state/sessionPolicy";
import { callbackBelongsToWorld, matchUrl, selectedWorldQueries } from "@/state/matchSelection";
import { PRACTICE, SCRIMMAGE, type TrainingMode } from "@/state/lessons";
import { replaceBrowserUrl } from "@/state/browserLocation";
import { joinWithMembershipRecovery } from "@/state/membershipRecovery";
import { resolveConnectionConfig } from "./connectionConfig";
import {
  sfxKick,
  sfxFoul,
  sfxNearMiss,
  sfxRestart,
  sfxSuper,
  sfxKaboom,
  sfxTackle,
  sfxHattrick,
} from "@/state/sfx";

let prevPhase = -1;
let ballSuperVal = false;
let ballSpinVal = 0;

const TOKEN_KEY = "fluffa.token";

let conn: DbConnection | null = null;
/** My own practice or scrimmage. It ends with the connection, so a reconnect has to say so. */
let myTraining: bigint | null = null;
let myHex: string | null = null;
let generation = 0;
let failures = 0;
let lastLobbyActivityMs = 0;
let authPaused = false;
const input = new InputState();
const eventSounds = new EventSoundGate();
let activityTimer: ReturnType<typeof setInterval> | null = null;
let baseReady = false;
let desiredMatchId: bigint | null = null;
let activeMatchId: bigint | null = null;
let worldSubscription: SubscriptionHandle | null = null;
let selectionGeneration = 0;
/** Counts every time a person asks for a match, or for none. */
let selectionRequests = 0;
let selectionSerial: Promise<boolean> = Promise.resolve(true);
let resolvePendingUnsubscribe: (() => void) | null = null;
let actionGeneration = 0;

function storageGet(key: string) { try { return window.localStorage.getItem(key); } catch { return null; } }
function storageSet(key: string, value: string) { try { window.localStorage.setItem(key, value); return true; } catch { return false; } }
/** Set while a direction is held that the server has not been told about, because nobody is being controlled yet. */
let movementOwed = false;
/** Forget everything held: the window lost focus or the match changed, so key releases may never be seen. */
function resetLocalInput() {
  input.reset();
  movementOwed = false;
  resetCharges();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fluffa-input-reset"));
}

/** A pass moves control to its receiver. A kick begun after it, but before word of that arrives, is the receiver's. */
let passing = false, heldSincePass = false;
function submitPass(action: () => Promise<void>): void {
  if (!passing) heldSincePass = false; // a second tap does not undo what was begun after the first
  passing = true;
  void submit(action, sfxKick).finally(() => { passing = false; });
}

/** Control moved to a team-mate: any half-charged kick is gone, but the direction being held carries on. */
function takeOverTeammate(): void {
  const keep = passing && heldSincePass;
  passing = heldSincePass = false;
  if (keep) { transmitInput(); return; }
  input.endKickHold();
  input.endFoulHold();
  resetCharges();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fluffa-charge-reset"));
  transmitInput();
}

/**
 * The game took the athlete away for a moment: a goal, a knock, a change of player, a rejoin. A kick
 * being charged is off, but keys and sticks are still physically down, so whoever comes next runs on.
 */
function interruptInput(): void {
  input.endKickHold();
  input.endFoulHold();
  movementOwed = true;
  resetCharges();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fluffa-charge-reset"));
}
function payMovementOwed(): void {
  if (!movementOwed || !canControl()) return;
  movementOwed = false;
  if (input.active()) transmitInput();
}

function resetPlayerAuthority(interrupted = false): void {
  actionGeneration++;
  myStaminaVal = 1;
  myDashCdVal = 0;
  myFoulCdVal = 0;
  if (interrupted) interruptInput(); else resetLocalInput();
}

/** Handle reducer rejection without an unhandled promise or a false success sound. */
async function submit(action: () => Promise<void>, onSuccess?: () => void): Promise<boolean> {
  const epoch = generation;
  const actionEpoch = actionGeneration;
  try {
    await action();
    if (epoch !== generation || actionEpoch !== actionGeneration) return false;
    onSuccess?.();
    return true;
  } catch (error) {
    if (epoch === generation && actionEpoch === actionGeneration) useGameStore.getState().setActionError(error instanceof Error ? error.message : String(error));
    return false;
  }
}

/** Membership transitions intentionally change local action authority before their promise resolves. */
async function submitMembershipTransition(action: () => Promise<void>): Promise<boolean> {
  const epoch = generation;
  try {
    await action();
    return epoch === generation;
  } catch (error) {
    if (epoch === generation) useGameStore.getState().setActionError(error instanceof Error ? error.message : String(error));
    return false;
  }
}

export function canControl(): boolean {
  const state = useGameStore.getState();
  const me = state.roster.find(p => p.id === state.myPlayerId);
  return !!conn && activeMatchId != null && state.worldStatus === "ready" && switchingGeneration !== generation && state.status === "connected" && state.phase === 2 && !!me && me.isMe && !me.red && me.downedUntilMs <= serverNowMs();
}

function transmitInput() {
  if (!canControl()) { movementOwed = true; return; }
  const m = input.movement();
  submit(() => conn!.reducers.setInput({ inX: m.x, inZ: m.z, sprint: m.sprint }));
}
let myStaminaVal = 1;
let myDashCdVal = 0; // absolute server-time ms when my dash comes off cooldown
let myFoulCdVal = 0; // absolute server-time ms when my foul comes off cooldown

export function getConnection(): DbConnection | null {
  return conn;
}

// --- Auto-reconnect: a dropped socket (server redeploy, network blip, the DB being
// wiped in dev) shouldn't strand the client on a frozen scene. Retry with backoff. ---
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelayMs = 1000;

function scheduleReconnect(): void {
  if (authPaused || reconnectTimer != null) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectDelayMs = Math.min(reconnectDelayMs * 1.6, 8000);
    useGameStore.getState().setStatus("connecting");
    connect();
  }, reconnectDelayMs);
}

function onConnectionLost(schedule = true): void {
  generation++;
  conn = null;
  myHex = null;
  if (activityTimer) clearInterval(activityTimer);
  activityTimer = null;
  baseReady = false;
  activeMatchId = null;
  worldSubscription = null;
  selectionGeneration++;
  resolvePendingUnsubscribe?.();
  resolvePendingUnsubscribe = null;
  prevPhase = -1; ballSuperVal = false; ballSpinVal = 0;
  resetPlayerAuthority();
  lastLobbyActivityMs = 0;
  resetMatchClock();
  setBallIndicator(null); setMyIndicator(null);
  eventSounds.reset();
  // Drop stale world state so the reconnect repopulates cleanly (no ghosts).
  clearAll();
  resetClock();
  useGameStore.getState().resetConnection();
  if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
    delete (window as Window & { __fluffaO05Debug?: () => unknown }).__fluffaO05Debug;
  }
  if (schedule) scheduleReconnect();
}

function resetSelectedWorld(): void {
  prevPhase = -1; ballSuperVal = false; ballSpinVal = 0;
  resetPlayerAuthority();
  lastLobbyActivityMs = 0;
  resetMatchClock();
  setBallIndicator(null); setMyIndicator(null);
  eventSounds.reset();
  clearAll();
  resetClock();
  useGameStore.getState().resetMatchWorld();
}

function acceptsWorld(matchId: bigint, callbackGeneration: number): boolean {
  const state = useGameStore.getState();
  return baseReady && activeMatchId === matchId && callbackBelongsToWorld(callbackGeneration, generation, state.selectedMatchId, matchId) && state.worldStatus !== "idle";
}

/** My player's current stamina (0..1). Polled by the HUD at low frequency. */
export function getMyStamina(): number {
  return myStaminaVal;
}

/** Server-time ms at which my dash comes off cooldown (0 = ready). */
export function getMyDashCd(): number {
  return myDashCdVal;
}

/** Server-time ms at which my foul comes off cooldown (0 = ready). */
export function getMyFoulCd(): number {
  return myFoulCdVal;
}

/** True while a super-kicked ball is in flight (scene reads it for the trail FX). */
export function getBallSuper(): boolean {
  return ballSuperVal;
}

/** Sideways spin still on the ball, -1 to 1. */
export function getBallSpin(): number {
  return ballSpinVal;
}

function unsubscribeSelectedWorld(): Promise<void> {
  const subscription = worldSubscription;
  worldSubscription = null;
  if (!subscription || subscription.isEnded()) return Promise.resolve();
  return new Promise((resolve) => {
    resolvePendingUnsubscribe = () => {
      resolvePendingUnsubscribe = null;
      resolve();
    };
    subscription.unsubscribeThen(() => resolvePendingUnsubscribe?.());
  });
}

/** Open matches are in the store; solo ones are kept out of it, but can still be entered by their player. */
function matchExists(matchId: bigint): boolean {
  const decimal = matchId.toString(10), state = useGameStore.getState();
  return state.matchListings.some((row) => row.matchId === decimal) || (myHex != null && state.trainings[decimal]?.owner === myHex);
}

async function performSelection(matchId: bigint | null, notice: string | null): Promise<boolean> {
  const c = conn;
  if (!c || !baseReady || useGameStore.getState().status !== "connected") return false;
  if (desiredMatchId !== matchId) return false;
  if (activeMatchId === matchId && (matchId == null || useGameStore.getState().worldStatus === "ready")) return true;

  const oldMatchId = activeMatchId;
  const joined = useGameStore.getState().myPlayerId != null;
  const oldStillListed = oldMatchId != null && matchExists(oldMatchId);
  resetPlayerAuthority();
  if (oldMatchId != null && joined && oldStillListed) {
    useGameStore.getState().setActionError(null);
    const left = await submitMembershipTransition(() => c.reducers.leaveMatch({ matchId: oldMatchId }));
    if (!left) {
      if (desiredMatchId === matchId) {
        desiredMatchId = oldMatchId;
        useGameStore.getState().setSelection(oldMatchId.toString(10), "ready");
        useGameStore.getState().setMatchNotice(null);
        if (typeof window !== "undefined") replaceBrowserUrl(matchUrl(window.location.href, oldMatchId));
      }
      return false;
    }
    if (c !== conn) return false;
  }

  selectionGeneration++;
  activeMatchId = null;
  useGameStore.getState().setWorldStatus(matchId == null ? "idle" : "loading");
  await unsubscribeSelectedWorld();
  if (c !== conn) return false;
  resetSelectedWorld();
  if (desiredMatchId !== matchId) return false;

  if (matchId == null) {
    desiredMatchId = null;
    useGameStore.getState().setSelection(null, "idle");
    useGameStore.getState().setMatchNotice(notice);
    return true;
  }

  const decimal = matchId.toString(10);
  if (!matchExists(matchId)) {
    desiredMatchId = null;
    useGameStore.getState().setSelection(null, "idle");
    useGameStore.getState().setMatchNotice(notice ?? (matchId === myTraining ? "The connection dropped, which ended your training. Start it again any time." : "Match unavailable"));
    if (typeof window !== "undefined") replaceBrowserUrl(matchUrl(window.location.href, null));
    return false;
  }

  desiredMatchId = matchId;
  activeMatchId = matchId;
  const matchEpoch = selectionGeneration;
  useGameStore.getState().setSelection(decimal, "loading");
  useGameStore.getState().setMatchNotice(null);
  worldSubscription = c.subscriptionBuilder()
    .onApplied(() => {
      if (c !== conn || matchEpoch !== selectionGeneration || activeMatchId !== matchId) return;
      useGameStore.getState().setWorldStatus("ready");
    })
    .onError((ctx) => {
      resolvePendingUnsubscribe?.();
      if (c !== conn || matchEpoch !== selectionGeneration || activeMatchId !== matchId) return;
      useGameStore.getState().setActionError(ctx.event?.message ?? "Match subscription failed");
      desiredMatchId = null;
      void queueSelection(null, "Match unavailable").then((ok) => {
        if (ok) replaceBrowserUrl(matchUrl(window.location.href, null));
      });
    })
    .subscribe(selectedWorldQueries(matchId));
  return true;
}

function queueSelection(matchId: bigint | null, notice: string | null = null): Promise<boolean> {
  selectionSerial = selectionSerial.then(
    () => performSelection(matchId, notice),
    () => performSelection(matchId, notice),
  );
  return selectionSerial;
}

/** Switch the single rendered world. bigint remains exact through query construction. */
export function selectMatch(matchId: bigint | null, notice: string | null = null): Promise<boolean> {
  selectionRequests++;
  desiredMatchId = matchId;
  useGameStore.getState().setSelection(matchId?.toString(10) ?? null);
  useGameStore.getState().setMatchNotice(notice);
  if (!baseReady) return Promise.resolve(false);
  return queueSelection(matchId, notice);
}

export function selectedMatch(): bigint | null {
  return desiredMatchId;
}

export function connect(): DbConnection {
  if (conn) return conn;

  const configured = resolveConnectionConfig({
    uri: process.env.NEXT_PUBLIC_SPACETIMEDB_URI,
    moduleName: process.env.NEXT_PUBLIC_SPACETIMEDB_MODULE,
    production: process.env.NODE_ENV === "production",
    allowInsecureLoopbackProductionTest: process.env.NEXT_PUBLIC_FLUFFA_ALLOW_INSECURE_LOOPBACK_PRODUCTION_TEST,
  });
  const uri = configured.uri;
  const moduleName = selectTestDatabase(configured.moduleName, uri,
    typeof window === "undefined" ? "" : window.location.search, process.env.NODE_ENV === "production");
  const savedToken = storageGet(TOKEN_KEY) ?? undefined;
  const epoch = ++generation;

  conn = DbConnection.builder()
    .withUri(uri)
    .withDatabaseName(moduleName)
    .withToken(savedToken)
    // SDK 2.6 inflates gzip frames concurrently and can hand later transactions to the cache
    // first. The uncompressed path preserves arrival order at the cost of higher wire bandwidth;
    // remove this once upstream sequences decompression delivery (SpacetimeDB #5730 / #5845).
    .withCompression("none")
    .onConnect((c, identity, token) => {
      if (epoch !== generation) { c.disconnect(); return; }
      storageSet(TOKEN_KEY, token);
      failures = 0; authPaused = false;
      useGameStore.getState().setAuthRecovery(false);
      activityTimer = setInterval(() => { if (input.active()) transmitInput(); }, 500);
      myHex = identity.toHexString();
      baseReady = false;
      activeMatchId = null;
      reconnectDelayMs = 1000; // recovered — reset the backoff
      const store = useGameStore.getState();
      store.setStatus("connected");
      store.setIdentity(myHex);
      if (process.env.NODE_ENV !== "production") {
        (window as Window & { __fluffaO05Debug?: () => unknown }).__fluffaO05Debug = () => ({
          selectedMatchId: desiredMatchId?.toString(10) ?? null,
          worldStatus: useGameStore.getState().worldStatus,
          actionError: useGameStore.getState().actionError,
          playerMatchIds: [...new Set([...c.db.player.iter()].map((row) => row.matchId.toString(10)))],
          eventMatchIds: [...new Set([...c.db.game_event.iter()].map((row) => row.matchId.toString(10)))],
          gameIds: [...c.db.game.iter()].map((row) => row.id.toString(10)),
          ballIds: [...c.db.ball.iter()].map((row) => row.id.toString(10)),
          refereeIds: [...c.db.referee.iter()].map((row) => row.id.toString(10)),
          chatStateIds: [...c.db.chat_state.iter()].map((row) => row.id.toString(10)),
          directoryMatchIds: [...c.db.match_listing.iter()].map((row) => row.matchId.toString(10)),
          leaderboardCount: [...c.db.leaderboard_entry.iter()].length,
        });
      }
      const acceptsConnectionWorld = (matchId: bigint) => c === conn && acceptsWorld(matchId, epoch);

      // --- Ball: moving-row callback → ring buffer only ---
      const ballSnap = (r: { id: bigint; serverTimeMs: bigint; x: number; z: number; y: number; superShot: boolean; spin: number }) => {
        if (!acceptsConnectionWorld(r.id)) return;
        pushSnapshot("ball", { t: Number(r.serverTimeMs), x: r.x, z: r.z, y: r.y, facing: 0 });
        ballSuperVal = r.superShot;
        ballSpinVal = r.spin;
      };
      c.db.ball.onInsert((_ctx, r) => ballSnap(r));
      c.db.ball.onUpdate((_ctx, _o, r) => ballSnap(r));

      // --- Referee: pose → ring buffer (smooth like any entity) ---
      const refSnap = (r: { id: bigint; x: number; z: number; facing: number; serverTimeMs: bigint }) => {
        if (!acceptsConnectionWorld(r.id)) return;
        pushSnapshot("ref", { t: Number(r.serverTimeMs), x: r.x, z: r.z, facing: r.facing });
      };
      c.db.referee.onInsert((_ctx, r) => refSnap(r));
      c.db.referee.onUpdate((_ctx, _o, r) => refSnap(r));

      // --- Players: motion → ring buffer; identity/meta → store ---
      const metaOf = (r: PRow): PlayerMeta => ({
        id: Number(r.id),
        team: r.team,
        slot: r.slot,
        name: r.name,
        ready: r.ready,
        goals: r.goals,
        chat: r.chat,
        emote: r.emote,
        isMe: r.controller?.toHexString() === myHex && r.connectionId?.toHexString() === c.connectionId.toHexString(),
        isBot: !r.controller,
        downedUntilMs: Number(r.downedUntilMs),
        slideUntilMs: Number(r.slideUntilMs),
        yellow: r.yellow,
        red: r.red,
      });
      const pSnap = (r: PRow) =>
        pushSnapshot(`p:${r.id}`, {
          t: Number(r.serverTimeMs),
          x: r.x,
          z: r.z,
          facing: r.facing,
          actionKind: r.actionKind === 1 ? "kick" : r.actionKind === 2 ? "header" : undefined,
          actionContactAtMs: Number(r.actionContactMs),
          slideUntilMs: Number(r.slideUntilMs),
          downedUntilMs: Number(r.downedUntilMs),
        });

      c.db.player.onInsert((_ctx, r) => {
        if (!acceptsConnectionWorld(r.matchId)) return;
        const m = metaOf(r);
        useGameStore.getState().upsertPlayer(m);
        if (m.isMe) {
          useGameStore.getState().setMyPlayer(m.id, m.team);
          myStaminaVal = r.stamina;
          myDashCdVal = Number(r.dashCdMs);
          myFoulCdVal = Number(r.foulCdMs);
        }
        pSnap(r);
      });
      c.db.player.onUpdate((_ctx, o, r) => {
        if (!acceptsConnectionWorld(r.matchId)) return;
        pSnap(r);
        if (r.controller?.toHexString() === myHex && r.connectionId?.toHexString() === c.connectionId.toHexString()) {
          myStaminaVal = r.stamina;
          myDashCdVal = Number(r.dashCdMs);
          myFoulCdVal = Number(r.foulCdMs);
        }
        // Only touch the reactive roster if display metadata actually changed.
        if (
          o.team !== r.team ||
          o.slot !== r.slot ||
          o.name !== r.name ||
          o.ready !== r.ready ||
          o.goals !== r.goals ||
          o.emote !== r.emote ||
          o.downedUntilMs !== r.downedUntilMs ||
          o.slideUntilMs !== r.slideUntilMs ||
          o.yellow !== r.yellow ||
          o.red !== r.red ||
          o.chat !== r.chat ||
          o.controller?.toHexString() !== r.controller?.toHexString() ||
          o.connectionId?.toHexString() !== r.connectionId?.toHexString()
        ) {
          const m = metaOf(r);
          useGameStore.getState().upsertPlayer(m);
          if (m.isMe) {
            const tookOver = o.controller?.toHexString() !== myHex;
            const wasPlaying = useGameStore.getState().myPlayerId != null;
            if (tookOver && !wasPlaying) interruptInput();
            useGameStore.getState().setMyPlayer(m.id, m.team);
            if (tookOver && wasPlaying) takeOverTeammate();
            if (m.red || m.downedUntilMs > serverNowMs()) interruptInput();
          } else if (useGameStore.getState().myPlayerId === m.id && ![...c.db.player.iter()].some(row => metaOf(row).isMe)) {
            // Not a handover to a team-mate, whose own row update takes care of itself.
            useGameStore.getState().clearMyPlayer();
            resetPlayerAuthority(true);
          }
        }
      });
      c.db.player.onDelete((_ctx, r) => {
        if (!acceptsConnectionWorld(r.matchId)) return;
        const id = Number(r.id);
        useGameStore.getState().removePlayer(id);
        removeEntity(`p:${id}`);
        if (useGameStore.getState().myPlayerId === id) {
          useGameStore.getState().clearMyPlayer();
          resetPlayerAuthority();
        }
      });

      // --- Match: clock → non-react ref; score/phase/half → store ---
      const applyGame = (r: {
        id: bigint;
        team0Country: number;
        team1Country: number;
        team0Custom: boolean;
        team1Custom: boolean;
        team0Kit: number;
        team1Kit: number;
        team0Animals: Uint8Array;
        team1Animals: Uint8Array;
        host: number;
        teamSize: number;
        geometryVersion: number;
        team0Formation: number;
        team1Formation: number;
        team0Name: string;
        team1Name: string;
        score0: number;
        score1: number;
        phase: number;
        half: number;
        clockMs: bigint;
        pauseUntil: bigint;
        overtime: boolean;
        serverTimeMs: bigint;
        level: number;
        cupSide: number;
      }) => {
        if (!acceptsConnectionWorld(r.id)) return;
        // C2: the game row ticks in every phase (incl. lobby), so keep the clock offset fresh.
        noteServerClock(Number(r.serverTimeMs));
        if (r.phase !== 2 && (input.charging || input.fouling || r.phase !== prevPhase)) interruptInput();
        payMovementOwed();
        setMatchClock(Number(r.clockMs), r.half, Number(r.pauseUntil));
        useGameStore.getState().setMatch(r.score0, r.score1, r.phase, r.half, r.overtime);
        useGameStore.getState().setSides({
          team0Country: r.team0Country,
          team1Country: r.team1Country,
          team0Custom: r.team0Custom,
          team1Custom: r.team1Custom,
          team0Kit: r.team0Kit,
          team1Kit: r.team1Kit,
          team0Animals: Array.from(r.team0Animals),
          team1Animals: Array.from(r.team1Animals),
          host: r.host,
          teamSize: r.teamSize,
          geometryVersion: r.geometryVersion,
          team0Formation: r.team0Formation,
          team1Formation: r.team1Formation,
          team0Name: r.team0Name,
          team1Name: r.team1Name,
          level: r.level,
          cupSide: r.cupSide,
        });

        prevPhase = r.phase;
      };
      c.db.game.onInsert((_ctx, r) => applyGame(r));
      c.db.game.onUpdate((_ctx, _o, r) => applyGame(r));

      // Commentary events.
      c.db.game_event.onInsert((ctx, r) => {
        if (!acceptsConnectionWorld(r.matchId)) return;
        useGameStore.getState().addEvent({
          id: Number(r.id),
          kind: r.kind,
          team: r.team,
          who: r.who,
          atMs: Number(r.atMs),
        });
        if (!eventSounds.accept(String(r.id), ctx.event.tag, Number(r.atMs), serverNowMs())) return;
        if (r.kind === 1) sfxTackle();
        else if (r.kind === 2) sfxSuper();
        else if (r.kind === 3) sfxKaboom();
        else if (r.kind === 4) sfxHattrick();
        else if (r.kind === 5) sfxRestart();
        // A corner or a goal kick means somebody just had a go.
        else if (r.kind === 6 || r.kind === 7) sfxNearMiss();
        else if (r.kind === 8) sfxFoul();
      });
      c.db.game_event.onDelete((_ctx, r) => {
        if (acceptsConnectionWorld(r.matchId)) useGameStore.getState().removeEvent(Number(r.id));
      });

      // Optional on older modules, like the leaderboard: a server without the World Cup
      // still plays friendlies.
      const cupSnap = (r: { identity: { toHexString(): string }; matchId: bigint; playing: boolean; nation: number; level: number; opponents: Uint8Array; scores: Uint8Array; state: number; titles: number }) => {
        if (c !== conn || epoch !== generation) return;
        useGameStore.getState().setCupRun({
          identity: r.identity.toHexString(), matchId: r.matchId.toString(10), playing: r.playing, nation: r.nation, level: r.level,
          opponents: Array.from(r.opponents), scores: Array.from(r.scores), state: r.state, titles: r.titles,
        });
      };
      c.db.cup_run_v1.onInsert((_ctx, r) => cupSnap(r));
      c.db.cup_run_v1.onUpdate((_ctx, _o, r) => cupSnap(r));
      c.subscriptionBuilder().subscribe(`SELECT * FROM cup_run_v1 WHERE identity = 0x${myHex} OR playing = true`);

      // Solo matches. Also optional on older modules, which simply have none.
      const trainingSnap = (r: { matchId: bigint; owner: { toHexString(): string }; mode: number; done: number }) => {
        if (c !== conn || epoch !== generation) return;
        useGameStore.getState().setTraining({ matchId: r.matchId.toString(10), owner: r.owner.toHexString(), mode: r.mode === SCRIMMAGE ? SCRIMMAGE : PRACTICE, done: r.done });
      };
      c.db.training_v1.onInsert((_ctx, r) => trainingSnap(r));
      c.db.training_v1.onUpdate((_ctx, _o, r) => trainingSnap(r));
      c.db.training_v1.onDelete((_ctx, r) => {
        if (c === conn && epoch === generation) useGameStore.getState().removeTraining(r.matchId.toString(10));
      });
      c.subscriptionBuilder().subscribe("SELECT * FROM training_v1");

      // Optional on older modules: its absence must not fail match/directory setup.
      const leaderboard = leaderboardSubscription(
        () => [...c.db.leaderboard_entry.iter()].map((row) => ({
          rank: row.rank, identity: row.identity.toHexString(), name: row.name,
          goals: row.goals, matches: row.matches, wins: row.wins,
        })),
        (rows) => useGameStore.getState().setLeaderboard(rows),
        () => c === conn && epoch === generation,
      );
      c.db.leaderboard_entry.onInsert(leaderboard.changed);
      c.db.leaderboard_entry.onUpdate(leaderboard.changed);
      c.db.leaderboard_entry.onDelete(leaderboard.changed);
      c.subscriptionBuilder().onApplied(leaderboard.applied)
        .onError(leaderboard.failed).subscribe("SELECT * FROM leaderboard_entry");

      const listingOf = (r: {
        matchId: bigint;
        phase: number;
        teamSize: number;
        connectedHumans: number;
        availableSlots: number;
        createdMs: bigint;
        expiryDeadlineMs: bigint;
      }): MatchListingLite => ({
        matchId: r.matchId.toString(10),
        phase: r.phase,
        teamSize: r.teamSize,
        connectedHumans: r.connectedHumans,
        availableSlots: r.availableSlots,
        createdMs: Number(r.createdMs),
        expiryDeadlineMs: Number(r.expiryDeadlineMs),
      });
      c.db.match_listing.onInsert((_ctx, r) => {
        if (c === conn && epoch === generation) useGameStore.getState().upsertMatchListing(listingOf(r));
      });
      c.db.match_listing.onUpdate((_ctx, _old, r) => {
        if (c === conn && epoch === generation) useGameStore.getState().upsertMatchListing(listingOf(r));
      });
      c.db.match_listing.onDelete((_ctx, r) => {
        if (c !== conn || epoch !== generation) return;
        const decimal = r.matchId.toString(10);
        useGameStore.getState().removeMatchListing(decimal);
        if (desiredMatchId === r.matchId) {
          desiredMatchId = null;
          void queueSelection(null, "Match closed").then((ok) => {
            if (ok) replaceBrowserUrl(matchUrl(window.location.href, null));
          });
        }
      });

      c.subscriptionBuilder().onApplied(() => {
        if (epoch !== generation || c !== conn) return;
        baseReady = true;
        if (desiredMatchId != null) void queueSelection(desiredMatchId);
      }).onError((ctx) => {
        if (epoch !== generation) return;
        useGameStore.getState().setStatus("error", ctx.event?.message ?? "Directory subscription failed");
        onConnectionLost();
        c.disconnect();
      }).subscribe([
        "SELECT * FROM match_listing",
        // Caller-scoped view: necessary even when the rendered world is another
        // invite. It exposes no other identity or additional player/world rows.
        "SELECT * FROM my_match_membership",
      ]);
      // NOTE: we do NOT auto-join here — the lobby UI calls joinMatch() so the
      // player can choose to play or spectate.
    })
    .onDisconnect(() => {
      if (epoch !== generation) return;
      useGameStore.getState().setStatus("disconnected");
      onConnectionLost();
    })
    .onConnectError((_ctx, err) => {
      if (epoch !== generation) return;
      // Browsers hide WebSocket handshake details in a plain Event. Stringifying
      // it produces "[object Event]", which gives a player no useful recovery cue.
      const message = err?.message?.trim() || "Could not reach the game server. Reconnecting…";
      failures++;
      authPaused = !!savedToken && isAuthenticationFailure(message);
      useGameStore.getState().setAuthRecovery(!!savedToken && (authPaused || failures >= 3));
      useGameStore.getState().setStatus("error", message);
      const previous = conn;
      onConnectionLost();
      previous?.disconnect();
    })
    .build();

  return conn;
}

export function retryConnection(): void {
  const status = useGameStore.getState().status;
  if (status === "connecting" && (conn != null || reconnectTimer != null)) return;
  authPaused = false;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const previous = conn;
  onConnectionLost(false);
  useGameStore.getState().setStatus("connecting");
  previous?.disconnect();
  connect();
}

export function useNewIdentity(): void {
  const token = storageGet(TOKEN_KEY);
  // If a backup cannot be preserved, refuse to destroy the previous credentials.
  if (token && !storageSet(`${TOKEN_KEY}.backup.${Date.now()}`, token)) {
    useGameStore.getState().setActionError("Could not preserve your previous identity. Allow browser storage, then retry.");
    return;
  }
  try { window.localStorage.removeItem(TOKEN_KEY); } catch { return; }
  useGameStore.getState().setAuthRecovery(false);
  retryConnection();
}

// ---- Lobby actions ----

const NAME_KEY = "fluffa.name";

export function joinMatch(name: string): Promise<boolean> {
  // C1: remember the name so a mid-match disconnect can offer a one-tap rejoin (the server's
  // join() has no phase gate and re-seats you into an open AI slot immediately).
  if (typeof window !== "undefined" && name) {
    try {
      window.localStorage.setItem(NAME_KEY, name);
    } catch {}
  }
  const state = useGameStore.getState();
  const matchId = activeMatchId;
  const blocked = !conn
    ? "Reconnect before joining the match."
    : matchId == null
      ? "Select a match before joining."
      : joinBlockReason(state.status, state.selectedMatchId, state.worldStatus);
  return runJoinRequest(
    blocked,
    () => {
      const c = conn!;
      const epoch = generation;
      const target = matchId!;
      // Serialize membership changes with world selection. A later selection can
      // cancel this intent immediately through desiredMatchId, even while one
      // of the server-authorized transition reducers is still in flight.
      const isCurrent = () => c === conn && epoch === generation && baseReady
        && activeMatchId === target && desiredMatchId === target
        && useGameStore.getState().worldStatus === "ready";
      const performJoin = async () => {
        if (!isCurrent()) return false;
        resetPlayerAuthority(true);
        const member = c.db.my_match_membership.iter().next().value;
        let joined = false;
        const succeeded = await submitMembershipTransition(async () => {
          joined = await joinWithMembershipRecovery({
            targetMatchId: target,
            membershipMatchId: member?.matchId ?? null,
            isCurrent,
            claim: (id) => c.reducers.joinMatch({ matchId: id, name }),
            leave: (id) => c.reducers.leaveMatch({ matchId: id }),
            join: (id) => c.reducers.joinMatch({ matchId: id, name }),
          });
        });
        return succeeded && joined;
      };
      selectionSerial = selectionSerial.then(performJoin, performJoin);
      return selectionSerial;
    },
    state.setActionError,
  );
}

/** True once the match list has arrived; creating or opening a match is refused before that. */
export function directoryReady(): boolean {
  return conn !== null && baseReady;
}

export function createMatch(): Promise<boolean> {
  if (!conn || !baseReady) return Promise.resolve(false);
  useGameStore.getState().setActionError(null);
  return submit(() => conn!.reducers.createMatch({}));
}

/** Open a practice or scrimmage of my own and step onto its pitch. */
export async function startTraining(mode: TrainingMode): Promise<boolean> {
  if (!conn || !baseReady) return false;
  useGameStore.getState().setActionError(null);
  // Leave the last one tidily first, or its closing would look like being thrown out of a match.
  if (activeMatchId != null && !(await selectMatch(null))) return false;
  const c = conn, before = selectionRequests;
  if (!c || !(await submitMembershipTransition(() => c.reducers.startTraining({ mode, name: lastJoinedName() ?? "Player" })))) return false;
  const mine = Object.values(useGameStore.getState().trainings).filter((row) => row.owner === myHex).map((row) => BigInt(row.matchId));
  if (!mine.length) return false;
  myTraining = mine.reduce((a, b) => a > b ? a : b);
  // They went somewhere else meanwhile (Back, an invitation): that wins, and the new pitch is given up.
  if (selectionRequests !== before) { const id = myTraining; void submit(() => c.reducers.leaveMatch({ matchId: id })); return false; }
  return selectMatch(myTraining);
}

export function skipLesson(lesson: number): void {
  if (conn) submit(() => conn!.reducers.skipLesson({ lesson }));
}

export function leaveForDiscovery(): Promise<boolean> {
  return selectMatch(null);
}

/** The last name this browser joined with, if any (used for the mid-match rejoin prompt). */
export function lastJoinedName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
}

/** Actual lobby interaction, never an idle timer: editing a draft must not auto-ready its owner. */
export function noteLobbyActivity(): void {
  const state = useGameStore.getState();
  const now = Date.now();
  if (!conn || state.status !== "connected" || state.myPlayerId == null || state.phase !== 0 || now - lastLobbyActivityMs < 1000) return;
  lastLobbyActivityMs = now;
  submit(() => conn!.reducers.setInput({ inX: 0, inZ: 0, sprint: false }));
}

export function setTeam(team: number): void {
  if (conn) submit(() => conn!.reducers.setTeam({ team }));
}

export function setTeamCountry(country: number): void {
  if (conn) submit(() => conn!.reducers.setTeamCountry({ country }));
}

export function setTeamRoster(animals: number[], kit: number, teamName: string): Promise<boolean> {
  if (!conn) {
    useGameStore.getState().setActionError("Reconnect before saving your squad.");
    return Promise.resolve(false);
  }
  useGameStore.getState().setActionError(null);
  return submit(() => conn!.reducers.setTeamRoster({ animals: new Uint8Array(animals), kit, teamName }));
}

export function setHost(host: number): void {
  if (conn) submit(() => conn!.reducers.setHost({ host }));
}

export function setTeamSize(size: number): void {
  if (conn) submit(() => conn!.reducers.setTeamSize({ size }));
}

export function setLevel(level: number): void {
  if (conn) submit(() => conn!.reducers.setLevel({ level }));
}

/** Start a World Cup run, or carry on with the unfinished one. */
export function enterCup(fresh: boolean): void {
  if (conn) submit(() => conn!.reducers.enterCup({ fresh }));
}

export function leaveCup(): void {
  if (conn) submit(() => conn!.reducers.leaveCup({}));
}

export function setTeamFormation(formation: number): Promise<boolean> {
  if (!conn) {
    useGameStore.getState().setActionError("Reconnect before choosing a formation.");
    return Promise.resolve(false);
  }
  return submit(() => conn!.reducers.setTeamFormation({ formation }));
}

export function setReady(ready: boolean): void {
  if (conn) submit(() => conn!.reducers.setReady({ ready }));
}

export function sendChat(text: string): void {
  const matchId = activeMatchId;
  if (conn && matchId != null) submit(() => conn!.reducers.chatMatch({ matchId, text }));
}

export function slide(): void {
  if (!canControl()) return;
  if (conn) submit(() => conn!.reducers.slide({}));
}

/** The server requires a live, eligible controlled athlete. */
export function canSwitchPlayer(): boolean { return canControl(); }
let switchingGeneration: number | null = null;
export async function switchPlayer(): Promise<boolean> {
  if (!canSwitchPlayer()) return false;
  const epoch = generation;
  switchingGeneration = epoch;
  useGameStore.getState().setActionError(null);
  interruptInput();
  try { return await submit(() => conn!.reducers.switchPlayer({})); }
  finally {
    if (switchingGeneration === epoch) switchingGeneration = null;
    if (generation === epoch) { interruptInput(); payMovementOwed(); }
  }
}

export function dash(): void {
  if (!canControl()) return;
  if (conn) submit(() => conn!.reducers.dash({}));
}

export function startFoul(): void {
  if (!canControl()) return;
  const hold = input.beginFoulHold();
  if (passing) heldSincePass = true;
  const epoch = generation;
  if (conn) void submit(() => conn!.reducers.startFoul({})).then(ok => {
    if (!ok && epoch === generation && input.rejectFoulHold(hold)) {
      endFoulCharge();
    }
  });
}

export function releaseFoul(): void {
  const held = input.endFoulHold();
  if (!held) return;
  if (!canControl()) return;
  if (conn) submit(() => conn!.reducers.releaseFoul({}));
}

export function sendEmote(kind: number): void {
  const state = useGameStore.getState();
  const me = state.roster.find(p => p.id === state.myPlayerId);
  if (state.status !== "connected" || !me?.isMe || me.red) return;
  if (conn) submit(() => conn!.reducers.emote({ kind }));
}

// ---- Intent senders (called from input handling) ----

export function sendInput(inX: number, inZ: number, sprint: boolean, source: InputSource = "keyboard"): void {
  input.set(source, { x: inX, z: inZ, sprint });
  transmitInput();
}

export function cancelActions(): void {
  resetLocalInput();
  if (conn && useGameStore.getState().myPlayerId != null) submit(() => conn!.reducers.cancelActions({}));
}

export function kick(): void {
  if (!canControl()) return;
  if (conn) submit(() => conn!.reducers.kick({}));
}

export function pass(): void {
  if (!canControl()) return;
  if (conn) submitPass(() => conn!.reducers.pass({}));
}

export function throughBall(): void {
  if (!canControl()) return;
  if (conn) submitPass(() => conn!.reducers.throughBall({}));
}

export function lob(): void {
  if (!canControl()) return;
  if (conn) submit(() => conn!.reducers.lob({}), sfxKick);
}

export function startCharge(): void {
  if (!canControl()) return;
  const hold = input.beginKickHold();
  if (passing) heldSincePass = true;
  const epoch = generation;
  if (conn) void submit(() => conn!.reducers.startCharge({})).then(ok => {
    if (!ok && epoch === generation && input.rejectKickHold(hold)) {
      endCharge();
    }
  });
}

/** Let the held shot go, bending it by `spin` (-1 to 1, positive from +x towards +z) and lifting it if asked. */
export function releaseKick(spin = 0, lift = false): void {
  const held = input.endKickHold();
  if (!held) return;
  if (!canControl()) return;
  if (conn) submit(() => spin || lift ? conn!.reducers.shapedKick({ spin, lift }) : conn!.reducers.releaseKick({}), sfxKick);
}
