"use client";

import { useEffect, useState } from "react";
import { useGameStore, type GameEventLite } from "@/state/gameStore";
import { Icon, type IconName } from "./hud/icons";
import { athleteName } from "./hud/names";
import { useTeams } from "./hud/teams";
import { serverNowMs } from "@/state/matchClock";

const ICON: Record<number, IconName> = {
  0: "ball",
  1: "boot",
  2: "impact",
  3: "bomb",
  4: "star",
  5: "glove",
  6: "flag",
  7: "post",
  8: "wind",
  9: "yellow",
  10: "red",
};

function line(e: GameEventLite): string {
  switch (e.kind) {
    case 0:
      return `Goal: ${e.who}`;
    case 1:
      return `${e.who} slides in`;
    case 2:
      return `Super kick: ${e.who}`;
    case 3:
      return "Kaboom! The ball scatters";
    case 4:
      return `Hat-trick for ${e.who}!`;
    case 5:
      return "Throw-in";
    case 6:
      return "Corner kick";
    case 7:
      return "Goal kick";
    case 8:
      return `Foul by ${e.who}`;
    case 9:
      return `Yellow card: ${e.who}`;
    case 10:
      return `Red card: ${e.who} is off!`;
    default:
      return e.who;
  }
}

export function CommentaryTicker() {
  const events = useGameStore((s) => s.events);
  const teams = useTeams();
  const [, force] = useState(0);
  useEffect(() => {
    const h = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(h);
  }, []);

  const now = serverNowMs();
  const recent = events.filter((e) => now - e.atMs < 6000).slice(-4);
  if (recent.length === 0) return null;

  return (
    <div className="pointer-events-none absolute fluffa-commentary z-20 flex flex-col gap-1">
      {recent.map((e) => (
        <div
          key={e.id}
          className="fluffa-ticker"
          style={{ ["--team" as string]: e.kind === 3 ? "#ffd93b" : teams[e.team === 1 ? 1 : 0].kit.jersey }}
        >
          <Icon name={ICON[e.kind] ?? "paw"} size={17} />
          {line({ ...e, who: athleteName(useGameStore.getState(), e.team, e.who) })}
        </div>
      ))}
    </div>
  );
}
