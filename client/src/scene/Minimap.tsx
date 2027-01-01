"use client";

import { useEffect, useRef } from "react";
import { useGameStore } from "@/state/gameStore";
import { usePitchGeometry } from "./pitchGeometry";
import { drawMinimap } from "./minimapDrawing";
import { useTeams } from "./hud/teams";
import { mapCover } from "./match/cameraFollow";

const WIDTH = 168, HEIGHT = 106, DENSITY = 2;

export function Minimap() {
  const roster = useGameStore((s) => s.roster);
  const myId = useGameStore((s) => s.myPlayerId);
  const celebrating = useGameStore((s) => s.phase !== 2);
  const geometry = usePitchGeometry();
  const [home, away] = useTeams();
  const cvs = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    // setInterval (not rAF) so it keeps drawing even when the tab is unfocused.
    const h = setInterval(() => {
      const c = cvs.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      c.toggleAttribute("data-covering", mapCover.on);
      ctx.setTransform(DENSITY, 0, 0, DENSITY, 0, 0);
      const drawn = drawMinimap(ctx, WIDTH, HEIGHT, roster, myId, undefined, geometry, [home.kit.jersey, away.kit.jersey]);
      if (process.env.NODE_ENV !== "production") {
        c.dataset.playerMarkers = String(drawn.drawnPlayerIds.length);
        c.dataset.playerIds = drawn.drawnPlayerIds.join(",");
        c.dataset.controlledMarkers = String(drawn.controlledMarkers);
        c.dataset.ballMarkers = String(drawn.ballMarkers);
      }
    }, 80);
    return () => clearInterval(h);
  }, [roster, myId, geometry, home, away]);

  return (
    <canvas
      aria-hidden="true"
      data-aside={celebrating || undefined}
      ref={cvs}
      width={WIDTH * DENSITY}
      height={HEIGHT * DENSITY}
      className="pointer-events-none absolute fluffa-minimap z-20 overflow-hidden rounded-xl"
    />
  );
}
