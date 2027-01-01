import { useSyncExternalStore } from "react";

/** Dresses every ground for a holiday. Looks only: nothing here changes how a match plays. */
export interface Season {
  id: "new-year" | "valentines" | "halloween" | "winter";
  /** First and last day as month * 100 + day, in the player's own calendar; may run over the new year. */
  from: number; to: number;
  greeting: string;
  /** Pitchside screens that take over two of the usual sponsors. */
  boards: readonly { text: string; background: string; color: string }[];
  confetti: readonly string[];
  /** Shells over the stands, strong enough to show against a day sky. */
  fireworks?: readonly string[];
  /** Drifts down like snow, in these colours or plain white. */
  falling?: { colors?: readonly string[] };
}

export const SEASONS: readonly Season[] = [
  {
    id: "new-year", from: 1231, to: 102, greeting: "Happy New Year!", fireworks: ["#ff2466", "#ffc400", "#1677ff", "#ffffff"], confetti: ["#ffd84a", "#fff4c2", "#ff5fa2", "#5fd4ff"],
    boards: [{ text: "HAPPY NEW YEAR", background: "#1b1147", color: "#ffd84a" }, { text: "NEW YEAR, SAME ZOOMIES", background: "#ffd84a", color: "#1b1147" }],
  },
  {
    id: "valentines", from: 213, to: 214, greeting: "Happy Valentine's Day!", falling: { colors: ["#ff6f9c", "#ffc2d6"] }, confetti: ["#ff4f86", "#ffb3cb", "#ffffff"],
    boards: [{ text: "BE MY GOAL-ENTINE", background: "#d6246e", color: "#fff1f7" }, { text: "FREE HUGS AT FULL TIME", background: "#ffd0e0", color: "#8f1246" }],
  },
  {
    id: "halloween", from: 1025, to: 1031, greeting: "Happy Halloween!", falling: { colors: ["#ff8a1f", "#b5521b", "#7a3fc4"] }, confetti: ["#ff8a1f", "#7a3fc4", "#1d1526"],
    boards: [{ text: "TRICK OR TREATS", background: "#ff7a1a", color: "#1d1526" }, { text: "BOO THE REFEREE", background: "#2a1745", color: "#ff9d3c" }],
  },
  {
    id: "winter", from: 1218, to: 1226, greeting: "Happy holidays!", falling: {}, confetti: ["#d8343f", "#1f9d5a", "#ffffff", "#ffd84a"],
    boards: [{ text: "HAPPY HOLIDAYS", background: "#b3202c", color: "#ffffff" }, { text: "WARM PAWS, COLD NOSES", background: "#0f6b45", color: "#eafff6" }],
  },
];

export function seasonOn(date: Date): Season | null {
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  return SEASONS.find(({ from, to }) => from <= to ? day >= from && day <= to : day >= from || day <= to) ?? null;
}

let current: Season | null | undefined;
/** Today's holiday, settled once per visit. `?season=halloween` previews one and `?season=off` hides them. */
export function getSeason(): Season | null {
  if (typeof window === "undefined") return null;
  if (current === undefined) {
    const asked = new URLSearchParams(window.location.search).get("season");
    current = asked ? SEASONS.find(season => season.id === asked) ?? null : seasonOn(new Date());
  }
  return current;
}
const never = () => () => {};
export const useSeason = () => useSyncExternalStore(never, getSeason, () => null);
