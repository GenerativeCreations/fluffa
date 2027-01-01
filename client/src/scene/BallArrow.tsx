"use client";

import { useEffect, useState } from "react";
import { type BallIndicator, getBallIndicator, getMyIndicator } from "@/state/ballIndicator";
import { useGameStore } from "@/state/gameStore";

/** Points at the ball, or at the person's own athlete, when either is outside the picture. */
export function BallArrow() {
  const myId = useGameStore((s) => s.myPlayerId);
  const [arrows, setArrows] = useState<{ ball: BallIndicator | null; mine: BallIndicator | null }>({ ball: null, mine: null });

  useEffect(() => {
    const h = setInterval(() => {
      const ball = myId == null ? null : getBallIndicator(), mine = myId == null ? null : getMyIndicator();
      setArrows(was => was.ball === ball && was.mine === mine ? was : { ball, mine });
    }, 100);
    return () => clearInterval(h);
  }, [myId]);

  return <>
    {arrows.ball && <EdgeArrow at={arrows.ball} label="Ball" />}
    {arrows.mine && <EdgeArrow at={arrows.mine} label="You" own />}
  </>;
}

function EdgeArrow({ at, label, own }: { at: BallIndicator; label: string; own?: boolean }) {
  return <div className="fluffa-edge pointer-events-none absolute z-20" data-own={own || undefined} style={{ left: at.x, top: `min(${at.y}px, 100% - var(--fluffa-edge-clear))` }}>
    <svg viewBox="-12 -12 24 24" width="26" height="26" aria-hidden="true" style={{ rotate: `${at.rot}deg` }}><path d="M-6-8 10 0-6 8-2 0Z" fill="currentColor" stroke="#121b2e" strokeWidth="2.4" strokeLinejoin="round" paintOrder="stroke" /></svg>
    <span>{label}</span>
  </div>;
}
