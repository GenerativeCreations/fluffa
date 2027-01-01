"use client";

import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { directoryReady, retryConnection, startTraining } from "@/net/spacetime";
import { browserHref, replaceBrowserUrl, serverHref, subscribeBrowserLocation } from "@/state/browserLocation";
import { useGameStore } from "@/state/gameStore";
import { PRACTICE, SCRIMMAGE, trainingFromSearch, withoutTraining, type TrainingMode } from "@/state/lessons";
import { ConnectionNotice } from "./ConnectionNotice";
import { Logo } from "./hud/Logo";

const useStarting = create<{ mode: TrainingMode | null }>(() => ({ mode: null }));

/** Straight onto a pitch of one's own, behind a curtain until it is there. */
export async function beginTraining(mode: TrainingMode): Promise<void> {
  if (useStarting.getState().mode != null) return;
  useStarting.setState({ mode });
  try {
    for (const until = Date.now() + 15_000; !directoryReady() && Date.now() < until;) await new Promise(resolve => window.setTimeout(resolve, 60));
    if (await startTraining(mode)) for (const until = Date.now() + 15_000; useGameStore.getState().worldStatus === "loading" && Date.now() < until;) await new Promise(resolve => window.setTimeout(resolve, 60));
  } finally { useStarting.setState({ mode: null }); }
}

/** The "learn to play" row of the front menu. */
export function TrainingChoices() {
  const connected = useGameStore(s => s.status === "connected");
  return <div className="fluffa-learn" role="group" aria-label="Learn to play">
    <button type="button" disabled={!connected} onClick={() => void beginTraining(SCRIMMAGE)}>Scrimmage<small>Learn as you play</small></button>
    <button type="button" disabled={!connected} onClick={() => void beginTraining(PRACTICE)}>Practice<small>Just run around</small></button>
  </div>;
}

/** Starts a mode asked for by the address, and covers the menus while one is being set up. */
export function TrainingStart() {
  const mode = useStarting(s => s.mode), status = useGameStore(s => s.status);
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const asked = href === "" ? null : trainingFromSearch(new URL(href).search);
  useEffect(() => {
    if (asked == null || status !== "connected") return;
    replaceBrowserUrl(withoutTraining(window.location.href));
    void beginTraining(asked);
  }, [asked, status]);
  const waiting = mode ?? asked;
  if (waiting == null) return null;
  return <div data-fluffa-hud-essential className="fluffa-menu fluffa-front absolute inset-0 z-30">
    <div className="fluffa-front-column">
      <Logo size={88} />
      <p role="status" className="fluffa-front-pitch">{waiting === PRACTICE ? "Opening the training pitch…" : "Setting up your scrimmage…"}</p>
      <ConnectionNotice status={status} onRetry={retryConnection} />
    </div>
  </div>;
}
