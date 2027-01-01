"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  connect,
  canControl,
  cancelActions,
  retryConnection,
  useNewIdentity,
  sendInput,
  pass,
  throughBall,
  lob,
  startCharge,
  releaseKick,
  slide,
  dash,
  canSwitchPlayer,
  switchPlayer,
  startFoul,
  releaseFoul,
  sendEmote,
  joinMatch,
  leaveForDiscovery,
  selectMatch,
  lastJoinedName,
} from "@/net/spacetime";
import { useGameStore, useTraining } from "@/state/gameStore";
import { matchIdFromSearch, matchUrl } from "@/state/matchSelection";
import { getCam, zoomBy, orbit, resetCam } from "@/state/cameraControls";
import {
  isGameplayShortcutTarget,
  isPitchExitShortcut,
  isPlainTab,
  tabBelongsToGame,
  shouldCancelActionsForFocus,
} from "@/state/controlPolicy";
import { pushBrowserUrl, subscribeBrowserLocation, browserHref, serverHref } from "@/state/browserLocation";
import { configuredDeveloperView, configuredDiagnosticBuildEnabled } from "@/state/developerView";
import { screenToGround } from "@/state/inputState";
import { beginCharge, endCharge, heldShape, shapeCharge, beginFoulCharge, endFoulCharge } from "@/state/charge";
import { loadedSpin } from "@/scene/curlAim";
import { MOVES, actionKey, boundTo, keyCode, useBindings, type Action } from "@/state/bindings";
import { ShapeKeys } from "@/state/shapeKeys";
import { resumeAudio } from "@/state/sfx";
import { companyIn } from "@/state/lobbyCompany";
import { joinBlockReason } from "@/state/sessionPolicy";
import { Lobby } from "@/scene/Lobby";
import { GamepadControls } from "@/scene/GamepadControls";
import { controlsOpen } from "@/scene/controlsOpen";
import { ControlsButton, ControlsPanel } from "@/scene/ControlsPanel";
import { TouchControls, useTouchLayout } from "@/scene/TouchControls";
import { BallArrow } from "@/scene/BallArrow";
import { ChatPanel } from "@/scene/ChatPanel";
import { StreamQR } from "@/scene/StreamQR";
import { CommentaryTicker } from "@/scene/CommentaryTicker";
import { KeyGuide, MatchHud, PlayerBar } from "@/scene/hud/MatchHud";
import { Minimap } from "@/scene/Minimap";
import { EmoteBar } from "@/scene/EmoteBar";
import { MatchBrowser } from "@/scene/MatchBrowser";
import { FriendNameStep, LandingOnboarding } from "@/scene/LandingOnboarding";
import { TrainingStart } from "@/scene/TrainingChoices";
import { Lessons } from "@/scene/hud/Lessons";
import { Logo } from "@/scene/hud/Logo";
import { MusicButton, SoundButton } from "@/scene/hud/SoundButton";
import { useKeepSeat } from "@/scene/useKeepSeat";
import { useQuickPlay } from "@/scene/useQuickPlay";
import { InviteButton } from "@/scene/Invite";
import { useCommitProbe } from "@/state/useCommitProbe";
import { ConnectionNotice } from "@/scene/ConnectionNotice";

const Scene = dynamic(() => import("@/scene/Scene"), { ssr: false });
const FrameCapturePanel = configuredDiagnosticBuildEnabled() ? dynamic(() => import("@/scene/stadium/FrameCapturePanel"), { ssr: false }) : null;

const INVALID_INVITE_NOTICE = "Invalid invite link. Paste a Fluffa invite or enter the exact match number.";

/** On a phone the emotes, camera and sound wait behind one button, so nothing covers the play. */
function ToolsButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button type="button" onClick={onToggle} aria-expanded={open} aria-label="Emotes, camera and sound"
    className="fluffa-tools fluffa-glass absolute z-30 h-11 w-11 items-center justify-center rounded-full text-xl font-black leading-none text-white">
    <span aria-hidden="true">{open ? "×" : "•••"}</span>
  </button>;
}

/** Marks the pitch once the mouse has been still for a while, so CSS can clear the picture. Never re-renders. */
function usePointerRest() {
  useEffect(() => {
    let timer = 0;
    const rest = () => document.getElementById("fluffa-game")?.setAttribute("data-pointer-rest", "");
    const wake = () => {
      document.getElementById("fluffa-game")?.removeAttribute("data-pointer-rest");
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, 4000);
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => { window.clearTimeout(timer); window.removeEventListener("pointermove", wake); window.removeEventListener("pointerdown", wake); };
  }, []);
}

// On-screen camera controls (also enables zoom/orbit on touch, where there's no wheel).
function CameraButtons({ touch, playing }: { touch: boolean; playing: boolean }) {
  const training = useTraining();
  const btn =
    "fluffa-glass flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold text-white transition active:scale-95";
  const resetKey = useBindings(state => actionKey("camera", state));
  const rot = (d: number) => {
    orbit(d, 0);
  };
  return (
    <div className="pointer-events-auto absolute fluffa-camera top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1.5">
      <button type="button" className={btn} onClick={() => zoomBy(4)} title="Zoom in" aria-label="Zoom in">
        +
      </button>
      <button type="button" className={btn} onClick={() => zoomBy(-4)} title="Zoom out" aria-label="Zoom out">
        −
      </button>
      <div className="flex gap-1.5">
        <button type="button" className={btn} onClick={() => rot(-0.45)} title="Rotate left" aria-label="Rotate left">
          ⟲
        </button>
        <button type="button" className={btn} onClick={() => rot(0.45)} title="Rotate right" aria-label="Rotate right">
          ⟳
        </button>
      </div>
      <button type="button" className={btn} onClick={() => resetCam()} title={`Reset view (${resetKey})`} aria-label="Reset view">
        ⌖
      </button>
      <div className="flex gap-1.5">
        <SoundButton />
        <MusicButton />
      </div>
      <ControlsButton />
      {touch && playing && !training && <InviteButton className="fluffa-glass min-h-11 rounded-xl px-2.5 text-xs font-bold text-white" />}
    </div>
  );
}

export default function Home() {
  useCommitProbe('Home');
  usePointerRest();
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const developerView = configuredDeveloperView(href);
  const switchKey = useBindings(state => actionKey("switch", state));
  const status = useGameStore((s) => s.status);
  const matchNotice = useGameStore((s) => s.matchNotice);
  const [browsing, setBrowsing] = useState(false);
  const { starting: quickPlay, naming, playNow, playWithFriend, cancelNaming } = useQuickPlay();
  useKeepSeat();
  const [chatOpen, setChatOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const phase = useGameStore((s) => s.phase);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const [watchingMatchId, setWatchingMatchId] = useState<string | null>(null);
  const training = useTraining(), identity = useGameStore(s => s.identity);
  // A dropped line can come back before the server misses it: the pitch is still mine, so take my place again.
  const lostMyPlace = useGameStore(s => s.worldStatus === "ready" && s.myPlayerId == null) && training != null && training.owner === identity;
  useEffect(() => { if (lostMyPlace) void joinMatch(lastJoinedName() ?? "Player"); }, [lostMyPlace]);
  const authRecovery = useGameStore(s => s.authRecovery);
  const actionError = useGameStore(s => s.actionError);
  const selectedMatchId = useGameStore((s) => s.selectedMatchId);
  const worldStatus = useGameStore((s) => s.worldStatus);
  const joinBlocked = joinBlockReason(status, selectedMatchId, worldStatus);
  // On touch / narrow layouts the consolidated TouchControls pad owns DASH+FOUL,
  // so hide the standalone desktop chips there to stop the two clusters overlapping.
  const touch = useTouchLayout();

  useEffect(() => {
    connect();
    const applyRoute = () => {
      const search = new URLSearchParams(window.location.search);
      const values = search.getAll("match");
      const id = values.length === 1 ? matchIdFromSearch(window.location.search) : null;
      const invalid = search.has("match") && (id == null || values.length !== 1);
      void selectMatch(id, invalid ? INVALID_INVITE_NOTICE : null);
    };
    applyRoute();
    window.addEventListener("popstate", applyRoute);

    const nudge = () => window.dispatchEvent(new Event("resize"));
    requestAnimationFrame(nudge);
    const nudgeTimers = [80, 300, 700, 1200].map((d) => setTimeout(nudge, d));

    // Keys being held, and what each was doing when it went down.
    const pressed = new Map<string, Action>();
    const shapeKeys = new ShapeKeys();
    let charging = false;
    let shotKey = "";
    let fouling = false;
    let foulKey = "";
    let lastSent = "";
    const recompute = () => {
      let x = 0;
      let z = 0;
      let sprint = false;
      for (const action of pressed.values()) {
        const m = MOVES[action];
        if (m) {
          x += m[0];
          z += m[1];
        } else if (action === "sprint") sprint = true;
      }
      const world = screenToGround(x, z, getCam().yaw);
      x = world.x;
      z = world.z;

      const len = Math.hypot(x, z);
      if (len > 0) {
        x /= len;
        z /= len;
      }
      const sig = `${x.toFixed(3)},${z.toFixed(3)},${sprint}`;
      if (sig !== lastSent) {
        lastSent = sig;
        sendInput(x, z, sprint);
      }
    };

    // Global game keys belong to the pitch. Focused controls retain native keyboard
    // activation and cannot accidentally dispatch a gameplay reducer.
    const gameplayFocused = () => {
      const ae = document.activeElement as HTMLElement | null;
      return isGameplayShortcutTarget(ae?.tagName ?? null, ae?.id ?? null);
    };

    const down = (e: KeyboardEvent) => {
      // The Controls panel can lose its focus to the page, when the button in focus is switched off.
      if (!gameplayFocused() || controlsOpen()) return;
      const k = e.key.toLowerCase();
      const pitchFocused = document.activeElement?.id === "fluffa-game";
      const { myPlayerId: seat, phase: now } = useGameStore.getState();
      const ownsTab = tabBelongsToGame(seat != null, now);
      if (isPitchExitShortcut(k, pitchFocused || ownsTab)) {
        const entry = document.querySelector<HTMLElement>("[data-fluffa-ui-entry]");
        if (entry) {
          e.preventDefault();
          entry.focus();
        }
        return;
      }
      // During a match Tab never reaches the browser, whatever it does here: it would move focus off the pitch.
      const { keys } = useBindings.getState();
      if (e.key === "Tab") {
        // Option held for lift still counts; a real Alt+Tab never reaches the page.
        if (!ownsTab || !(isPlainTab(e) || (e.altKey && !e.ctrlKey && !e.metaKey && boundTo(keys, "Alt")))) return;
        e.preventDefault();
      }
      // Ctrl, Command and Alt make a browser shortcut, not a move, unless the player has given that key a job.
      if (e.metaKey || (e.ctrlKey && !boundTo(keys, "Control")) || (e.altKey && !boundTo(keys, "Alt"))) return;
      const code = keyCode(e), bound = boundTo(keys, code);
      if (!bound) return;
      const { action } = bound, move = MOVES[action];
      // Keys like / and ' open the browser's search, and Space scrolls.
      if (seat != null || move || action === "sprint") e.preventDefault();
      // Held with the kick, before or after it starts, these put spin or lift on it. Alone they do nothing.
      if (action === "addSpin" || action === "addLift") {
        pressed.set(code, action);
        if (charging) shapeCharge(action === "addSpin" ? { side: "auto" } : { lift: true });
        return;
      }
      if (action.startsWith("emote")) {
        sendEmote(Number(action.slice(5)));
        return;
      }
      if (action === "switch") {
        if (!e.repeat && canSwitchPlayer()) void switchPlayer();
        return;
      }
      // While a shot is held, the arrows (or WASD, for whoever runs with the arrows) put spin and lift on it.
      const shaped = shapeKeys.down(code, move ? { move, set: bound.set } : null, charging);
      if (shaped) {
        shapeCharge(shaped);
        return;
      }
      // Directions count from the moment they are held, even if there is nobody to steer for another second.
      if (move || action === "sprint") {
        if (!pressed.has(code)) {
          pressed.set(code, action);
          recompute();
        }
      }
      if (!canControl()) return;
      resumeAudio();
      switch (action) {
        // Spin is a shot of its own; pressing it while a kick is held puts the spin on that shot instead.
        case "kick":
        case "spin":
          if (!charging) {
            charging = true;
            shotKey = code;
            const added = [...pressed.values()];
            beginCharge(action === "spin" || added.includes("addSpin") ? "auto" : 0, added.includes("addLift"));
            startCharge();
          } else if (action === "spin") shapeCharge({ side: "auto" });
          return;
        case "pass": pass(); return;
        case "through": throughBall(); return;
        case "lob":
          if (charging) shapeCharge({ lift: true });
          else lob();
          return;
        case "slide": slide(); return;
        case "dash": dash(); return;
        case "foul":
          if (!fouling) {
            fouling = true;
            foulKey = code;
            beginFoulCharge();
            startFoul();
          }
      }
    };
    const up = (e: KeyboardEvent) => {
      // C5: ALWAYS process key-*releases*, even while typing — otherwise focusing the chat/name
      // input mid-hold swallows the keyup and the player runs (or a charge stays armed) forever.
      const code = keyCode(e);
      // Letting go of Alt would otherwise move the focus to the browser's menu on Windows.
      if (pressed.has(code) && code === "Alt") e.preventDefault();
      if (charging && code === shotKey) {
        charging = false;
        const spin = loadedSpin(), lift = !!heldShape()?.lift;
        endCharge();
        releaseKick(spin, lift);
      }
      if (fouling && code === foulKey) {
        fouling = false;
        endFoulCharge();
        releaseFoul();
      }
      shapeKeys.up(code);
      if (pressed.delete(code)) recompute();
    };

    const resetHeld = () => {
      pressed.clear();
      charging = false;
      fouling = false;
      lastSent = "";
      endCharge();
      endFoulCharge();
    };
    const resetCharge = () => { charging = false; fouling = false; };
    // Cancelling focus must not accidentally release a charged shot or foul.
    const onBlur = () => cancelActions();
    const onVisibility = () => { if (document.hidden) cancelActions(); };
    const onFocus = () => {
      const ae = document.activeElement as HTMLElement | null;
      if (shouldCancelActionsForFocus(ae?.tagName ?? null, ae?.id ?? null)) cancelActions();
    };
    window.addEventListener("fluffa-input-reset", resetHeld);
    window.addEventListener("fluffa-charge-reset", resetCharge);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("focusin", onFocus);

    const onRecompute = () => recompute();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", onBlur);
    window.addEventListener("fluffa-recompute", onRecompute);
    return () => {
      nudgeTimers.forEach(clearTimeout);
      window.removeEventListener("popstate", applyRoute);
      window.removeEventListener("fluffa-input-reset", resetHeld);
      window.removeEventListener("fluffa-charge-reset", resetCharge);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("focusin", onFocus);
      cancelActions();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("fluffa-recompute", onRecompute);
    };
  }, []);

  const inWorld = selectedMatchId != null && worldStatus === "ready";
  // Taking a place ends watching for good, however it was taken.
  if (watchingMatchId !== null && (myPlayerId != null || watchingMatchId !== selectedMatchId)) setWatchingMatchId(null);
  const watching = myPlayerId == null && selectedMatchId != null && watchingMatchId === selectedMatchId;
  const showLobby = inWorld && phase === 0 && !watching && !quickPlay;
  const spectating = myPlayerId == null && (watching || phase >= 1);
  const offerPlace = inWorld && spectating && !watching && !quickPlay && !training;

  return (
    <>
    <main
      id="fluffa-game"
      data-fluffa-hide-hud={developerView.hideHud && inWorld && phase >= 1 ? "true" : undefined}
      data-chat-open={chatOpen ? "true" : undefined}
      data-tools-open={toolsOpen ? "true" : undefined}
      tabIndex={0}
      aria-label="Game pitch"
      aria-keyshortcuts="Escape"
      aria-describedby="fluffa-pitch-help"
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).tagName === "CANVAS") event.currentTarget.focus({ preventScroll: true });
      }}
      // Clicking these with a mouse must not take the keyboard, and the keys being held, off the pitch.
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).closest(".fluffa-camera, .fluffa-emotes, .fluffa-tools, .fluffa-lesson, .fluffa-tries")) event.preventDefault();
      }}
      data-moment={inWorld && phase >= 3 ? "" : undefined}
      className="relative overflow-hidden bg-[#121b2e] focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-amber-300"
      style={{ width: "100%", height: "100dvh" }}
    >
      <GamepadControls />
      <ControlsPanel />
      <span data-fluffa-hud-essential id="fluffa-pitch-help" className="sr-only">Game pitch. {switchKey} switches your player during live play. Press Escape to move to the game controls.</span>
      {inWorld && !showLobby && <h1 data-fluffa-hud-essential className="sr-only">FLUFFA match</h1>}
      {(inWorld || selectedMatchId == null) && <div data-fluffa-scene className="absolute inset-0 z-0 isolate"><Scene /></div>}

      {inWorld && <MatchHud />}
      {inWorld && <Lessons />}
      <TrainingStart />

      {inWorld && (
        <div data-fluffa-hud-essential className="absolute left-3 right-3 top-[calc(var(--fluffa-safe-top)+12px)] z-40 mx-auto max-w-xl">
          <ConnectionNotice status={status} onRetry={retryConnection} />
        </div>
      )}

      {selectedMatchId != null && (
        <button
          type="button"
          data-fluffa-hud-essential
          data-fluffa-ui-entry
          onClick={() => { setBrowsing(!training); void leaveForDiscovery().then((ok) => {
            if (ok || useGameStore.getState().selectedMatchId == null) pushBrowserUrl(matchUrl(window.location.href, null));
          }); }}
          data-lobby={showLobby ? "" : undefined}
          className="absolute fluffa-matches min-h-11 z-30 fluffa-glass rounded-full px-4 py-1.5 text-xs font-bold text-white transition"
        >
          {training ? "← Leave" : "← Matches"}
        </button>
      )}
      {inWorld && myPlayerId != null && !showLobby && !touch && !training && (
        <InviteButton className="fluffa-invite-play fluffa-glass absolute z-30 min-h-11 rounded-full px-4 py-1.5 text-xs font-bold text-white transition" />
      )}

      {authRecovery && (
        <div data-fluffa-hud-essential className="absolute left-1/2 top-28 z-40 w-[min(90vw,440px)] -translate-x-1/2 rounded-xl bg-black/90 p-4 text-sm text-white">
          <p>Your saved identity could not connect. Retrying preserves your profile. Starting a new identity will use a separate profile; your previous sign-in will be kept on this device.</p>
          <div className="mt-3 flex gap-3">
            <button type="button" disabled={status === "connecting"} className="min-h-11 rounded bg-emerald-700 px-3 py-2 disabled:cursor-wait disabled:opacity-50" onClick={retryConnection}>{status === "connecting" ? "Connecting…" : "Retry saved identity"}</button>
            <button type="button" disabled={status === "connecting"} className="min-h-11 rounded border border-white/40 px-3 py-2 disabled:cursor-wait disabled:opacity-50" onClick={useNewIdentity}>Start new identity</button>
          </div>
        </div>
      )}
      {actionError && !showLobby && (
        <div data-fluffa-hud-essential className="absolute left-1/2 top-24 z-40 max-w-[90vw] -translate-x-1/2 rounded-xl bg-rose-950 px-4 py-2 text-sm text-white">
          <p role="alert">{actionError}</p>
          <button type="button" onClick={() => useGameStore.getState().setActionError(null)} className="min-h-11 underline">Dismiss</button>
        </div>
      )}

      {inWorld && myPlayerId != null && !showLobby && <p className="fluffa-rotate pointer-events-none absolute left-3 top-[calc(var(--fluffa-safe-top)+12px)] max-w-[55%] text-xs text-emerald-100/80">More room to play in landscape. Portrait works too.</p>}
      {inWorld && myPlayerId != null && !showLobby && <PlayerBar touch={touch} />}
      {inWorld && myPlayerId != null && !showLobby && !touch && <KeyGuide />}

      {myPlayerId != null && !showLobby && <BallArrow />}
      {myPlayerId != null && !showLobby && <TouchControls />}
      {inWorld && !training && phase >= 2 && phase <= 4 && !offerPlace && (
        <ChatPanel key={myPlayerId != null ? "playing" : "watching"} avoidActionPad={myPlayerId != null} onOpenChange={setChatOpen} />
      )}
      {spectating && <StreamQR />}
      {inWorld && <CommentaryTicker />}
      {myPlayerId != null && !showLobby && <Minimap />}
      {myPlayerId != null && !showLobby && <EmoteBar />}
      {inWorld && !showLobby && <CameraButtons touch={touch} playing={myPlayerId != null} />}
      {touch && inWorld && !showLobby && <ToolsButton open={toolsOpen} onToggle={() => setToolsOpen(open => !open)} />}

      {/* C1: joining has no phase gate: the server seats anyone straight into an open AI slot,
          whether they are coming back or have just opened a friend's link. */}
      {offerPlace && <JoinInPlay blocked={joinBlocked} onWatch={() => setWatchingMatchId(selectedMatchId)} />}
      {spectating && watching && (
        <button type="button" data-fluffa-hud-essential onClick={() => setWatchingMatchId(null)} className="fluffa-cta fluffa-stop-watching absolute z-30">
          {phase === 0 ? "Join the lobby" : "Join this match"}
        </button>
      )}

      {(!inWorld || showLobby) && <div className="fluffa-sound absolute z-40"><ControlsButton /><MusicButton /><SoundButton /></div>}
      {showLobby && <Lobby onWatch={() => setWatchingMatchId(selectedMatchId)} />}
      {quickPlay && (!inWorld || phase === 0) && (
        <div data-fluffa-hud-essential className="fluffa-menu fluffa-front absolute inset-0 z-30">
          <div className="fluffa-front-column">
            <Logo size={88} />
            <p role="status" className="fluffa-front-pitch">Setting up your match…</p>
            <ConnectionNotice status={status} onRetry={retryConnection} />
          </div>
        </div>
      )}
      {selectedMatchId == null && !quickPlay && (naming ? <FriendNameStep onName={playWithFriend} onBack={cancelNaming}
        connectionNotice={<ConnectionNotice status={status} onRetry={retryConnection} />} /> : browsing ? <MatchBrowser onHome={() => setBrowsing(false)} /> : (
        <LandingOnboarding onPlayNow={playNow} onPlayWithFriend={() => playWithFriend()} onBrowse={() => setBrowsing(true)} onJoin={(id) => {
          setBrowsing(true);
          pushBrowserUrl(matchUrl(window.location.href, id));
          void selectMatch(id);
        }} connectionNotice={<>
          {matchNotice && <p role="status" className="fluffa-panel p-3 text-sm">{matchNotice}</p>}
          <ConnectionNotice status={status} onRetry={retryConnection} />
        </>} />
      ))}
      {selectedMatchId != null && worldStatus !== "ready" && !quickPlay && (
        <MatchLoading key={selectedMatchId} matchId={selectedMatchId} status={status} onBack={() => {
          setBrowsing(true);
          void leaveForDiscovery().then(ok => {
            if (ok || useGameStore.getState().selectedMatchId == null) pushBrowserUrl(matchUrl(window.location.href, null));
          });
        }} />
      )}
    </main>
    {FrameCapturePanel && developerView.performancePanel && <FrameCapturePanel />}
    </>
  );
}

/** Step into a match that is already being played. */
function JoinInPlay({ blocked, onWatch }: { blocked: string | null; onWatch: () => void }) {
  const [name, setName] = useState(() => lastJoinedName() ?? "");
  const roster = useGameStore((s) => s.roster);
  const people = companyIn(roster, null).map((p) => p.name).filter((n) => n !== "Player");
  return <section data-fluffa-hud-essential aria-labelledby="join-in-play-title" className="fluffa-menu fluffa-panel fluffa-join-in-play absolute z-30">
    <h2 id="join-in-play-title">{people.length > 1 ? `${people[0]} and ${people.length - 1} more are already playing` : people.length ? `${people[0]} is already playing` : "This match is under way"}</h2>
    <p>Step in now and take over from a computer player.</p>
    <form className="fluffa-lobby-join" onSubmit={(event) => { event.preventDefault(); void joinMatch(name.trim() || "Player"); }}>
      <label htmlFor="fluffa-player-name">Player name</label>
      <input id="fluffa-player-name" name="playerName" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name"
        autoComplete="nickname" enterKeyHint="go" maxLength={20} className="fluffa-field" />
      <button type="submit" disabled={blocked !== null} title={blocked ?? undefined} className="fluffa-cta">Join this match</button>
      <button type="button" onClick={onWatch} className="fluffa-ghost">Just watch</button>
    </form>
  </section>;
}

function MatchLoading({ matchId, status, onBack }: {
  matchId: string;
  status: import("@/state/gameStore").ConnStatus;
  onBack: () => void;
}) {
  const [takingLonger, setTakingLonger] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTakingLonger(true), 15_000);
    return () => clearTimeout(timer);
  }, []);
  return <div data-fluffa-hud-essential className="fluffa-menu fluffa-overlay absolute inset-0 z-10 flex items-center justify-center">
    <section aria-labelledby="match-loading-title" className="fluffa-panel w-full max-w-md space-y-4 p-6">
      <h1 id="match-loading-title" className="text-xl font-bold break-words">Opening match {matchId}</h1>
      <p role="status">Loading the pitch and teams…</p>
      <ConnectionNotice status={status} onRetry={retryConnection} />
      {takingLonger && <p role="status" className="text-sm">This is taking longer than usual. You can retry the connection or return to the match list.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onBack} className="fluffa-ghost">Back to matches</button>
        {takingLonger && <button type="button" disabled={status === "connecting"} onClick={retryConnection} className="fluffa-cta">{status === "connecting" ? "Connecting…" : "Retry connection"}</button>}
      </div>
    </section>
  </div>;
}
