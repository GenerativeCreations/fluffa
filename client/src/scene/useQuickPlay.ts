"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { directoryReady, joinMatch, lastJoinedName, setReady, setTeamCountry } from "@/net/spacetime";
import { browserHref, replaceBrowserUrl, serverHref, subscribeBrowserLocation } from "@/state/browserLocation";
import { useGameStore } from "@/state/gameStore";
import { quickPlayFromSearch, withoutQuickPlay, type QuickPlayRequest } from "@/state/quickPlay";
import { createAndOpen } from "./MatchBrowser";

type GameState = ReturnType<typeof useGameStore.getState>;

/** Resolves true once the game reaches a state, or false if it has not in time. */
function reached(test: (state: GameState) => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => { window.clearTimeout(timer); unsubscribe(); resolve(ok); };
    const check = () => { if (test(useGameStore.getState())) done(true); };
    const timer = window.setTimeout(() => done(false), timeoutMs);
    const unsubscribe = useGameStore.subscribe(check);
    check();
  });
}

/** The match list follows the connection by a moment, and nothing announces it. */
async function directoryArrived(timeoutMs = 15_000): Promise<boolean> {
  for (const until = Date.now() + timeoutMs; !directoryReady();) {
    if (Date.now() > until) return false;
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  return true;
}

/** Create a match and take a place in it, then wait for a friend or kick off. Any step that fails leaves the normal menus. */
async function setUp({ nation, friend }: QuickPlayRequest, name: string) {
  if (!(await directoryArrived()) || !(await createAndOpen()) || !(await reached((s) => s.worldStatus === "ready", 20_000))) return;
  if (!(await joinMatch(name))) return;
  // Hold the curtain until the lobby shows our place, or the teams walk out, so nothing flashes past.
  if (!(await reached((s) => s.myPlayerId != null, 5_000)) || useGameStore.getState().phase !== 0) return;
  if (nation != null) setTeamCountry(nation);
  if (friend) return;
  setReady(true);
  await reached((s) => s.phase !== 0, 5_000);
}

export interface QuickPlay {
  /** True while a match is being set up. */
  starting: boolean;
  /** True while we wait to hear what a friend should see this person called. */
  naming: boolean;
  playNow: () => void;
  /** Without a name, one used before is used again; the first time, it is asked for. */
  playWithFriend: (name?: string) => void;
  cancelNaming: () => void;
}

/** Starts a match of one's own, from the menu or because the address asked for it. */
export function useQuickPlay(): QuickPlay {
  const status = useGameStore((s) => s.status);
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const [starting, setStarting] = useState(false);
  const [naming, setNaming] = useState(false);
  const asked = href !== "" && quickPlayFromSearch(new URL(href).search) != null;

  const start = useCallback((request: QuickPlayRequest, name?: string) => {
    const known = name ?? lastJoinedName();
    if (request.friend && !known) { setNaming(true); return; }
    setNaming(false);
    setStarting(true);
    void setUp(request, known || "Player").finally(() => setStarting(false));
  }, []);

  useEffect(() => {
    if (!asked || status !== "connected") return;
    const request = quickPlayFromSearch(window.location.search);
    if (!request) return;
    replaceBrowserUrl(withoutQuickPlay(window.location.href));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is spent, so this carries the wait on
    start(request);
  }, [asked, status, start]);

  return {
    starting: asked || starting,
    naming,
    playNow: useCallback(() => start({ nation: null, friend: false }), [start]),
    playWithFriend: useCallback((name?: string) => start({ nation: null, friend: true }, name), [start]),
    cancelNaming: useCallback(() => setNaming(false), []),
  };
}
