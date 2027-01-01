import { COUNTRIES, type Kit } from "../state/countries";
import { crestId } from "../state/crestOwner";

/** What goes on a team's shield, in a 40 by 46 box: a nation's own flag, or a paw print for a custom club. */
export interface CrestArt { shield: string; flag: string | null; second: string; third: string; emblem: string }

/** Flat across the top with square shoulders, so the corner of a flag stays in view. */
const SHIELD = "M3 4H37V27Q37 40 20 45Q3 40 3 27Z";
/** The square flag laid over the shield; its corners just clear the edge. */
export const FLAG_BOX = { x: -1, y: 3, size: 42 } as const;

const dot = (x: number, y: number, r: number, ry = r) => `M${x - r} ${y}a${r} ${ry} 0 1 0 ${r * 2} 0a${r} ${ry} 0 1 0 ${-r * 2} 0Z`;
const PAW = dot(20, 29, 7, 5.6) + dot(12.2, 22.4, 2.8) + dot(17.2, 18.4, 2.9) + dot(22.8, 18.4, 2.9) + dot(27.8, 22.4, 2.8);

/** Two-letter country code, read from the flag emoji's pair of regional letters. */
export const flagCode = (emoji: string) => [...emoji].map(letter => String.fromCharCode(letter.codePointAt(0)! - 0x1f1e6 + 97)).join("");

export function crestArt(kit: Kit): CrestArt {
  const nation = COUNTRIES[crestId(kit)];
  return { shield: SHIELD, flag: nation ? `/flags/${flagCode(nation.flag)}.webp` : null, second: "M20 0H40V46H20Z", third: "M0 0H40V11H0Z", emblem: PAW };
}
