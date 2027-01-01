"use client";

import { Icon } from "./hud/icons";
import { useGameStore } from "@/state/gameStore";

export function Leaderboard() {
  const profiles = useGameStore((s) => s.profiles);
  const top = [...profiles]
    .sort((a, b) => b.wins - a.wins || b.goals - a.goals)
    .slice(0, 5);
  if (top.length === 0) return null;
  return (
    <details className="fluffa-panel fluffa-table">
      <summary><Icon name="trophy" size={20} /> Leaderboard<small>{top[0].name} leads</small></summary>
      <table>
        <thead>
          <tr><th scope="col">Player</th><th scope="col" title="Wins">W</th><th scope="col" title="Goals">G</th><th scope="col" title="Matches played">P</th></tr>
        </thead>
        <tbody>
          {top.map((p) => <tr key={p.identity}><td>{p.name}</td><td>{p.wins}</td><td>{p.goals}</td><td>{p.matches}</td></tr>)}
        </tbody>
      </table>
    </details>
  );
}
