// A World Cup run as the server reports it, and the words the menus put on it.

export interface CupRun {
  identity: string;
  matchId: string;
  /** Whether this run currently decides its match's fixture. */
  playing: boolean;
  nation: number;
  level: number;
  /** Country ids: round of 16, quarter-final, semi-final, final. */
  opponents: number[];
  /** (for, against) for each finished round. */
  scores: number[];
  /** 0 still in it, 1 champion, 2 knocked out. */
  state: number;
  titles: number;
}

export const ROUNDS = ["Round of 16", "Quarter-final", "Semi-final", "Final"] as const;
export const LEVELS = ["Easy", "Normal", "Hard", "Legend"] as const;

export interface CupTie { round: string; opponent: number; score: [number, number] | null; status: "won" | "lost" | "next" | "later" }

/** Every tie on the road to the final, played or not. */
export function cupTies(run: CupRun): CupTie[] {
  const played = run.scores.length / 2;
  return ROUNDS.map((round, i) => {
    const score: [number, number] | null = i < played ? [run.scores[i * 2], run.scores[i * 2 + 1]] : null;
    return { round, opponent: run.opponents[i], score,
      status: score ? (score[0] > score[1] ? "won" : "lost") : i === played && run.state === 0 ? "next" : "later" };
  });
}

/** The round being played, or the one just decided once the final whistle has gone. */
export function cupRoundName(run: CupRun, finished: boolean): string {
  const played = run.scores.length / 2;
  return ROUNDS[Math.max(0, Math.min(ROUNDS.length - 1, finished ? played - 1 : played))];
}

/** What the final whistle means for the run. */
export function cupVerdict(run: CupRun): string {
  if (run.state === 1) return "win the World Cup!";
  const played = run.scores.length / 2;
  if (run.state === 2) return played === ROUNDS.length ? "win the World Cup!" : "knock you out!";
  return `are through to the ${ROUNDS[played].toLowerCase()}!`;
}

/** Whether the winners get the trophy: in every friendly, but in a World Cup run only once the final is played. */
export function trophyAtStake(run: CupRun | null): boolean {
  return !run || run.scores.length / 2 === ROUNDS.length;
}

/** The run that decides this match, whoever it belongs to. */
export function runInMatch(runs: Record<string, CupRun>, matchId: string | null, cupSide: number): CupRun | null {
  if (!cupSide) return null;
  return Object.values(runs).find(run => run.playing && run.matchId === matchId) ?? null;
}
