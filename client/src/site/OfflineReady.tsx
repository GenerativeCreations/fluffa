"use client";

import { useEffect } from "react";

/** Registers the small worker that shows a proper page, not a browser error, when the app opens with no connection. */
export function OfflineReady() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
