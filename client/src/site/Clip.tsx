"use client";

import { useEffect, useRef, useState } from "react";

/** A silent looping piece of match footage. Plays only while in view, and not at all for people who prefer stillness. */
export function Clip({ name, label, className, eager = false }: { name: string; label: string; className?: string; eager?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const film = video.current;
    if (!film) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false, held = still.matches;
    const update = () => { if (visible && !held) void film.play().catch(() => {}); else film.pause(); };
    const hold = (event: Event) => { held = (event as CustomEvent<boolean>).detail; update(); };
    const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }, { threshold: .15 });
    const sync = () => setPaused(held);
    sync();
    watch.observe(film);
    film.addEventListener("fluffa-hold", hold);
    return () => { watch.disconnect(); film.removeEventListener("fluffa-hold", hold); };
  }, []);

  const toggle = () => {
    video.current?.dispatchEvent(new CustomEvent("fluffa-hold", { detail: !paused }));
    setPaused(!paused);
  };

  return (
    <div className={`site-clip ${className ?? ""}`}>
      <video ref={video} muted loop playsInline preload={eager ? "auto" : "none"} poster={`/site/${name}.jpg`} aria-label={label}>
        <source src={`/site/${name}.mp4`} type="video/mp4" />
      </video>
      <button type="button" onClick={toggle} aria-label={paused ? `Play video: ${label}` : `Pause video: ${label}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">{paused ? <path d="M7 4.5v15l12.5-7.5Z" /> : <path d="M6 5h4.5v14H6ZM13.5 5H18v14h-4.5Z" />}</svg>
      </button>
    </div>
  );
}
