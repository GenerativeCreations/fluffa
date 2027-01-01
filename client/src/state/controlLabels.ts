// What to call a control on screen: the person's own key, the name on their controller's button, or the touch button.
import { useSyncExternalStore } from "react";
import { actionKey, moveKeys, shapingKeys, useBindings, type PadAction } from "./bindings";
import { padLabel, usePad } from "./gamepad";

export type Control = "move" | "sprint" | "pass" | "through" | "kick" | "spin" | "lift" | "lob" | "dash" | "slide" | "switch" | "foul";
export type Device = "keyboard" | "gamepad" | "touch";

const ON_PAD: Partial<Record<Control, PadAction>> = { sprint: "sprint", pass: "pass", through: "through", kick: "kick", lob: "lobOrSlide", slide: "lobOrSlide", dash: "dash", switch: "switch", foul: "foul" };
const ON_SCREEN: Record<Control, string> = {
  move: "Stick", sprint: "RUN", pass: "PASS", through: "THROUGH BALL", kick: "KICK", spin: "SPIN", lift: "LIFT", lob: "LOB", dash: "DASH", slide: "SLIDE", switch: "SWITCH", foul: "FOUL",
};

/** The text for a control on a device, as it is set now. Spin and lift name the whole move, such as "Space + Ctrl". */
export function controlLabel(control: Control, device: Device): string {
  if (device === "touch") return ON_SCREEN[control];
  if (device === "gamepad") {
    const { pad } = useBindings.getState(), { make, standard } = usePad.getState(), on = (action: PadAction) => padLabel(pad[action], make, standard);
    if (control === "move") return "Stick";
    if (control === "spin" || control === "lift") return `${on("kick")} + ${on(control === "spin" ? "dash" : "switch")}`;
    return on(ON_PAD[control]!);
  }
  if (control === "move") return moveKeys(0) || moveKeys(1) || "–";
  if (control === "spin" || control === "lift") return `${actionKey("kick")} + ${shapingKeys()[control]}`;
  return actionKey(control);
}

/** What is being played with now: a controller while one is in use, otherwise touch or keyboard by the screen's layout. */
export function useDevice(touchLayout: boolean): Device {
  const pad = usePad(state => state.on);
  return pad ? "gamepad" : touchLayout ? "touch" : "keyboard";
}

/** `controlLabel` for a component, drawn again whenever a key, a button or the controller changes. */
export function useControlLabel(): typeof controlLabel {
  useSyncExternalStore(useBindings.subscribe, useBindings.getState, useBindings.getInitialState);
  useSyncExternalStore(usePad.subscribe, usePad.getState, usePad.getInitialState);
  return controlLabel;
}
