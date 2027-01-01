/** IDs mirror the server role_anchor definitions; counts exclude the goalkeeper. */
export const FORMATIONS = {
  5: [{ id: 0, name: "2-2", lines: "2 defenders · 2 attackers" }],
  7: [{ id: 0, name: "2-3-1", lines: "2 defenders · 3 midfielders · 1 attacker" }],
  11: [
    { id: 0, name: "4-3-3", lines: "4 defenders · 3 midfielders · 3 attackers" },
    { id: 1, name: "4-4-2", lines: "4 defenders · 4 midfielders · 2 attackers" },
    { id: 2, name: "4-2-3-1", lines: "4 defenders · 2 holding mids · 3 attacking mids · 1 attacker" },
  ],
} as const;

export function formationsFor(size: number) {
  return FORMATIONS[size as keyof typeof FORMATIONS] ?? [];
}

export function formationName(size: number, id: number): string {
  return formationsFor(size).find((formation) => formation.id === id)?.name ?? "Unavailable";
}

export function canChooseFormation(status: string, worldStatus: string, phase: number, myTeam: number | null, team: number): boolean {
  return status === "connected" && worldStatus === "ready" && phase === 0 && myTeam === team;
}
