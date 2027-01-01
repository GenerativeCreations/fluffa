import { create } from "zustand";

export type ControlsTab = "keyboard" | "controller";
/** The Controls panel opens from buttons all over the game and from a controller's Start button. */
export const useControlsOpen = create<{ tab: ControlsTab | null }>(() => ({ tab: null }));
export const openControls = (tab: ControlsTab = "keyboard") => useControlsOpen.setState({ tab });
export const closeControls = () => useControlsOpen.setState({ tab: null });
export const controlsOpen = () => useControlsOpen.getState().tab != null;
