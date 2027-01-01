// Whether the game is, or can be, installed as an app. One listener serves every page.

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}
declare global { interface Window { __fluffaInstallPrompt?: BeforeInstallPromptEvent } }

export type Device = "ios" | "android" | "computer";
export interface InstallState { device: Device; installed: boolean; canPrompt: boolean }

/** Browsers may offer the prompt before any page script is ready, so the document head keeps it. */
export const KEEP_INSTALL_PROMPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__fluffaInstallPrompt=e;dispatchEvent(new Event("fluffa-install"))})`;

const SERVER: InstallState = { device: "computer", installed: false, canPrompt: false };
let current: InstallState | null = null;

export function deviceFrom(userAgent: string, platform: string, touchPoints: number): Device {
  // An iPad introduces itself as a Mac.
  if (/iPad|iPhone|iPod/.test(userAgent) || (platform === "MacIntel" && touchPoints > 1)) return "ios";
  return /Android/.test(userAgent) ? "android" : "computer";
}

function runsAsApp(): boolean {
  // The app asks for full screen and settles for a window where that is not offered.
  return ["standalone", "fullscreen"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function installState(): InstallState {
  const next: InstallState = {
    device: deviceFrom(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
    installed: runsAsApp(),
    canPrompt: window.__fluffaInstallPrompt != null,
  };
  if (current && current.device === next.device && current.installed === next.installed && current.canPrompt === next.canPrompt) return current;
  return current = next;
}
export function serverInstallState(): InstallState { return SERVER; }

export function subscribeInstall(change: () => void): () => void {
  const modes = ["standalone", "fullscreen"].map((mode) => window.matchMedia(`(display-mode: ${mode})`));
  const installed = () => { window.__fluffaInstallPrompt = undefined; change(); };
  window.addEventListener("fluffa-install", change);
  window.addEventListener("appinstalled", installed);
  modes.forEach((mode) => mode.addEventListener?.("change", change));
  return () => {
    window.removeEventListener("fluffa-install", change);
    window.removeEventListener("appinstalled", installed);
    modes.forEach((mode) => mode.removeEventListener?.("change", change));
  };
}

/** Show the browser's own install dialog. A prompt can be used once. */
export async function requestInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = window.__fluffaInstallPrompt;
  if (!event) return "unavailable";
  try {
    await event.prompt();
    return (await event.userChoice).outcome;
  } catch {
    return "unavailable";
  } finally {
    window.__fluffaInstallPrompt = undefined;
    window.dispatchEvent(new Event("fluffa-install"));
  }
}
