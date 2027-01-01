"use client";

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_PAD, PAD_ACTIONS, bindButton, bindKey, defaultKeys, keyCode, ON_MAC, keyLabel, keyRefusal, padRefusal, saveBindings, useBindings,
  type Action, type PadAction,
} from "@/state/bindings";
import { tabBelongsToGame } from "@/state/controlPolicy";
import { PAD, askForButton, padLabel, usePad } from "@/state/gamepad";
import { useGameStore } from "@/state/gameStore";
import { closeControls, openControls, useControlsOpen, type ControlsTab } from "./controlsOpen";
import { openModalDialog } from "./modalDialog";
import { isTouchLayout } from "./TouchControls";

const GROUPS: readonly (readonly [string, readonly Action[]])[] = [
  ["Moving", ["up", "left", "down", "right", "sprint", "switch"]],
  ["On the ball", ["kick", "addSpin", "addLift", "spin", "pass", "through", "lob"]],
  ["Off the ball", ["dash", "slide", "foul"]],
  ["Camera and sound", ["camera", "sound", "music"]],
  ["Emotes", ["emote1", "emote2", "emote3", "emote4", "emote5"]],
];
const NAMES: Record<Action, string> = {
  up: "Up", left: "Left", down: "Down", right: "Right", sprint: "Sprint (hold)", switch: "Switch player",
  kick: "Kick (hold)", addSpin: "Add spin (hold with kick)", addLift: "Add lift (hold with kick)", spin: "Kick with spin (hold)", pass: "Pass", through: "Through ball", lob: "Lob, or lift a held kick",
  dash: "Dash", slide: "Slide", foul: "Foul (hold)", camera: "Reset camera", sound: "Sound", music: "Music",
  emote1: "Thumbs up", emote2: "Football", emote3: "Celebrate", emote4: "Angry", emote5: "On fire",
};
const PAD_NAMES: Record<PadAction, string> = {
  sprint: "Sprint (hold)", switch: "Switch player, or lift a held kick", kick: "Kick (hold)", pass: "Pass", through: "Through ball", lobOrSlide: "Lob with the ball, slide without",
  dash: "Dash, or spin a held kick", foul: "Foul (hold)", camera: "Reset camera",
};

/** Opens the Controls panel. Sits with the sound buttons. */
export function ControlsButton() {
  return <button type="button" onClick={() => openControls(usePad.getState().on || isTouchLayout() ? "controller" : "keyboard")} title="Controls" aria-label="Controls"
    className="fluffa-glass flex h-11 w-11 items-center justify-center rounded-xl text-white transition active:scale-95">
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7.500 7h9a5 5 0 0 1 4.900 4l.9 4.300a2.600 2.600 0 0 1-4.600 2.100L16 15H8l-1.700 2.400a2.600 2.600 0 0 1-4.600-2.100l.9-4.300a5 5 0 0 1 4.900-4Z" />
      <path d="M8 9.500v3M6.500 11h3" /><path d="M15 12.200h.01M17.200 10h.01" strokeWidth="2.800" />
    </svg>
  </button>;
}

export function ControlsPanel() {
  const tab = useControlsOpen(s => s.tab);
  return tab && <Panel tab={tab} />;
}

/** What is waiting for a press. */
type Asking = { action: Action; set: 0 | 1 } | { button: PadAction } | null;

function Panel({ tab }: { tab: ControlsTab }) {
  const dialog = useRef<HTMLDialogElement>(null), done = useRef<HTMLButtonElement>(null);
  const { keys, pad, layout } = useBindings(), { connected, make, standard } = usePad();
  const [asking, setAsking] = useState<Asking>(null);
  const [message, setMessage] = useState("");
  const playing = useGameStore(s => tabBelongsToGame(s.myPlayerId != null, s.phase));
  const label = (button: number) => padLabel(button, make, standard);
  const save = (change: Parameters<typeof saveBindings>[0], text: string) =>
    setMessage(saveBindings(change) ? text : `${text} This browser won't remember it after you close the page.`);

  useEffect(() => {
    if (!dialog.current || !done.current) return;
    const close = openModalDialog(dialog.current, done.current);
    return () => {
      close();
      // Back to the pitch, never to a button on it, so the keys work again straight away.
      const { myPlayerId, phase } = useGameStore.getState();
      if (tabBelongsToGame(myPlayerId != null, phase)) document.getElementById("fluffa-game")?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (!asking) return;
    // First in line and last: the key being chosen must not also do what it does now.
    const swallow = (event: KeyboardEvent) => { event.preventDefault(); event.stopImmediatePropagation(); };
    const down = (event: KeyboardEvent) => {
      swallow(event);
      if (event.repeat) return;
      if (event.key === "Escape") { setAsking(null); setMessage("Nothing changed."); return; }
      if ("button" in asking) return;
      const code = keyCode(event), refusal = keyRefusal(code);
      if (refusal) { setMessage(refusal); return; }
      const now = useBindings.getState(), { keys: next, swapped } = bindKey(now.keys, asking.action, asking.set, code);
      const old = keyLabel(now.keys[asking.action][asking.set], now.layout), name = keyLabel(code, now.layout);
      setAsking(null);
      save({ keys: next }, `${NAMES[asking.action]} is now ${name}.${swapped ? ` ${name} was ${NAMES[swapped]}, which ${old ? `is now ${old}` : "lost that key"}.` : ""}`);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", swallow, true);
    if ("button" in asking) {
      const ask = () => askForButton(button => {
        if (button === PAD.start) { setAsking(null); setMessage("Nothing changed."); return; }
        const refusal = padRefusal(button);
        if (refusal) { setMessage(refusal); ask(); return; }
        const now = useBindings.getState().pad, { pad: next, swapped } = bindButton(now, asking.button, button);
        setAsking(null);
        save({ pad: next }, `${PAD_NAMES[asking.button]} is now ${label(button)}.${swapped ? ` ${PAD_NAMES[swapped]} is now ${label(now[asking.button])}.` : ""}`);
      });
      ask();
    }
    return () => {
      askForButton(null);
      window.removeEventListener("keydown", down, true);
      // The release of the chosen key belongs to the choice as well: Space would press the button in focus.
      const last = (event: KeyboardEvent) => { swallow(event); stop(); };
      const next = (event: KeyboardEvent) => { if (event.repeat) swallow(event); else stop(); };
      const stop = () => { window.removeEventListener("keyup", last, true); window.removeEventListener("keydown", next, true); };
      window.removeEventListener("keyup", swallow, true);
      window.addEventListener("keyup", last, true);
      window.addEventListener("keydown", next, true);
    };
  // `label` and `save` read nothing that changes while a press is awaited.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);

  const show = (next: ControlsTab) => { setAsking(null); setMessage(""); openControls(next); };
  const isAsking = (action: Action, set: 0 | 1) => !!asking && "action" in asking && asking.action === action && asking.set === set;
  const key = (action: Action, set: 0 | 1) => {
    const now = isAsking(action, set), printed = keyLabel(keys[action][set], layout);
    return <button type="button" key={set} className="fluffa-bind" data-asking={now || undefined} data-empty={!printed || undefined}
      aria-label={`${NAMES[action]}, ${set ? "second" : "first"} key: ${now ? "press a key" : printed || "not set"}`}
      onClick={() => { setMessage(""); setAsking({ action, set }); }}>{now ? "Press a key" : printed || (set ? "+" : "Not set")}</button>;
  };

  return <dialog ref={dialog} aria-labelledby="controls-title" className="fluffa-menu fluffa-panel fluffa-controls m-auto backdrop:bg-[#0b1322]/70"
    onCancel={event => { event.preventDefault(); if (asking) setAsking(null); else closeControls(); }}>
    <header>
      <h2 id="controls-title">Controls</h2>
      <div className="fluffa-segments" role="group" aria-label="Show controls for">
        <button type="button" aria-pressed={tab === "keyboard"} onClick={() => show("keyboard")}>Keyboard</button>
        <button type="button" aria-pressed={tab === "controller"} onClick={() => show("controller")}>Controller</button>
      </div>
    </header>
    <p className="fluffa-controls-status" role="status">{
      message || (asking ? ("button" in asking ? `Press a button on the controller. ${label(PAD.start)} cancels.` : "Press the key you want. Esc cancels.")
        : tab === "controller" && !connected ? "No controller found yet. Plug one in or pair it by Bluetooth, then press any of its buttons."
        : tab === "controller" && !standard ? "This controller numbers its buttons its own way. Choose each one below."
        : `${tab === "controller" ? "Controller connected. " : ""}Choose ${tab === "controller" ? "a button" : "a key"} to change it.${playing ? " The match carries on while this is open." : ""}`)
    }</p>
    <div className="fluffa-controls-list">
      {tab === "keyboard" ? GROUPS.map(([title, actions]) => <section key={title} aria-label={title}>
        <h3>{title}</h3>
        {actions.map(action => <div key={action}><span>{NAMES[action]}</span>{key(action, 0)}{key(action, 1)}</div>)}
      </section>) : <>
        {!connected && <section aria-label="Connect by Bluetooth" className="fluffa-controls-pair">
          <h3>Connect by Bluetooth</h3>
          <p>Put the controller in pairing mode, then pick it in the Bluetooth settings of your computer, phone or tablet.</p>
          <p><b>Xbox:</b> turn it on, then hold the small pair button on top until the logo flashes fast.</p>
          <p><b>PlayStation:</b> with it off, hold Create (Share on PS4) and the PS button until the light flashes.</p>
          <p><b>Switch Pro:</b> hold the small sync button on top until the lights run.</p>
          <p>Come back here and press any button.</p>
        </section>}
        <section aria-label="Buttons">
          <h3>Buttons</h3>
          {PAD_ACTIONS.map(action => {
            const now = !!asking && "button" in asking && asking.button === action;
            return <div key={action}><span>{PAD_NAMES[action]}</span><button type="button" className="fluffa-bind" disabled={!connected} data-asking={now || undefined}
              aria-label={`${PAD_NAMES[action]}: ${now ? "press a button" : label(pad[action])}`}
              onClick={() => { setMessage(""); setAsking({ button: action }); }}>{now ? "Press a button" : label(pad[action])}</button></div>;
          })}
        </section>
        <section aria-label="Always the same">
          <h3>Always the same</h3>
          <div><span>Move</span><b>Left stick or d-pad</b></div>
          <div><span>Turn the camera</span><b>Right stick</b></div>
          <div><span>Open this during a match</span><b>{label(PAD.start)}</b></div>
          <div><span>Choose in menus</span><b>{label(PAD.pass)}</b></div>
          <div><span>Back in menus</span><b>{label(PAD.shoot)}</b></div>
        </section>
      </>}
    </div>
    <footer>
      <button type="button" className="fluffa-ghost" onClick={() => {
        setAsking(null);
        if (tab === "keyboard") save({ keys: defaultKeys(ON_MAC) }, "Every key is back to how it started."); else save({ pad: DEFAULT_PAD }, "Every button is back to how it started.");
      }}>Reset {tab === "keyboard" ? "keys" : "buttons"}</button>
      <button ref={done} type="button" className="fluffa-cta" onClick={closeControls}>Done</button>
    </footer>
  </dialog>;
}
