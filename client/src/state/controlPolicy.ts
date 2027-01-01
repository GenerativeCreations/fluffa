/**
 * Whether Tab belongs to the game rather than to the browser. Seated in a match under way it always
 * does while the page or pitch has focus (check that first): with Shift down (that is sprinting), auto-repeating, or when
 * nobody can be switched to just now. A Tab let through moves focus onto an on-screen button, which
 * drops the keys being held and ignores every one after. Escape is the way to the on-screen controls.
 */
export function tabBelongsToGame(seated: boolean, phase: number): boolean {
  return seated && phase >= 1 && phase <= 4;
}

/** One press changes player once, sprinting or not; browser and system Tab chords are left alone. */
export function isPlainTab(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">): boolean {
  return event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Global gameplay shortcuts only apply while focus is on the page or pitch itself. */
export function isGameplayShortcutTarget(tagName: string | null, id: string | null): boolean {
  return tagName?.toUpperCase() === "BODY" || id === "fluffa-game";
}

export function shouldCancelActionsForFocus(tagName: string | null, id: string | null): boolean {
  return !isGameplayShortcutTarget(tagName, id);
}

export function isHoldControlKey(key: string, repeat = false): boolean {
  return !repeat && (key === " " || key === "Enter");
}

export function isPitchExitShortcut(key: string, pitchFocused: boolean): boolean {
  return key.toLowerCase() === "escape" && pitchFocused;
}

/** Disposable UI databases are selectable only by a development client on our local test server. */
export function selectTestDatabase(configured: string, uri: string, search: string, production: boolean): string {
  if (production) return configured;
  try {
    const endpoint = new URL(uri);
    const candidate = new URLSearchParams(search).get("testdb") ?? "";
    if (["ws:", "wss:", "http:", "https:"].includes(endpoint.protocol)
        && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
        && endpoint.port === "3001" && /^fluffa-e2e-ui-[a-z0-9-]+$/.test(candidate)) return candidate;
  } catch { /* An invalid endpoint cannot enable a test override. */ }
  return configured;
}
