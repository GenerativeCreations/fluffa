import { animalByIndex, animalFor, type AnimalDef } from "@/state/countries";
import type { useGameStore } from "@/state/gameStore";

type Sides = Pick<ReturnType<typeof useGameStore.getState>, "team0Custom" | "team1Custom" | "team0Country" | "team1Country" | "team0Animals" | "team1Animals">;

/** The server names computer athletes "CPU 4"; on screen they go by their animal. */
export function athleteName(state: Sides, team: number, name: string): string {
  const slot = Number(/^CPU (\d+)$/.exec(name)?.[1]) - 1;
  if (!(slot >= 0)) return name;
  const away = team === 1;
  if (away ? state.team1Custom : state.team0Custom) return animalByIndex((away ? state.team1Animals : state.team0Animals)[slot] ?? 0).name;
  return animalFor(away ? state.team1Country : state.team0Country, slot).name;
}

/** The animal a named athlete plays as, for scorer cards. */
export function athleteAnimal(state: Sides & Pick<ReturnType<typeof useGameStore.getState>, "roster">, team: number, name: string): AnimalDef | null {
  const slot = state.roster.find(player => player.team === team && player.name === name)?.slot;
  if (slot == null) return null;
  const away = team === 1;
  return (away ? state.team1Custom : state.team0Custom)
    ? animalByIndex((away ? state.team1Animals : state.team0Animals)[slot] ?? 0)
    : animalFor(away ? state.team1Country : state.team0Country, slot);
}
