"use client";

import { useSyncExternalStore } from "react";
import type { ConnStatus } from "@/state/gameStore";

function subscribeOnline(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

/** Browser connectivity is a presentation hint; the SDK still owns retries and identity. */
export function ConnectionNotice({ status, onRetry }: { status: ConnStatus; onRetry: () => void }) {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  if (status === "connected" && online) return null;
  const message = !online
    ? "You’re offline. Fluffa needs an internet connection to play."
    : status === "connecting"
      ? "Connecting to Fluffa…"
      : "The game connection was interrupted. Reconnecting with your saved identity…";
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl bg-[#121b2e]/90 px-3 py-2 text-sm text-white ring-1 ring-[#ffd93b]/60">
      <p role="status" aria-live="polite" className="min-w-0 flex-1">{message}</p>
      {online && status !== "connecting" && (
        <button type="button" onClick={onRetry} className="fluffa-ghost">Retry connection</button>
      )}
    </div>
  );
}
