"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as RPE,
  type ReactNode,
} from "react";
import {
  sendInput,
  canControl,
  cancelActions,
  startCharge,
  releaseKick,
  pass,
  throughBall,
  lob,
  slide,
  dash,
  switchPlayer,
  canSwitchPlayer,
  startFoul,
  releaseFoul,
  getMyDashCd,
  getMyFoulCd,
} from "@/net/spacetime";
import { beginCharge, endCharge, beginFoulCharge, endFoulCharge, heldShape, shapeCharge, type Shape } from "@/state/charge";
import { serverNowMs } from "@/state/matchClock";
import { resumeAudio } from "@/state/sfx";
import { screenToGround } from "@/state/inputState";
import { getCam } from "@/state/cameraControls";
import { isHoldControlKey } from "@/state/controlPolicy";
import { LatestThrottle } from "@/state/latestThrottle";
import { actionKey, shapingKeys, useBindings, type Action, type PadAction } from "@/state/bindings";
import { padLabel, usePad } from "@/state/gamepad";
import { loadedSpin } from "./curlAim";

/** Pixels a thumb has to slide on a shot button before it means anything, and for full spin. */
const SLIDE_FROM = 14, SPIN_FULL = 40;

// True on touch devices or a narrow window — drives both the joystick and the
// consolidated on-screen action pad (so it never collides with the desktop chips).
export function isTouchLayout(): boolean {
  if (typeof window === "undefined") return false;
  return (
    (window.matchMedia?.("(pointer: coarse)").matches ?? false) ||
    "ontouchstart" in window ||
    window.innerWidth < 820
  );
}

// Reactive version: flips live when the window is resized/minimized, so the
// on-screen pad appears and the desktop chips hide (and vice-versa) on the fly.
function subscribeViewportChanges(change: () => void): () => void {
  const coarse = window.matchMedia("(pointer: coarse)");
  const narrow = window.matchMedia("(max-width: 819px)");
  const viewport = window.visualViewport;
  window.addEventListener("resize", change);
  window.addEventListener("orientationchange", change);
  viewport?.addEventListener("resize", change);
  coarse.addEventListener("change", change);
  narrow.addEventListener("change", change);
  return () => {
    window.removeEventListener("resize", change);
    window.removeEventListener("orientationchange", change);
    viewport?.removeEventListener("resize", change);
    coarse.removeEventListener("change", change);
    narrow.removeEventListener("change", change);
  };
}

export function useTouchLayout(): boolean {
  return useSyncExternalStore(subscribeViewportChanges, isTouchLayout, () => false);
}

interface ShotButtonProps {
  side: Shape["side"]; lift: boolean; label: string; title: string; className: string; main?: boolean; on?: boolean; children: ReactNode;
  onShot: (event: RPE<HTMLButtonElement> | null, side: Shape["side"], lift: boolean) => void;
  onSlide: (event: RPE<HTMLButtonElement>) => void; onShoot: () => void; onLost: () => void;
}
/** Kick, Spin and Lift are the same held shot; they differ in what is on it to begin with. */
function ShotButton({ side, lift, label, title, className, main, on, children, onShot, onSlide, onShoot, onLost }: ShotButtonProps) {
  return <button type="button" aria-label={label} title={title} className={className} data-main={main || undefined} data-wide={main || undefined} data-on={on || undefined}
    onPointerDown={event => {
      // A shot already held on the keyboard takes the spin or lift instead of starting another.
      if (heldShape()) shapeCharge({ ...(side ? { side } : {}), ...(lift ? { lift } : {}) });
      else onShot(event, side, lift);
    }}
    onPointerMove={onSlide}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onShoot(); }}
    onKeyDown={event => {
      if (!isHoldControlKey(event.key, event.repeat)) return;
      event.preventDefault();
      onShot(null, side, lift);
    }}
    onKeyUp={event => {
      if (!isHoldControlKey(event.key)) return;
      event.preventDefault();
      onShoot();
    }}
    onBlur={cancelActions} onPointerCancel={() => cancelActions()} onLostPointerCapture={onLost}>{children}</button>;
}

// On-screen controls for touch / narrow windows: a left thumb joystick + a single
// right-hand action pad holding EVERY action (no more overlapping clusters).
export function TouchControls() {
  const touch = useTouchLayout();
  const [, force] = useState(0);
  useEffect(() => {
    const h = setInterval(() => force((n) => n + 1), 120);
    return () => clearInterval(h);
  }, []);

  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const activeId = useRef<number | null>(null);
  const sprint = useRef(false);
  const stick = useRef({ x: 0, y: 0 });
  const kicking = useRef(false);
  const kickFrom = useRef({ x: 0, y: 0 });
  /** What the button being held puts on the shot before any sliding. */
  const kickShape = useRef<Shape>({ side: 0, lift: false });
  const fouling = useRef(false);
  const moveThrottle = useRef<LatestThrottle | null>(null);
  if (moveThrottle.current === null) moveThrottle.current = new LatestThrottle(50);

  const send = () => {
    const world = screenToGround(stick.current.x, stick.current.y, getCam().yaw);
    sendInput(world.x, world.z, sprint.current, "touch");
  };
  useEffect(() => {
    const reset = () => {
      moveThrottle.current?.cancel();
      activeId.current = null;
      stick.current = { x: 0, y: 0 };
      sprint.current = false;
      kicking.current = false;
      fouling.current = false;
      if (knobRef.current) knobRef.current.style.transform = "translate(0,0)";
    };
    const reorient = () => {
      // Turning the camera only matters to a stick that is being pushed.
      if (!stick.current.x && !stick.current.y) return;
      moveThrottle.current?.cancel();
      const world = screenToGround(stick.current.x, stick.current.y, getCam().yaw);
      sendInput(world.x, world.z, sprint.current, "touch");
    };
    let cancelFrame: number | null = null;
    const cancelForViewport = () => {
      if (cancelFrame != null) return;
      moveThrottle.current?.cancel();
      cancelActions();
      cancelFrame = requestAnimationFrame(() => { cancelFrame = null; });
    };
    const unsubscribeViewport = subscribeViewportChanges(cancelForViewport);
    window.addEventListener("fluffa-input-reset", reset);
    const dropCharge = () => { kicking.current = false; };
    window.addEventListener("fluffa-charge-reset", dropCharge);
    window.addEventListener("fluffa-recompute", reorient);
    return () => {
      unsubscribeViewport();
      if (cancelFrame != null) cancelAnimationFrame(cancelFrame);
      window.removeEventListener("fluffa-input-reset", reset);
      window.removeEventListener("fluffa-charge-reset", dropCharge);
      window.removeEventListener("fluffa-recompute", reorient);
      moveThrottle.current?.cancel();
      cancelActions();
    };
  }, []);

  const onMove = (e: RPE<HTMLDivElement>) => {
    if (activeId.current !== e.pointerId || !baseRef.current) return;
    const r = baseRef.current.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const ox = e.clientX - cx;
    const oy = e.clientY - cy;
    const radius = r.width / 2;
    const len = Math.hypot(ox, oy);
    const mag = Math.min(1, len / radius);
    const nx = len > 0 ? ox / len : 0;
    const ny = len > 0 ? oy / len : 0;
    stick.current = { x: nx * mag, y: ny * mag };
    if (knobRef.current) {
      knobRef.current.style.transform = `translate(${nx * mag * radius * 0.55}px, ${ny * mag * radius * 0.55}px)`;
    }
    moveThrottle.current?.schedule(send);
  };

  const onStart = (e: RPE<HTMLDivElement>) => {
    resumeAudio();
    activeId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    onMove(e);
  };

  const onEnd = (e: RPE<HTMLDivElement>) => {
    if (activeId.current !== e.pointerId) return;
    moveThrottle.current?.cancel();
    activeId.current = null;
    stick.current = { x: 0, y: 0 };
    if (knobRef.current) knobRef.current.style.transform = "translate(0,0)";
    send();
  };

  const dashRem = Math.max(0, getMyDashCd() - serverNowMs());
  const foulRem = Math.max(0, getMyFoulCd() - serverNowMs());
  const cell =
    "fluffa-pad flex h-14 w-14 flex-col items-center justify-center rounded-full leading-none font-extrabold text-white touch-none select-none disabled:opacity-40";
  const bindings = useBindings(), pad = usePad();
  const hint = (key: string, button: PadAction) => <kbd className="fluffa-cap">{pad.on ? padLabel(bindings.pad[button], pad.make, pad.standard) : key}</kbd>;
  const keyHint = (action: Action, button: PadAction = action as PadAction) => hint(actionKey(action, bindings), button);
  const kickKey = actionKey("kick", bindings), shaping = shapingKeys(bindings);
  const beginFoul = (): boolean => {
    if (!canControl() || fouling.current) return false;
    fouling.current = true;
    beginFoulCharge();
    startFoul();
    return true;
  };
  const endFoul = () => {
    if (!fouling.current) return;
    fouling.current = false;
    endFoulCharge();
    releaseFoul();
  };
  const beginKick = (side: Shape["side"] = 0, lift = false): boolean => {
    if (!canControl() || kicking.current) return false;
    kicking.current = true;
    resumeAudio();
    kickShape.current = { side, lift };
    beginCharge(side, lift);
    startCharge();
    return true;
  };
  const endKick = () => {
    if (!kicking.current) return;
    kicking.current = false;
    const spin = loadedSpin(), lift = !!heldShape()?.lift;
    endCharge();
    releaseKick(spin, lift);
  };
  /** Sliding while a shot is held: sideways for spin that way, up for lift, slantwise for both. */
  const slideKick = (event: RPE<HTMLButtonElement>) => {
    if (!kicking.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const x = event.clientX - kickFrom.current.x, y = event.clientY - kickFrom.current.y, sideways = Math.abs(x), up = -y;
    shapeCharge({
      side: sideways > SLIDE_FROM && sideways > up * .4 ? Math.sign(x) * Math.min(1, sideways / SPIN_FULL) : kickShape.current.side,
      lift: kickShape.current.lift || (up > SLIDE_FROM && up > sideways * .4),
    });
  };
  const startShot = (event: RPE<HTMLButtonElement> | null, side: Shape["side"], lift: boolean) => {
    if (!beginKick(side, lift) || !event) return;
    kickFrom.current = { x: event.clientX, y: event.clientY };
    // C6: capture the pointer so pointerup fires on THIS button even if the finger/mouse
    // drifts off it — otherwise a drag-off release leaves the kick charging (⚡SUPER stuck).
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
  };
  const loseShot = () => { if (kicking.current) cancelActions(); };
  const held = heldShape();
  const claimPointerFocus = (event: RPE<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.closest<HTMLElement>("#fluffa-game")?.focus({ preventScroll: true });
  };

  // On a phone with a controller, the thumbs are on the controller: leave the pitch clear until the screen is touched.
  const away = touch && pad.on;
  useEffect(() => {
    // The stick goes away from under the finger holding it, so nothing else would say it was let go.
    if (away && (activeId.current != null || sprint.current || kicking.current || fouling.current)) cancelActions();
  }, [away]);

  return (
    <>
      {/* Thumb joystick is touch-only; desktop moves with WASD. */}
      {touch && !away && (
        <div
          ref={baseRef}
          onPointerDownCapture={claimPointerFocus}
          onPointerDown={onStart}
          onPointerMove={onMove}
          onPointerUp={onEnd}
          onPointerCancel={() => cancelActions()}
          onLostPointerCapture={onEnd}
          className="absolute fluffa-stick z-20 h-28 w-28 touch-none select-none fluffa-glass rounded-full sm:h-32 sm:w-32"
        >
          <div
            ref={knobRef}
            className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/85 shadow-lg"
          />
        </div>
      )}

      {/* One pad, every action — a 4-column grid so nothing overlaps and it scales.
          Shown on desktop too (as a clickable control reference); only RUN, which
          needs a joystick direction to sprint, is touch-only. */}
      <div hidden={away} onPointerDownCapture={claimPointerFocus} data-touch={touch || undefined} className="absolute fluffa-actions z-20 grid grid-cols-4 gap-2">
        <button
          type="button"
          onPointerDown={(e) => {
            if (!beginFoul()) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={endFoul}
          onKeyDown={(event) => {
            if (!isHoldControlKey(event.key, event.repeat)) return;
            event.preventDefault();
            beginFoul();
          }}
          onKeyUp={(event) => {
            if (!isHoldControlKey(event.key)) return;
            event.preventDefault();
            endFoul();
          }}
          onBlur={cancelActions}
          onPointerCancel={() => cancelActions()}
          onLostPointerCapture={() => { if (fouling.current) cancelActions(); }}
          aria-label={foulRem > 0 ? `Foul unavailable for ${(foulRem / 1000).toFixed(1)} seconds` : "Foul; hold to charge"}
          disabled={foulRem > 0}
          className={`${cell} [--pad:#f0435e] text-[10px]`}
        >
          {foulRem > 0 ? (foulRem / 1000).toFixed(1) : "FOUL"}
          {keyHint("foul")}
        </button>
        <button type="button" onClick={() => slide()} className={`${cell} [--pad:#5b6b86] text-[10px]`}>
          SLIDE{keyHint("slide", "lobOrSlide")}
        </button>
        <button
          type="button"
          onClick={() => dash()}
          aria-label="Dash; knock the ball ahead when carrying it"
          title="Dash · knock the ball ahead when carrying it"
          disabled={dashRem > 0}
          className={`${cell} [--pad:#12a8cf] text-[10px]`}
        >
          {dashRem > 0 ? (dashRem / 1000).toFixed(1) : "DASH"}
          {keyHint("dash")}
        </button>

        <button type="button" onClick={() => void switchPlayer()} disabled={!canSwitchPlayer()}
          aria-label="Switch to teammate near play" title={`Switch to teammate near play (${actionKey("switch", bindings)})`}
          className={`${cell} [--pad:#1fa463] text-[10px]`}>
          SWITCH{keyHint("switch")}
        </button>
        {touch && (
          <button
            type="button"
            onPointerDown={(e) => {
              if (!canControl()) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              sprint.current = true;
              send();
            }}
            onPointerUp={() => {
              sprint.current = false;
              send();
            }}
            onKeyDown={(event) => {
              if (!isHoldControlKey(event.key, event.repeat) || !canControl()) return;
              event.preventDefault();
              sprint.current = true;
              send();
            }}
            onKeyUp={(event) => {
              if (!isHoldControlKey(event.key)) return;
              event.preventDefault();
              sprint.current = false;
              send();
            }}
            onBlur={cancelActions}
            onPointerCancel={() => { sprint.current = false; send(); }}
            onLostPointerCapture={() => { sprint.current = false; send(); }}
            aria-label="Run; hold while moving"
            className={`${cell} [--pad:#5b6b86] text-[11px]`}
          >
            RUN
          </button>
        )}
        <button type="button" onClick={() => pass()} data-wide={!touch || undefined} className={`${cell} [--pad:#2f80ed]`}>
          PASS{keyHint("pass")}
        </button>
        <button type="button" onClick={() => throughBall()}
          aria-label="Through-ball into a teammate's forward run" title={`Through-ball (${actionKey("through", bindings)})`}
          className={`${cell} [--pad:#0f9c94] ${touch ? "text-[8px]" : "text-[9px] [&_.fluffa-cap]:-mb-0.5"}`}>
          <span className="text-center">THROUGH<br />BALL</span>{keyHint("through")}
        </button>
        <button type="button" onClick={() => lob()} className={`${cell} [--pad:#6a5cf0] text-[11px]`}>
          LOB{keyHint("lob", "lobOrSlide")}
        </button>
        {/* The two ways to shape a shot sit either side of the shot itself, and light up when they are on it. */}
        <ShotButton side="auto" lift={false} on={!!held?.side} onShot={startShot} onSlide={slideKick} onShoot={endKick} onLost={loseShot}
          label="Kick with spin; hold to charge" title={`Spin · hold ${kickKey}, then ${shaping.spin}`} className={`${cell} [--pad:#d9468f] text-[11px]`}>
          SPIN{touch ? <small className="fluffa-slide-hint">◀ ▶</small> : hint(shaping.spin, "dash")}
        </ShotButton>
        <ShotButton side={0} lift={false} main onShot={startShot} onSlide={slideKick} onShoot={endKick} onLost={loseShot}
          label="Kick; hold to charge, slide sideways for spin or up for lift" title={`Kick · hold ${kickKey}; ${shaping.spin} adds spin, ${shaping.lift} adds lift`} className={`${cell} [--pad:#f59a0b]`}>
          KICK{touch && <small className="fluffa-slide-hint">slide: ◀ ▶ spin, ▲ lift</small>}{keyHint("kick")}
        </ShotButton>
        <ShotButton side={0} lift on={held?.lift} onShot={startShot} onSlide={slideKick} onShoot={endKick} onLost={loseShot}
          label="Kick with lift; hold to charge" title={`Lift · hold ${kickKey}, then ${shaping.lift}`} className={`${cell} [--pad:#d9468f] text-[11px]`}>
          LIFT{touch ? <small className="fluffa-slide-hint">▲</small> : hint(shaping.lift, "switch")}
        </ShotButton>
      </div>
    </>
  );
}
