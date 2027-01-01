"use client";

import { useEffect, useState } from "react";
import { canControl, cancelActions, canSwitchPlayer, dash, lob, pass, releaseFoul, releaseKick, sendInput, slide, startCharge, startFoul, switchPlayer, throughBall } from "@/net/spacetime";
import { useBindings } from "@/state/bindings";
import { getCam, orbit, resetCam } from "@/state/cameraControls";
import { beginCharge, beginFoulCharge, endCharge, endFoulCharge, heldShape, shapeCharge } from "@/state/charge";
import { tabBelongsToGame } from "@/state/controlPolicy";
import { PAD, askForButton, buttonWanted, choosePad, nextInDirection, padLabel, padMake, readLook, readPad, usePad } from "@/state/gamepad";
import { useGameStore } from "@/state/gameStore";
import { screenToGround } from "@/state/inputState";
import { resumeAudio } from "@/state/sfx";
import { replay } from "@/state/replay";
import { closeControls, controlsOpen, openControls } from "./controlsOpen";
import { loadedSpin } from "./curlAim";
import { sampleEntity } from "./interpolation";

const SEND_MS = 50;
/** How far the camera turns in a millisecond with its stick pushed right over. */
const LOOK = .0022;
const FOCUSABLE = "button:not(:disabled), a[href], input, select, summary";

/** Is the ball at my feet? Decides whether one button lobs it or slides for it. */
function onTheBall() {
  const id = useGameStore.getState().myPlayerId, me = id == null ? null : sampleEntity(`p:${id}`), ball = sampleEntity("ball");
  return !!me && !!ball && ball.y < 1.3 && Math.hypot(me.x - ball.x, me.z - ball.z) < 3.2;
}

/** Move between a menu's controls: the nearest one the way the stick was pushed. */
function moveFocus(dx: number, dy: number) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const items = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(item => item.checkVisibility?.({ visibilityProperty: true }) ?? item.offsetParent !== null);
  const active = document.activeElement as HTMLElement | null;
  let next = scope.querySelector<HTMLElement>(".fluffa-cta:not(:disabled)") ?? items[0];
  if (active && items.includes(active)) {
    const others = items.filter(item => item !== active), at = nextInDirection(active.getBoundingClientRect(), others.map(item => item.getBoundingClientRect()), dx, dy);
    next = others[at];
  }
  next?.focus();
  next?.scrollIntoView({ block: "nearest" });
}

/** Press the control in focus. A list of choices cannot be opened from a controller, so each press takes the next one. */
function pressFocused(active: HTMLElement) {
  // In a box for typing, such as the name, it means "that will do".
  if (active instanceof HTMLInputElement && active.form) { active.form.requestSubmit(); return; }
  if (!(active instanceof HTMLSelectElement)) { active.click(); return; }
  const open = [...active.options].filter(option => !option.disabled);
  if (!open.length) return;
  const value = open[(open.indexOf(active.selectedOptions[0]) + 1) % open.length].value;
  // React only hears about a change made through the element's own setter.
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(active, value);
  active.dispatchEvent(new Event("change", { bubbles: true }));
}

function goBack() {
  const dialog = document.querySelector("dialog[open]");
  if (dialog) dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  else document.querySelector<HTMLElement>("[data-fluffa-back]")?.click();
}

/** Any controller the browser knows about plays the match and works the menus. */
export function GamepadControls() {
  useEffect(() => {
    let frame = 0, before = new Set<number>(), sent = "", sentAt = 0, kicking = false, fouling = false, repeatAt = 0, current: number | null = null, lastAt = 0;
    let held = new Map<number, Set<number>>();
    const release = () => { kicking = false; fouling = false; };
    const reset = () => { release(); sent = ""; };
    const tick = () => {
      frame = 0;
      const pads = navigator.getGamepads?.() ?? [];
      if (!pads.some(pad => pad?.connected)) { lose(); return; }
      frame = requestAnimationFrame(tick);
      if (document.hidden || !document.hasFocus()) return;
      // A shot or foul being held stays with the controller holding it.
      const pad = (kicking || fouling ? pads.find(candidate => candidate?.connected && candidate.index === current) : null) ?? choosePad(pads, current, held);
      const already = pad && held.get(pad.index);
      held = new Map(pads.flatMap(each => each?.connected ? [[each.index, new Set(each.buttons.flatMap((button, i) => button.pressed ? [i] : []))] as const] : []));
      if (!pad) { if (current != null) lose(); return; }
      if (pad.index !== current) {
        if (kicking || fouling || sent) cancelActions();
        current = pad.index; before = new Set(already ?? held.get(pad.index));
        usePad.setState({ connected: true, make: padMake(pad.id), standard: pad.mapping === "standard" });
      }
      const { x, y, down } = readPad(pad), now = performance.now(), passed = Math.min(50, now - lastAt), set = useBindings.getState().pad;
      lastAt = now;
      const pressed = (button: number) => down.has(button) && !before.has(button);
      const letGo = (button: number) => !down.has(button) && before.has(button);
      // More than a worn stick leaning by itself, which would keep the touch buttons from ever coming back.
      if ((down.size || Math.hypot(x, y) > .5) && !usePad.getState().on) usePad.setState({ on: true });

      const take = buttonWanted();
      if (take) {
        const button = [...down].find(pressed);
        before = down;
        if (button != null) { askForButton(null); take(button); }
        return;
      }

      const { phase, selectedMatchId, myPlayerId } = useGameStore.getState();
      const panel = controlsOpen(), seated = tabBelongsToGame(myPlayerId != null, phase);
      if (canControl() && !panel) {
        if (pressed(set.pass) || pressed(set.kick)) resumeAudio();
        const ground = screenToGround(x, y, getCam().yaw), sprint = down.has(set.sprint);
        const signature = `${ground.x.toFixed(2)},${ground.z.toFixed(2)},${sprint}`;
        // Letting go is sent at once; small wobbles of the thumb are not worth a message each.
        if (signature !== sent && (now - sentAt > SEND_MS || (!x && !y))) { sent = signature; sentAt = now; sendInput(ground.x, ground.z, sprint, "gamepad"); }
        if (pressed(set.kick) && !kicking) { kicking = true; beginCharge(); startCharge(); }
        if (pressed(set.foul) && !fouling) { fouling = true; beginFoulCharge(); startFoul(); }
        if (pressed(set.pass)) pass();
        if (pressed(set.through)) throughBall();
        if (pressed(set.lobOrSlide)) { if (onTheBall()) lob(); else slide(); }
        // While a shot is held the dash and switch buttons shape it: one for spin, the other for lift. Neither does its own job then.
        if (kicking) {
          if (down.has(set.dash)) shapeCharge({ side: "auto" });
          if (down.has(set.switch)) shapeCharge({ lift: true });
        } else {
          if (pressed(set.dash)) dash();
          if (pressed(set.switch) && canSwitchPlayer()) void switchPlayer();
        }
        if (pressed(PAD.start)) openControls("controller");
      } else if (pressed(PAD.pass)) {
        const active = document.activeElement as HTMLElement | null;
        if (replay.on && !panel) window.dispatchEvent(new Event("fluffa-skip-replay"));
        // Between kick-offs the pitch keeps the focus, or the keyboard would stop working when play resumes.
        else if (seated && !panel) { /* Nothing to press. */ }
        else if (active?.matches(FOCUSABLE)) pressFocused(active);
        else moveFocus(0, 1);
      } else if (pressed(PAD.start)) {
        if (panel) closeControls();
        else if (seated) openControls("controller");
        else document.querySelector<HTMLElement>(".fluffa-cta:not(:disabled)")?.click();
      } else if (pressed(PAD.shoot) && (!seated || panel)) goBack();
      else if (!seated || panel) {
        const across = Math.abs(x) > Math.abs(y), push = across ? x : y, by = push > .5 ? 1 : push < -.5 ? -1 : 0;
        if (!by) repeatAt = 0;
        else if (now >= repeatAt) { moveFocus(across ? by : 0, across ? 0 : by); repeatAt = now + (repeatAt ? 140 : 380); }
      }
      if (selectedMatchId != null && phase >= 1 && !panel && !replay.on) {
        const look = readLook(pad);
        if (look.x || look.y) orbit(look.x * passed * LOOK, -look.y * passed * LOOK * .5);
        if (pressed(set.camera)) resetCam();
      }
      if (letGo(set.kick) && kicking) {
        kicking = false; const spin = loadedSpin(), lift = !!heldShape()?.lift; endCharge(); releaseKick(spin, lift);
        void pad.vibrationActuator?.playEffect?.("dual-rumble", { duration: 90, strongMagnitude: .5, weakMagnitude: .3 }).catch(() => {});
      }
      if (letGo(set.foul) && fouling) { fouling = false; endFoulCharge(); releaseFoul(); }
      before = down;
    };
    /** Unplugged, or out of battery: whatever it was holding has to stop. */
    const lose = () => {
      if (kicking || fouling || sent) cancelActions();
      before = new Set(); current = null; held = new Map();
      if (usePad.getState().connected) usePad.setState({ on: false, connected: false });
    };
    const start = () => { if (!frame) frame = requestAnimationFrame(tick); };
    const handOver = () => usePad.setState({ on: false });
    const touched = (event: PointerEvent) => { if (event.pointerType === "touch") handOver(); };
    window.addEventListener("pointerdown", touched);
    window.addEventListener("gamepadconnected", start);
    window.addEventListener("fluffa-input-reset", reset);
    window.addEventListener("fluffa-charge-reset", release);
    window.addEventListener("keydown", handOver);
    start();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", touched);
      window.removeEventListener("gamepadconnected", start);
      window.removeEventListener("fluffa-input-reset", reset);
      window.removeEventListener("fluffa-charge-reset", release);
      window.removeEventListener("keydown", handOver);
    };
  }, []);
  return <PadNotice />;
}

/** Says a controller was found, or lost, for a few seconds. */
function PadNotice() {
  const { on, connected, make, standard } = usePad();
  useEffect(() => { document.documentElement.toggleAttribute("data-pad", on); }, [on]);
  const [notice, setNotice] = useState<{ text: string; connected: boolean } | null>(null);
  const [was, setWas] = useState(false);
  if (was !== connected) {
    setWas(connected);
    setNotice({ connected, text: connected ? `Controller connected. ${padLabel(PAD.start, make, standard)} shows the buttons during a match.` : "Controller disconnected" });
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  return <div role="status" className="fluffa-pad-notice pointer-events-none absolute z-50">{notice && <span>{notice.text}</span>}</div>;
}
