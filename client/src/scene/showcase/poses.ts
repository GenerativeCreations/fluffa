import { animalByIndex, animalFor, type AnimalDef, type Kit } from "../../state/countries";
import { keeperKits } from "../../state/matchKits";

export interface Pose { def: AnimalDef; kit: Kit; number: number; x: number; z: number; facing: number }
export interface Squad { custom: boolean; country: number; animals: readonly number[]; kit: Kit }

/** Which presentation the arena is dressed for, or null while a match is being played. */
export type ShowcaseMode = "front" | "lobby" | null;
export function showcaseMode(selectedMatchId: string | null, worldStatus: string, phase: number): ShowcaseMode {
  if (selectedMatchId == null) return "front";
  return worldStatus === "ready" && phase === 0 ? "lobby" : null;
}

const FACING = Math.PI / 2;
/** Three in front, two behind, mirrored about the centre spot. */
const PLACES: readonly (readonly [x: number, z: number])[] = [[-5.7, -3], [-1.9, .4], [-4.3, .7], [-6.8, .3], [-3, -3]];

/** Five athletes a side facing the main camera; `mine` always makes the picture. */
export function lobbyLineup(sides: readonly [Squad, Squad], teamSize: number, mine: { team: number; slot: number } | null): Pose[] {
  const keepers = keeperKits([sides[0].kit, sides[1].kit]);
  return sides.flatMap((side, team) => {
    const slots = [0, 1, 2, 3, 4].filter(slot => slot < teamSize);
    if (mine?.team === team && mine.slot >= slots.length) slots[1] = mine.slot;
    const mirror = team === 0 ? 1 : -1;
    return slots.map((slot, i) => ({
      def: side.custom ? animalByIndex(side.animals[slot] ?? 0) : animalFor(side.country, slot),
      kit: slot === 0 ? keepers[team] : side.kit,
      number: slot + 1,
      x: PLACES[i][0] * mirror, z: PLACES[i][1],
      facing: FACING - mirror * .22,
    }));
  });
}

/** Where the match ball waits at the captain's feet on the front page. */
export const FRONT_BALL = { x: 1.5, z: 2.3 };
/** Front-page cast: one star from each of five nations. */
export const FRONT_CAST: readonly (readonly [country: number, animal: string, x: number, z: number, turn?: number])[] = [
  [2, "fox", 0, 1.3], [0, "toucan", -2.8, .3, -.6], [7, "lion", 3.1, -.7], [28, "panda", -5.7, -1.4], [1, "penguin", 5.6, -.5],
];
