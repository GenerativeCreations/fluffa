import { useMemo } from "react";
import { country, customKit, kitFor, type Kit } from "@/state/countries";
import { matchKits } from "@/state/matchKits";
import { useGameStore } from "@/state/gameStore";

export interface TeamBadge { name: string; code: string; kit: Kit }

const CODES: Record<string, string> = {
  Spain: "ESP", Netherlands: "NED", Japan: "JPN", "South Korea": "KOR", Nigeria: "NGA", Croatia: "CRO",
  Morocco: "MAR", Cameroon: "CMR", UK: "UK", "South Africa": "RSA", "Ivory Coast": "CIV", Algeria: "ALG", China: "CHN",
  "Saudi Arabia": "KSA", Iran: "IRN", Indonesia: "IDN", "Türkiye": "TUR", Switzerland: "SUI", Iceland: "ISL", Ireland: "IRL", "New Zealand": "NZL",
  USA: "USA",
};

/** Three-letter scoreboard code. Custom clubs use their initials or first letters. */
export function teamCode(name: string): string {
  if (CODES[name]) return CODES[name];
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length >= 3 ? words.slice(0, 3).map(word => [...word][0]).join("") : [...(words[0] ?? "XI")].slice(0, 3).join("");
  return letters.toUpperCase() || "XI";
}

/** Both sides as they take the field, with any shirt clash already resolved. */
export function useTeams(): [TeamBadge, TeamBadge] {
  const t0 = useGameStore(s => s.team0Country), t1 = useGameStore(s => s.team1Country);
  const c0 = useGameStore(s => s.team0Custom), c1 = useGameStore(s => s.team1Custom);
  const k0 = useGameStore(s => s.team0Kit), k1 = useGameStore(s => s.team1Kit);
  const n0 = useGameStore(s => s.team0Name), n1 = useGameStore(s => s.team1Name);
  const host = useGameStore(s => s.host);
  return useMemo(() => {
    const badge = (custom: boolean, id: number, kit: number, clubName: string): TeamBadge => {
      const name = custom ? clubName || "Custom XI" : country(id).name;
      return { name, code: teamCode(name), kit: custom ? customKit(kit) : kitFor(id) };
    };
    const teams: [TeamBadge, TeamBadge] = [badge(c0, t0, k0, n0), badge(c1, t1, k1, n1)];
    const kits = matchKits(teams[0].kit, teams[1].kit, host);
    return [{ ...teams[0], kit: kits[0] }, { ...teams[1], kit: kits[1] }];
  }, [host, t0, t1, c0, c1, k0, k1, n0, n1]);
}

/** Dark or light lettering, whichever stays readable on a kit colour. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return r * .2126 + g * .7152 + b * .0722 > .32 ? "#141b2b" : "#ffffff";
}
