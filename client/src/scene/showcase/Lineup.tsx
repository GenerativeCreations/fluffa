"use client";

import { useEffect, useMemo, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { ANIMALS, COUNTRIES } from "@/state/countries";
import { useGameStore } from "@/state/gameStore";
import { getBuffer, pushSnapshot, removeEntity } from "@/state/worldBuffer";
import { Animal } from "../Animal";
import { useTeams } from "../hud/teams";
import { FRONT_BALL, FRONT_CAST, lobbyLineup, type Pose, type ShowcaseMode } from "./poses";

const CHEER_EVERY_MS = 2600;

/** Athletes posed for the front page, or both teams lined up while the lobby is open. */
export function Lineup({ mode }: { mode: Exclude<ShowcaseMode, null> }) {
  const teams = useTeams();
  const c0 = useGameStore(s => s.team0Custom), c1 = useGameStore(s => s.team1Custom);
  const t0 = useGameStore(s => s.team0Country), t1 = useGameStore(s => s.team1Country);
  const a0 = useGameStore(s => s.team0Animals), a1 = useGameStore(s => s.team1Animals);
  const teamSize = useGameStore(s => s.teamSize);
  const me = useGameStore(s => s.roster.find(player => player.id === s.myPlayerId));
  const myTeam = me?.team, mySlot = me?.slot;
  const poses = useMemo<Pose[]>(() => mode === "front"
    ? FRONT_CAST.map(([nation, animal, x, z, turn = 0], i) => ({ def: ANIMALS[animal], kit: COUNTRIES[nation].kit, number: 7 + i, x, z, facing: Math.PI / 2 + x * .045 + turn }))
    : lobbyLineup([
      { custom: c0, country: t0, animals: a0, kit: teams[0].kit },
      { custom: c1, country: t1, animals: a1, kit: teams[1].kit },
    ], teamSize, myTeam == null || mySlot == null ? null : { team: myTeam, slot: mySlot }),
  [mode, teams, c0, c1, t0, t1, a0, a1, teamSize, myTeam, mySlot]);
  // One athlete at a time waves to the stand.
  const [cheering, setCheering] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setCheering(n => n + 1), CHEER_EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  useFrame(() => {
    // Joining or leaving a match empties the shared buffers, so refill whenever a pose is stale.
    poses.forEach((pose, i) => {
      const last = getBuffer(`show:${i}`)?.at(-1);
      if (last?.x === pose.x && last.z === pose.z && last.facing === pose.facing) return;
      removeEntity(`show:${i}`);
      pushSnapshot(`show:${i}`, { t: Date.now(), x: pose.x, z: pose.z, facing: pose.facing });
    });
    if (mode === "front" && getBuffer("ball")?.at(-1)?.x !== FRONT_BALL.x) {
      removeEntity("ball");
      pushSnapshot("ball", { t: Date.now(), x: FRONT_BALL.x, z: FRONT_BALL.z, y: 0, facing: 0 });
    }
  }, -10);
  // A match brings its own ball.
  useEffect(() => { if (mode === "front") return () => removeEntity("ball"); }, [mode]);
  useEffect(() => () => { for (let i = 0; i < 10; i++) removeEntity(`show:${i}`); }, []);
  const active = poses.length ? cheering * 3 % poses.length : -1;
  return <>{poses.map((pose, i) => <Animal
    key={`${i}:${pose.def.name}`}
    id={9000 + i}
    entity={`show:${i}`}
    def={pose.def}
    kit={pose.kit}
    num={pose.number}
    isMe={false}
    hideLabels
    posed
    emote={i === active ? 3 : 0}
  />)}</>;
}
