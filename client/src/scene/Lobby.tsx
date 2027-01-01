"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useGameStore } from "@/state/gameStore";
import { joinBlockReason } from "@/state/sessionPolicy";
import { calledName, companyIn, lobbyHeadline } from "@/state/lobbyCompany";
import { joinMatch, setReady, setTeam, setTeamCountry, setHost, setTeamSize, setTeamFormation, noteLobbyActivity, lastJoinedName } from "@/net/spacetime";
import { country as countryOf, animalFor, animalByIndex, COUNTRIES, NEUTRAL } from "@/state/countries";
import { keeperKits } from "@/state/matchKits";
import { canChooseFormation, formationName, formationsFor } from "@/state/formations";
import { Crest } from "./hud/Crest";
import { Logo } from "./hud/Logo";
import { Portrait } from "./hud/Portrait";
import { inkOn, useTeams } from "./hud/teams";
import { CupPanel } from "./CupPanel";
import { InvitePanel } from "./Invite";
import { Leaderboard } from "./Leaderboard";
import { RosterBuilder } from "./RosterBuilder";

const NATIONS = COUNTRIES.map(({ name }, id) => ({ name, id })).sort((a, b) => a.name.localeCompare(b.name));
const EMPTY_ANIMALS: number[] = [];

/** Someone who switched away to send the link sees in the tab that their friend has arrived. */
function useArrivalTitle(company: readonly { id: number; name: string }[]) {
  const known = useRef<ReadonlySet<number>>(new Set());
  const ids = company.map((p) => p.id).join();
  useEffect(() => {
    const arrival = company.find((p) => !known.current.has(p.id));
    known.current = new Set(company.map((p) => p.id));
    if (!arrival || !document.hidden) return;
    const arrived = calledName(arrival.name);
    const title = document.title;
    const restore = () => { if (!document.hidden) document.title = title; };
    document.title = `${arrived} joined! · ${title}`;
    document.addEventListener("visibilitychange", restore);
    return () => { document.removeEventListener("visibilitychange", restore); document.title = title; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only who is here matters, not every change to them
  }, [ids]);
}

function NationPanel({
  team,
  myTeam,
  onBuild,
}: {
  team: number;
  myTeam: number | null;
  onBuild: () => void;
}) {
  const roster = useGameStore((s) => s.roster);
  const teamSize = useGameStore((s) => s.teamSize);
  const custom = useGameStore((s) => (team === 0 ? s.team0Custom : s.team1Custom));
  const countryId = useGameStore((s) => (team === 0 ? s.team0Country : s.team1Country));
  const animals = useGameStore((s) => (team === 0 ? s.team0Animals : s.team1Animals));
  const formation = useGameStore((s) => team === 0 ? s.team0Formation : s.team1Formation);
  const status = useGameStore((s) => s.status);
  const worldStatus = useGameStore((s) => s.worldStatus);
  const phase = useGameStore((s) => s.phase);
  const [savingFormation, setSavingFormation] = useState(false);
  const isMyTeam = myTeam === team;
  const options = formationsFor(teamSize);
  const canChoose = canChooseFormation(status, worldStatus, phase, myTeam, team);
  const chooseFormation = async (id: number) => {
    if (!canChoose || savingFormation) return;
    setSavingFormation(true);
    try { await setTeamFormation(id); }
    finally { setSavingFormation(false); }
  };
  const teams = useTeams();
  const { name: headerName, code, kit } = teams[team === 1 ? 1 : 0];
  const athlete = (slot: number) => custom ? animalByIndex(animals[slot] ?? 0) : animalFor(countryId, slot);
  const keeperKit = keeperKits([teams[0].kit, teams[1].kit])[team === 1 ? 1 : 0];
  const inCup = useGameStore((s) => s.cupSide !== 0);
  const step = (by: number) => setTeamCountry((countryId + by + COUNTRIES.length) % COUNTRIES.length);

  return (
    <section className="fluffa-panel fluffa-team" data-mine={isMyTeam || undefined} aria-label={`${team === 0 ? "Home" : "Away"} team, ${headerName}`}>
      <header style={{ background: kit.jersey, color: inkOn(kit.jersey) }}>
        <Crest kit={kit} size={46} />
        <div className="min-w-0 flex-1">
          <small>{team === 0 ? "Home" : "Away"} · {code}</small>
          {isMyTeam && !inCup ? <label className="fluffa-team-name">
            <h2 aria-hidden="true">{headerName}<i>▾</i></h2>
            <select aria-label="Nation" value={custom ? "" : countryId} onChange={(event) => setTeamCountry(Number(event.target.value))}>
              {custom && <option value="" disabled>{headerName}</option>}
              {NATIONS.map(({ name, id }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label> : <h2>{headerName}</h2>}
        </div>
        {isMyTeam && !inCup && <div className="fluffa-team-steps">
          <button type="button" aria-label="Previous nation" onClick={() => step(-1)}>‹</button>
          <button type="button" aria-label="Next nation" onClick={() => step(1)}>›</button>
        </div>}
      </header>
      <div className="fluffa-team-shape" data-testid={`formation-team-${team}`}>
        <p>Formation: <strong>{formationName(teamSize, formation)}</strong> + goalkeeper</p>
        {isMyTeam && options.length > 1 ? (
          <fieldset disabled={!canChoose || savingFormation}>
            <legend className="sr-only">Choose your team formation</legend>
            {options.map((option) => (
              <button key={option.id} type="button" className="fluffa-ghost" aria-pressed={formation === option.id}
                title={option.lines} onClick={() => void chooseFormation(option.id)}>
                {option.name}
              </button>
            ))}
          </fieldset>
        ) : null}
        {savingFormation ? <small>Saving formation…</small> : isMyTeam && options.length > 1
          ? <small>{canChoose ? "Choose before readying up. Your shape stays through half-time." : "Formation changes are available in the lobby."}</small> : null}
      </div>
      <ul data-size={teamSize}>
        {Array.from({ length: teamSize }, (_, slot) => {
          const p = roster.find((q) => q.team === team && q.slot === slot);
          const human = !!p && !p.isBot;
          return (
            <li key={slot} data-me={p?.isMe || undefined}>
              <Portrait animal={athlete(slot)} color={(slot === 0 ? keeperKit : kit).jersey} size={80} />
              <i aria-hidden="true">{slot === 0 ? "GK" : slot + 1}</i>
              <span>
                <strong>{athlete(slot).name}</strong>
                <small>{human ? `${p!.name}${p!.isMe ? " (you)" : ""}` : p?.chat ? "Played by chat" : slot === 0 ? "Goalkeeper" : "Computer"}</small>
              </span>
              {human ? <b data-ready={p!.ready || undefined}>{p!.ready ? "Ready" : "Waiting"}</b> : null}
            </li>
          );
        })}
        <li data-tile>{isMyTeam
          ? <button type="button" onClick={onBuild}><b aria-hidden="true">+</b>Build squad</button>
          : <><Crest kit={kit} size={54} /><small>{code}</small></>}</li>
      </ul>
    </section>
  );
}

export function Lobby({ onWatch }: { onWatch: () => void }) {
  const connectionStatus = useGameStore((s) => s.status);
  const selectedMatchId = useGameStore((s) => s.selectedMatchId);
  const worldStatus = useGameStore((s) => s.worldStatus);
  const joinBlocked = joinBlockReason(connectionStatus, selectedMatchId, worldStatus);
  const actionError = useGameStore((s) => s.actionError);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const myTeam = useGameStore((s) => s.myTeam);
  const phase = useGameStore((s) => s.phase);
  const roster = useGameStore((s) => s.roster);
  const t0 = useGameStore((s) => s.team0Country);
  const t1 = useGameStore((s) => s.team1Country);
  const myCustom = useGameStore((s) => (myTeam === 0 ? s.team0Custom : myTeam === 1 ? s.team1Custom : false));
  const myKit = useGameStore((s) => (myTeam === 0 ? s.team0Kit : myTeam === 1 ? s.team1Kit : 0));
  const myAnimals = useGameStore((s) =>
    myTeam === 0 ? s.team0Animals : myTeam === 1 ? s.team1Animals : EMPTY_ANIMALS,
  );
  const myName = useGameStore((s) => (myTeam === 0 ? s.team0Name : myTeam === 1 ? s.team1Name : ""));
  const host = useGameStore((s) => s.host);
  const teamSize = useGameStore((s) => s.teamSize);
  const inCup = useGameStore((s) => s.cupSide !== 0);
  const c0sel = useGameStore((s) => s.team0Custom);
  const c1sel = useGameStore((s) => s.team1Custom);
  const hostCustom = host === 0 ? c0sel : c1sel;
  const hostId = host === 0 ? t0 : t1;
  const hostName = host === 2 ? NEUTRAL.name : hostCustom ? "Custom Arena" : countryOf(hostId).name;

  const [home, away] = useTeams();
  const [builderOpen, setBuilderOpen] = useState(false);
  const [name, setName] = useState(() => lastJoinedName() ?? "");
  const submitName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (joinBlocked == null) joinMatch(name.trim() || "Player");
  };

  const me = roster.find((p) => p.id === myPlayerId);
  const joined = myPlayerId != null;
  const isReady = me?.ready ?? false;
  const myCountry = myTeam === 0 ? t0 : t1;
  const company = companyIn(roster, myPlayerId), alone = joined && company.length === 0;
  useArrivalTitle(company);

  return (
    <div
      role="dialog"
      aria-labelledby="fluffa-lobby-title"
      onPointerDownCapture={noteLobbyActivity}
      onKeyDownCapture={noteLobbyActivity}
      onInputCapture={noteLobbyActivity}
      onClickCapture={noteLobbyActivity}
      className="fluffa-menu fluffa-lobby absolute inset-0 z-10 overflow-y-auto"
    >
      <header className="fluffa-lobby-title">
        <Logo id="fluffa-lobby-title" size={44} center />
        <div className="fluffa-versus" aria-hidden="true">
          <Crest kit={home.kit} size={58} /><b>{home.code}</b><i>VS</i><b>{away.code}</b><Crest kit={away.kit} size={58} />
        </div>
        <p role="status">{inCup && alone ? "Ready up when your team is set" : lobbyHeadline(company, joined, isReady, phase === 1)}</p>
      </header>

      <div className="fluffa-lobby-side" data-side="home">
        <NationPanel team={0} myTeam={myTeam} onBuild={() => setBuilderOpen(true)} />
        <Leaderboard />
      </div>

      <div className="fluffa-lobby-side" data-side="away">
        <NationPanel team={1} myTeam={myTeam} onBuild={() => setBuilderOpen(true)} />
        {joined && (!alone || inCup) && <InvitePanel />}
      </div>

      <div className="fluffa-panel fluffa-lobby-bar">
        {actionError && (
          <div className="fluffa-lobby-error">
            <p role="alert">{actionError}</p>
            <button type="button" onClick={() => useGameStore.getState().setActionError(null)} className="fluffa-ghost">Dismiss</button>
          </div>
        )}
        {alone && !inCup && <InvitePanel lead />}
        {!joined ? (
          <form onSubmit={submitName} className="fluffa-lobby-join">
            <label htmlFor="fluffa-player-name">Player name</label>
            <input
              id="fluffa-player-name"
              name="playerName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="nickname"
              enterKeyHint="go"
              maxLength={20}
              className="fluffa-field"
            />
            <button type="submit" disabled={joinBlocked !== null} title={joinBlocked ?? undefined} className="fluffa-cta">Join match</button>
            <button type="button" onClick={onWatch} className="fluffa-ghost">Just watch</button>
            {joinBlocked && <p>{joinBlocked}</p>}
          </form>
        ) : (
          <div className="fluffa-lobby-ready">
            <div>
              Playing for{" "}
              <strong>{myCustom ? myName || "Custom XI" : countryOf(myCountry).name}</strong>{" "}
              as <strong>{myCustom ? animalByIndex(myAnimals[me?.slot ?? 0] ?? 0).name : animalFor(myCountry, me?.slot ?? 0).name}</strong>
            </div>
            {!inCup && <button type="button" onClick={() => setTeam(myTeam === 0 ? 1 : 0)} className="fluffa-ghost">Switch side</button>}
            <button type="button" onClick={() => setReady(!isReady)} aria-pressed={isReady} className={alone && !inCup ? "fluffa-ghost fluffa-start" : "fluffa-cta"}>
              {isReady ? "Ready! Waiting for others" : alone && !inCup ? "Start without a friend" : "Ready up"}
            </button>
          </div>
        )}

        {joined && <CupPanel />}

        {joined && <div className="fluffa-lobby-rules">
          <div>
            <span>Format: <b className="sr-only">{teamSize}v{teamSize}</b></span>
            <div className="fluffa-segments" role="group" aria-label="Match format">
              {[5, 7, 11].map((sz) => (
                <button key={sz} type="button" disabled={!joined || phase !== 0} aria-pressed={teamSize === sz} onClick={() => setTeamSize(sz)}>{sz}v{sz}</button>
              ))}
            </div>
          </div>
          <div>
            <span>Home arena: <strong>{hostName}</strong></span>
            {joined && <button type="button" onClick={() => setHost((host + 1) % 3)} className="fluffa-ghost">Change host</button>}
          </div>
        </div>}
        <p className="fluffa-lobby-note">{alone ? "Once someone joins, you each have 30 seconds to ready up. The computer fills every empty place."
          : "Ready is automatic after 30 seconds. Stop moving for 15 and the computer plays for you."}</p>
      </div>
      {builderOpen && (
        <RosterBuilder
          initial={myCustom ? { animals: myAnimals, kit: myKit, name: myName } : undefined}
          onClose={() => setBuilderOpen(false)}
        />
      )}
    </div>
  );
}
