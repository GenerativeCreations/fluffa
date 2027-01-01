"use client";

import { useEffect, useSyncExternalStore } from "react";
import { actionKey, boundTo, keyCode, useBindings } from "@/state/bindings";
import { hushSound, musicOn, soundOn, subscribeSound, toggleMusic, toggleSound, unlockSound } from "@/state/sound/engine";

/** One switch for everything you can hear; a key does the same (M, or N for the music, unless changed). It also wakes the sound on the first click or key. */
export function SoundButton({ className = "" }: { className?: string }) {
  const on = useSyncExternalStore(subscribeSound, soundOn, () => true);
  const label = useBindings(state => actionKey("sound", state));
  useEffect(() => {
    const wake = () => unlockSound(), away = () => hushSound(document.hidden);
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const action = boundTo(useBindings.getState().keys, keyCode(event))?.action;
      if (action !== "sound" && action !== "music" || event.metaKey || event.ctrlKey || event.altKey || event.repeat || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (action === "music") toggleMusic(); else toggleSound();
    };
    window.addEventListener("pointerdown", wake); window.addEventListener("keydown", wake); window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", away);
    return () => {
      window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", away);
    };
  }, []);
  return <button type="button" onClick={toggleSound} aria-pressed={on} title={`Sound ${on ? "on" : "off"} (${label})`} aria-label="Sound"
    className={`fluffa-glass flex h-11 w-11 items-center justify-center rounded-xl text-white transition active:scale-95 ${className}`}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.500Z" fill="currentColor" />
      {on ? <path d="M15.500 9.200a4 4 0 0 1 0 5.600M18.200 6.500a8 8 0 0 1 0 11" /> : <path d="m16 9.500 5 5m0-5-5 5" />}
    </svg>
  </button>;
}

/** Music alone, for anyone who wants only the crowd and the ball. Lives beside SoundButton, which listens for its key. */
export function MusicButton({ className = "" }: { className?: string }) {
  const on = useSyncExternalStore(subscribeSound, () => soundOn() && musicOn(), () => true);
  const label = useBindings(state => actionKey("music", state));
  return <button type="button" onClick={toggleMusic} aria-pressed={on} title={`Music ${on ? "on" : "off"} (${label})`} aria-label="Music"
    className={`fluffa-glass flex h-11 w-11 items-center justify-center rounded-xl text-white transition active:scale-95 ${className}`}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 17V5.500l10-2V15" /><circle cx="6.500" cy="17" r="2.500" fill="currentColor" /><circle cx="16.500" cy="15" r="2.500" fill="currentColor" />
      {!on && <path d="m3 3 18 18" />}
    </svg>
  </button>;
}
