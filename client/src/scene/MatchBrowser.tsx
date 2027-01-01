"use client";

import { createMatch, selectMatch, retryConnection } from "@/net/spacetime";
import { compareMatchIds, matchUrl, parseMatchId } from "@/state/matchSelection";
import { canReopen } from "@/state/lobbyCompany";
import { pushBrowserUrl } from "@/state/browserLocation";
import { useGameStore } from "@/state/gameStore";
import { ConnectionNotice } from "./ConnectionNotice";
import { Logo } from "./hud/Logo";
import { useMemo } from "react";

const PHASE = ["Lobby", "Starting", "Playing", "Goal", "Half-time", "Full-time"];

async function openMatch(matchId: string): Promise<boolean> {
  const id = parseMatchId(matchId);
  if (id == null || !(await selectMatch(id))) return false;
  pushBrowserUrl(matchUrl(window.location.href, id));
  return true;
}

const OWN_MATCH_KEY = "fluffa.match";
function ownMatch(): string | null { try { return window.localStorage.getItem(OWN_MATCH_KEY); } catch { return null; } }
function rememberOwnMatch(id: string) { try { window.localStorage.setItem(OWN_MATCH_KEY, id); } catch {} }

/** Go into a match of one's own: the one already open, or the newest listing that was not there before creating it. */
export async function createAndOpen(): Promise<boolean> {
  const listings = useGameStore.getState().matchListings, own = ownMatch();
  if (own != null && canReopen(listings.find((row) => row.matchId === own))) return openMatch(own);
  const before = new Set(listings.map((row) => row.matchId));
  if (!(await createMatch())) return false;
  const mine = useGameStore.getState().matchListings
    .map((row) => row.matchId)
    .filter((id) => !before.has(id))
    .sort(compareMatchIds)
    .at(-1);
  if (mine == null) return false;
  rememberOwnMatch(mine);
  return openMatch(mine);
}

export function MatchBrowser({ onHome }: { onHome?: () => void }) {
  const status = useGameStore((s) => s.status);
  const notice = useGameStore((s) => s.matchNotice);
  const matchListings = useGameStore((s) => s.matchListings);
  const listings = useMemo(
    () => [...matchListings].sort((a, b) => compareMatchIds(a.matchId, b.matchId)),
    [matchListings],
  );

  return (
    <div className="fluffa-menu fluffa-front absolute inset-0 z-10 overflow-y-auto">
      <div className="fluffa-front-column">
        {onHome && <button type="button" data-fluffa-ui-entry data-fluffa-back onClick={onHome} className="fluffa-ghost self-start">← Home</button>}
        <header>
          <Logo size={56} />
          <p className="fluffa-front-pitch">Open matches: step in, or just watch</p>
        </header>

        <ConnectionNotice status={status} onRetry={retryConnection} />
        {notice && <p role="status" className="fluffa-panel p-3 text-center text-sm">{notice}</p>}
        <div className="space-y-2.5">
          {listings.map((match) => (
            <button
              key={match.matchId}
              type="button"
              disabled={status !== "connected"}
              onClick={() => void openMatch(match.matchId)}
              className="fluffa-panel fluffa-listing"
            >
              <span className="min-w-0 flex-1">
                <strong>Match {match.matchId}</strong>
                <small data-live={match.phase >= 1 && match.phase <= 4 ? "" : undefined}>{PHASE[match.phase] ?? "Active"}</small>
              </span>
              <span className="fluffa-listing-size">{match.teamSize}v{match.teamSize}</span>
              <span className="fluffa-listing-count">
                <b>{match.connectedHumans} playing</b>
                <small>{match.availableSlots} slots open</small>
              </span>
            </button>
          ))}
          {status === "connected" && listings.length === 0 && (
            <p className="fluffa-panel px-4 py-6 text-center text-sm">No matches are open yet.</p>
          )}
        </div>

        <button type="button" disabled={status !== "connected"} onClick={() => void createAndOpen()} className="fluffa-cta">Create match</button>
        <p className="text-center text-sm text-white/75">Create a match, then invite players from the lobby.</p>
      </div>
    </div>
  );
}
