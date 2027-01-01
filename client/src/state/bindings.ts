// Which key and which controller button does what, kept on this device. Pure apart from the store at the end.
import { create } from "zustand";
import { PAD } from "./gamepad";

export const ACTIONS = [
  "up", "left", "down", "right", "sprint", "switch", "kick", "addSpin", "addLift", "spin", "pass", "through", "lob", "dash", "slide", "foul",
  "emote1", "emote2", "emote3", "emote4", "emote5", "camera", "sound", "music",
] as const;
export type Action = typeof ACTIONS[number];
/** Two keys each. For the directions these are two whole sets: one runs, and the other shapes a held shot. */
export type Keys = Record<Action, readonly [string | null, string | null]>;

export const PAD_ACTIONS = ["sprint", "switch", "kick", "pass", "through", "lobOrSlide", "dash", "foul", "camera"] as const;
export type PadAction = typeof PAD_ACTIONS[number];
export type PadButtons = Record<PadAction, number>;

/** Evaluated in the browser only; the server draws the page as if it were not a Mac. */
export const ON_MAC = typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform ?? "");

/**
 * `addSpin` and `addLift` are held with the kick key, so one hand can run and shape a shot. A Mac has Control and
 * Option free for them. On Windows and Linux Ctrl+W closes the tab and Alt+Space opens the window menu, and no page
 * can stop either, so nothing is set there to begin with.
 */
export const defaultKeys = (mac: boolean): Keys => mac ? { ...DEFAULT_KEYS, addSpin: ["Control", null], addLift: ["Alt", null] } : DEFAULT_KEYS;
export const DEFAULT_KEYS: Keys = {
  up: ["KeyW", "ArrowUp"], left: ["KeyA", "ArrowLeft"], down: ["KeyS", "ArrowDown"], right: ["KeyD", "ArrowRight"],
  sprint: ["Shift", null], switch: ["Tab", null], kick: ["Space", null], addSpin: [null, null], addLift: [null, null], spin: ["KeyX", null], pass: ["KeyF", null], through: ["KeyG", null],
  lob: ["KeyV", null], dash: ["KeyE", null], slide: ["KeyC", null], foul: ["KeyQ", null],
  emote1: ["Digit1", "Numpad1"], emote2: ["Digit2", "Numpad2"], emote3: ["Digit3", "Numpad3"], emote4: ["Digit4", "Numpad4"], emote5: ["Digit5", "Numpad5"],
  camera: ["KeyR", null], sound: ["KeyM", null], music: ["KeyN", null],
};
export const DEFAULT_PAD: PadButtons = {
  sprint: PAD.sprint, switch: PAD.switch, kick: PAD.shoot, pass: PAD.pass, through: PAD.through, lobOrSlide: PAD.slideOrLob, dash: PAD.dash, foul: PAD.foul, camera: PAD.camera,
};

export const MOVES: Partial<Record<Action, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/**
 * The physical key, so Shift or another language's layout never changes which key it is between press and
 * release. Left and right Shift are one key, and so are both Alts and both Ctrls.
 */
export function keyCode(event: Pick<KeyboardEvent, "code" | "key">): string {
  if (event.code) return event.code.replace(/^(Shift|Control|Alt)(Left|Right)$/, "$1");
  // Some on-screen and remote keyboards send only the character.
  if (/^[a-z]$/i.test(event.key)) return `Key${event.key.toUpperCase()}`;
  if (/^\d$/.test(event.key)) return `Digit${event.key}`;
  return event.key === " " ? "Space" : event.key;
}

/** Why a key cannot be used, or null. These belong to the browser, or to getting off the pitch. */
export function keyRefusal(code: string, mac = ON_MAC): string | null {
  if (code === "Escape") return "Esc always leaves the pitch.";
  if (/^(Meta|OS)/.test(code)) return mac ? "Command + W closes the tab and a game can't stop it. Pick a different key." : "The Windows key opens the Start menu. Pick a different key.";
  if (/^Control/.test(code) && !mac) return "Ctrl + W closes the tab and a game can't stop it. Pick a different key.";
  if (/^F\d+$/.test(code)) return "The browser uses the F keys. Pick a different key.";
  if (!/^[A-Z][A-Za-z0-9]{0,23}$/.test(code) || code === "Unidentified" || code === "CapsLock" || code === "Fn") return "That key can't be used. Pick a different key.";
  return null;
}
/** Steering and Start are fixed, and the button in the middle belongs to the console or computer. */
export function padRefusal(button: number): string | null {
  if (button === PAD.start) return "This button always opens the controls.";
  if (button >= PAD.up && button <= PAD.right) return "The d-pad always moves your player.";
  if (button === 16) return "Your computer uses this button. Pick a different one.";
  return null;
}

export interface Bound { action: Action; set: 0 | 1 }
export function boundTo(keys: Keys, code: string): Bound | null {
  for (const action of ACTIONS) {
    const set = keys[action].indexOf(code);
    if (set >= 0) return { action, set: set as 0 | 1 };
  }
  return null;
}

/** Put a key on an action. Whatever had that key takes the old one in exchange, so nothing is lost by accident. */
export function bindKey(keys: Keys, action: Action, set: 0 | 1, code: string | null): { keys: Keys; swapped: Action | null } {
  const old = keys[action][set], had = code == null ? null : boundTo(keys, code);
  if (old === code) return { keys, swapped: null };
  const next = Object.fromEntries(ACTIONS.map(name => [name, [...keys[name]]])) as Record<Action, [string | null, string | null]>;
  if (had) next[had.action][had.set] = old;
  next[action][set] = code;
  return { keys: next, swapped: had && had.action !== action ? had.action : null };
}
export function bindButton(pad: PadButtons, action: PadAction, button: number): { pad: PadButtons; swapped: PadAction | null } {
  const had = PAD_ACTIONS.find(name => name !== action && pad[name] === button) ?? null;
  return { pad: { ...pad, ...(had ? { [had]: pad[action] } : {}), [action]: button }, swapped: had };
}

/** An action added since the choices were saved gets its usual keys, unless they have been given to something else. */
function withNewActions(saved: unknown, usual: Keys): Keys | null {
  if (!saved || typeof saved !== "object" || !("kick" in saved)) return null;
  const keys = { ...saved } as Record<Action, readonly [string | null, string | null]>, used = new Set(Object.values(keys).flat());
  for (const action of ACTIONS) if (!(action in keys)) keys[action] = usual[action].map(code => used.has(code) ? null : code) as [string | null, string | null];
  return keys;
}

/** Saved choices, or the defaults if what was saved makes no sense (an older build, or edited by hand). */
export function readSaved(text: string | null, mac = ON_MAC): { keys: Keys; pad: PadButtons } {
  let saved: { keys?: unknown; pad?: unknown } | null = null;
  try { saved = JSON.parse(text ?? "null"); } catch { /* Fall back to the defaults. */ }
  const pad = saved?.pad as PadButtons | undefined, keys = withNewActions(saved?.keys, defaultKeys(mac));
  const pairs = keys ? ACTIONS.map(action => keys[action]) : [];
  const codes = pairs.flatMap(pair => Array.isArray(pair) && pair.length === 2 ? pair : [undefined]), used = codes.filter(code => code != null);
  const goodKeys = codes.length === ACTIONS.length * 2 && codes.every(code => code === null || (typeof code === "string" && !keyRefusal(code, mac))) && new Set(used).size === used.length;
  const buttons = pad && typeof pad === "object" ? PAD_ACTIONS.map(action => pad[action]) : [];
  const goodPad = buttons.length > 0 && buttons.every(button => Number.isInteger(button) && button >= 0 && button < 64 && !padRefusal(button)) && new Set(buttons).size === buttons.length;
  return { keys: goodKeys ? keys! : defaultKeys(mac), pad: goodPad ? pad! : DEFAULT_PAD };
}

const NAMES: Record<string, string> = {
  ArrowUp: "↑", ArrowLeft: "←", ArrowDown: "↓", ArrowRight: "→", Backspace: "Bksp", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
  Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\", Comma: ",", Period: ".", Slash: "/", NumpadAdd: "Num +", NumpadSubtract: "Num -",
  NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num .", NumpadEnter: "Num Enter", PageUp: "PgUp", PageDown: "PgDn",
};
/** What is printed on the key. `layout` is the browser's own map of the person's keyboard, where it has one. */
export function keyLabel(code: string | null, layout?: ReadonlyMap<string, string> | null, mac = ON_MAC): string {
  if (!code) return "";
  if (code === "Control") return "Ctrl";
  if (code === "Alt") return mac ? "Option" : "Alt";
  const printed = /^(Key|Digit)|^(Minus|Equal|Bracket|Semicolon|Quote|Back(quote|slash)|Comma|Period|Slash|Intl)/.test(code) ? layout?.get(code) : undefined;
  return printed?.toUpperCase() ?? NAMES[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ");
}

const STORE = "fluffa-controls", PRINTED = "fluffa-key-names";
interface Bindings { keys: Keys; pad: PadButtons; layout: ReadonlyMap<string, string> | null }
export const useBindings = create<Bindings>(() => ({ keys: DEFAULT_KEYS, pad: DEFAULT_PAD, layout: null }));

if (typeof window !== "undefined") {
  try { useBindings.setState(readSaved(window.localStorage.getItem(STORE))); } catch { useBindings.setState({ keys: defaultKeys(ON_MAC) }); }
  const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
  if (keyboard?.getLayoutMap) void keyboard.getLayoutMap().then(layout => useBindings.setState({ layout })).catch(() => {});
  else {
    // Safari and Firefox don't say what is printed on the keys, so it is picked up as they are pressed.
    try { useBindings.setState({ layout: new Map(Object.entries(JSON.parse(window.localStorage.getItem(PRINTED) ?? "{}") as Record<string, string>).filter(([, name]) => typeof name === "string" && name.length === 1)) }); } catch { /* Start again. */ }
    window.addEventListener("keydown", event => {
      const { layout } = useBindings.getState();
      if (!event.code || event.key.length !== 1 || event.key === " " || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || layout?.get(event.code) === event.key) return;
      const next = new Map(layout).set(event.code, event.key);
      useBindings.setState({ layout: next });
      try { window.localStorage.setItem(PRINTED, JSON.stringify(Object.fromEntries(next))); } catch { /* Only for this visit, then. */ }
    }, true);
  }
}

/** Use these from now on. False when this browser would not keep them for next time. */
export function saveBindings(change: Partial<Pick<Bindings, "keys" | "pad">>): boolean {
  useBindings.setState(change);
  const { keys, pad } = useBindings.getState();
  try { window.localStorage.setItem(STORE, JSON.stringify({ keys, pad })); return true; } catch { return false; }
}

/** The label for an action's first key, as the person's keyboard has it printed. */
export function actionKey(action: Action, { keys, layout }: Pick<Bindings, "keys" | "layout"> = useBindings.getState()): string {
  return keyLabel(keys[action][0] ?? keys[action][1], layout) || "–";
}
/** "WASD", "↑←↓→", or spaced out when the names are long. Empty if that set is not complete. */
export function moveKeys(set: 0 | 1, { keys, layout }: Pick<Bindings, "keys" | "layout"> = useBindings.getState()): string {
  const names = (["up", "left", "down", "right"] as const).map(action => keyLabel(keys[action][set], layout));
  return names.every(Boolean) ? names.join(names.every(name => name.length === 1) ? "" : " ") : "";
}
/** The keys that put spin and lift on a held kick: the one-handed keys if set, else the second set of direction keys, else the spin and lob keys. */
export function shapingKeys(now: Pick<Bindings, "keys" | "layout"> = useBindings.getState()): { spin: string; lift: string } {
  const second = (action: Action) => keyLabel(now.keys[action][1], now.layout);
  const arrows = !!moveKeys(1, now), has = (action: Action) => now.keys[action].some(Boolean);
  return {
    spin: has("addSpin") ? actionKey("addSpin", now) : arrows ? `${second("left")} ${second("right")}` : actionKey("spin", now),
    lift: has("addLift") ? actionKey("addLift", now) : arrows ? second("up") : actionKey("lob", now),
  };
}
