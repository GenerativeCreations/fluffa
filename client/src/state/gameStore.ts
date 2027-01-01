// Reactive store — DISCRETE events ONLY (connection, identity, roster, match
// score/phase/half/overtime, the commentary feed, and leaderboard profiles).
// Per-frame motion lives in worldBuffer; the per-tick clock in matchClock.

import { create } from "zustand";
import type { CupRun } from "./cup";
import type { Training } from "./lessons";

export type ConnStatus = "connecting" | "connected" | "disconnected" | "error";

export interface PlayerMeta {
  id: number;
  team: number;
  slot: number;
  name: string;
  ready: boolean;
  goals: number;
  chat: boolean;
  emote: number;
  isMe: boolean;
  isBot: boolean;
  downedUntilMs: number;
  slideUntilMs: number;
  yellow: number;
  red: boolean;
}

export interface GameEventLite {
  id: number;
  kind: number; // 0 goal, 1 tackle, 2 super, 3 kaboom, 4 hattrick
  team: number;
  who: string;
  atMs: number;
}

export interface ProfileLite {
  identity: string;
  name: string;
  goals: number;
  matches: number;
  wins: number;
}

export interface MatchListingLite {
  matchId: string;
  phase: number;
  teamSize: number;
  connectedHumans: number;
  availableSlots: number;
  createdMs: number;
  expiryDeadlineMs: number;
}

export type WorldStatus = "idle" | "loading" | "ready";

interface GameState {
  status: ConnStatus;
  error: string | null;
  identity: string | null;
  authRecovery: boolean;
  setAuthRecovery: (value: boolean) => void;
  actionError: string | null;
  setActionError: (value: string | null) => void;
  selectedMatchId: string | null;
  worldStatus: WorldStatus;
  matchNotice: string | null;
  matchListings: MatchListingLite[];

  myPlayerId: number | null;
  myTeam: number | null;

  score0: number;
  score1: number;
  phase: number;
  half: number;
  overtime: boolean;
  team0Country: number;
  team1Country: number;
  team0Custom: boolean;
  team1Custom: boolean;
  team0Kit: number;
  team1Kit: number;
  team0Animals: number[];
  team1Animals: number[];
  host: number;
  teamSize: number;
  geometryVersion: number;
  team0Formation: number;
  team1Formation: number;
  team0Name: string;
  team1Name: string;

  /** Computer opponents: 0 easy to 3 legend. */
  level: number;
  /** 0 in a friendly, otherwise 1 + the side playing its World Cup run. */
  cupSide: number;
  /** World Cup runs this client can see: its own, and the one deciding the current match. */
  cupRuns: Record<string, CupRun>;

  /** Solo practice and scrimmage matches, by match id. Everybody's, so that they can be kept out of the match list. */
  trainings: Record<string, Training>;

  roster: PlayerMeta[];
  events: GameEventLite[];
  profiles: ProfileLite[];

  setStatus: (status: ConnStatus, error?: string | null) => void;
  setSelection: (matchId: string | null, status?: WorldStatus) => void;
  setWorldStatus: (status: WorldStatus) => void;
  setMatchNotice: (notice: string | null) => void;
  upsertMatchListing: (listing: MatchListingLite) => void;
  removeMatchListing: (matchId: string) => void;
  resetMatchWorld: () => void;
  resetConnection: () => void;
  resetWorld: () => void;
  setIdentity: (identity: string) => void;
  setMyPlayer: (id: number, team: number) => void;
  clearMyPlayer: () => void;
  upsertPlayer: (meta: PlayerMeta) => void;
  removePlayer: (id: number) => void;
  setMatch: (score0: number, score1: number, phase: number, half: number, overtime: boolean) => void;
  setTeamCountries: (team0Country: number, team1Country: number) => void;
  setSides: (
    s: Pick<
      GameState,
      | "team0Country"
      | "team1Country"
      | "team0Custom"
      | "team1Custom"
      | "team0Kit"
      | "team1Kit"
      | "team0Animals"
      | "team1Animals"
      | "host"
      | "teamSize"
      | "geometryVersion"
      | "team0Formation"
      | "team1Formation"
      | "team0Name"
      | "team1Name"
    > & Partial<Pick<GameState, "level" | "cupSide">>,
  ) => void;
  setCupRun: (run: CupRun) => void;
  setTraining: (training: Training) => void;
  removeTraining: (matchId: string) => void;
  addEvent: (e: GameEventLite) => void;
  removeEvent: (id: number) => void;
  setLeaderboard: (profiles: ProfileLite[]) => void;
}

function sameOrderedAnimals(a: number[], b: number[]): boolean {
  return a === b || (a.length === b.length && a.every((value, i) => value === b[i]));
}

export const useGameStore = create<GameState>((set) => ({
  status: "connecting",
  error: null,
  identity: null,
  authRecovery: false,
  setAuthRecovery: (authRecovery) => set({ authRecovery }),
  actionError: null,
  selectedMatchId: null,
  worldStatus: "idle",
  matchNotice: null,
  matchListings: [],
  setActionError: (actionError) => set({ actionError }),
  myPlayerId: null,
  myTeam: null,
  score0: 0,
  score1: 0,
  phase: 0,
  half: 1,
  overtime: false,
  team0Country: 0,
  team1Country: 0,
  team0Custom: false,
  team1Custom: false,
  team0Kit: 0,
  team1Kit: 0,
  team0Animals: [],
  team1Animals: [],
  host: 0,
  teamSize: 5,
  geometryVersion: 1,
  team0Formation: 0,
  team1Formation: 0,
  team0Name: "",
  team1Name: "",
  level: 0,
  cupSide: 0,
  cupRuns: {},
  trainings: {},
  roster: [],
  events: [],
  profiles: [],

  setStatus: (status, error = null) => set({ status, error }),
  setSelection: (selectedMatchId, worldStatus = selectedMatchId == null ? "idle" : "loading") =>
    set({ selectedMatchId, worldStatus }),
  setWorldStatus: (worldStatus) => set({ worldStatus }),
  setMatchNotice: (matchNotice) => set({ matchNotice }),
  upsertMatchListing: (listing) =>
    set((s) => {
      if (s.trainings[listing.matchId]) return s;
      const i = s.matchListings.findIndex((row) => row.matchId === listing.matchId);
      if (i === -1) return { matchListings: [...s.matchListings, listing] };
      const next = s.matchListings.slice();
      next[i] = listing;
      return { matchListings: next };
    }),
  removeMatchListing: (matchId) =>
    set((s) => ({ matchListings: s.matchListings.filter((row) => row.matchId !== matchId) })),
  resetMatchWorld: () =>
    set({ myPlayerId: null, myTeam: null, roster: [], events: [],
      score0: 0, score1: 0, phase: 0, half: 1, overtime: false,
      team0Country: 0, team1Country: 0, team0Custom: false, team1Custom: false,
      team0Kit: 0, team1Kit: 0, team0Animals: [], team1Animals: [],
      host: 0, teamSize: 5, geometryVersion: 1, team0Formation: 0, team1Formation: 0, team0Name: "", team1Name: "", level: 0, cupSide: 0, actionError: null }),
  setTraining: (training) => set((s) => ({
    trainings: { ...s.trainings, [training.matchId]: training },
    matchListings: s.matchListings.filter((row) => row.matchId !== training.matchId),
  })),
  removeTraining: (matchId) => set((s) => {
    const trainings = { ...s.trainings };
    delete trainings[matchId];
    return { trainings };
  }),
  resetConnection: () =>
    set((s) => ({ trainings: {}, identity: null, myPlayerId: null, myTeam: null, roster: [], events: [], profiles: [],
      matchListings: [], worldStatus: s.selectedMatchId == null ? "idle" : "loading",
      score0: 0, score1: 0, phase: 0, half: 1, overtime: false,
      team0Country: 0, team1Country: 0, team0Custom: false, team1Custom: false,
      team0Kit: 0, team1Kit: 0, team0Animals: [], team1Animals: [],
      host: 0, teamSize: 5, geometryVersion: 1, team0Formation: 0, team1Formation: 0, team0Name: "", team1Name: "", level: 0, cupSide: 0, actionError: null })),
  // Wipe transient world state so a reconnect repopulates from scratch (no ghost
  // players/events left over from the dropped session).
  resetWorld: () =>
    set({ identity: null, myPlayerId: null, myTeam: null, roster: [], events: [], profiles: [],
      selectedMatchId: null, worldStatus: "idle", matchNotice: null, matchListings: [],
      score0: 0, score1: 0, phase: 0, half: 1, overtime: false,
      team0Country: 0, team1Country: 0, team0Custom: false, team1Custom: false,
      team0Kit: 0, team1Kit: 0, team0Animals: [], team1Animals: [],
      host: 0, teamSize: 5, geometryVersion: 1, team0Formation: 0, team1Formation: 0, team0Name: "", team1Name: "", level: 0, cupSide: 0, actionError: null }),
  setIdentity: (identity) => set({ identity }),
  setCupRun: (run) => set((s) => ({ cupRuns: { ...s.cupRuns, [run.identity]: run } })),
  setMyPlayer: (myPlayerId, myTeam) => set({ myPlayerId, myTeam }),
  clearMyPlayer: () => set({ myPlayerId: null, myTeam: null }),

  upsertPlayer: (meta) =>
    set((s) => {
      const i = s.roster.findIndex((p) => p.id === meta.id);
      if (i === -1) return { roster: [...s.roster, meta] };
      const next = s.roster.slice();
      next[i] = meta;
      return { roster: next };
    }),
  removePlayer: (id) => set((s) => ({ roster: s.roster.filter((p) => p.id !== id) })),

  setMatch: (score0, score1, phase, half, overtime) => set({ score0, score1, phase, half, overtime }),
  setTeamCountries: (team0Country, team1Country) => set({ team0Country, team1Country }),
  setSides: (sides) => set((current) => {
    // Game rows also carry the per-tick clock. Preserve unchanged roster values
    // so array selectors do not invalidate Players/Arena on a clock-only update.
    const next = {
      ...sides,
      team0Animals: sameOrderedAnimals(current.team0Animals, sides.team0Animals) ? current.team0Animals : sides.team0Animals,
      team1Animals: sameOrderedAnimals(current.team1Animals, sides.team1Animals) ? current.team1Animals : sides.team1Animals,
    };
    if (Object.entries(next).every(([key, value]) => current[key as keyof GameState] === value)) return current;
    return next;
  }),

  addEvent: (e) =>
    set((s) => {
      if (s.events.some((x) => x.id === e.id)) return {};
      return { events: [...s.events, e].sort((a, b) => a.atMs - b.atMs).slice(-12) };
    }),
  removeEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),

  setLeaderboard: (profiles) => set({ profiles: profiles.slice(0, 5) }),
}));

/** The practice or scrimmage being played or watched, if this is one. */
export const useTraining = (): Training | null => useGameStore((s) => s.selectedMatchId == null ? null : s.trainings[s.selectedMatchId] ?? null);
