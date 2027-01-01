"use client";

import { enterCup, leaveCup, setLevel } from "@/net/spacetime";
import { country, kitFor } from "@/state/countries";
import { cupTies, LEVELS, ROUNDS, runInMatch, type CupRun } from "@/state/cup";
import { useGameStore } from "@/state/gameStore";
import { Crest } from "./hud/Crest";
import { Icon } from "./hud/icons";

function Road({ run }: { run: CupRun }) {
  return <ol className="fluffa-road" aria-label="Your World Cup run">
    {cupTies(run).map(tie => <li key={tie.round} data-status={tie.status} aria-current={tie.status === "next" ? "step" : undefined}>
      <small>{tie.round}</small>
      <Crest kit={kitFor(tie.opponent)} size={38} />
      <strong>{country(tie.opponent).name}</strong>
      <b>{tie.score ? `${tie.score[0]} – ${tie.score[1]}` : tie.status === "next" ? "Next" : "·"}</b>
    </li>)}
  </ol>;
}

/** Friendly or World Cup, and how good the computer is. */
export function CupPanel() {
  const identity = useGameStore(s => s.identity);
  const runs = useGameStore(s => s.cupRuns), matchId = useGameStore(s => s.selectedMatchId), cupSide = useGameStore(s => s.cupSide);
  const level = useGameStore(s => s.level), myTeam = useGameStore(s => s.myTeam), phase = useGameStore(s => s.phase);
  const rivals = useGameStore(s => s.roster.some(p => !p.isBot && s.myTeam != null && p.team !== s.myTeam));
  const live = runInMatch(runs, matchId, cupSide);
  const mine = identity ? runs[identity] : undefined;
  const joined = myTeam != null, open = joined && phase === 0;

  if (live) {
    const own = live.identity === identity;
    return <section className="fluffa-cup" data-live aria-label="World Cup">
      <header>
        <h2><Icon name="trophy" size={22} /> World Cup<small>{LEVELS[live.level]}{own ? "" : ", with a friend"}</small></h2>
        {own && <button type="button" className="fluffa-ghost" disabled={!open} onClick={leaveCup}>Back to friendlies</button>}
      </header>
      <Road run={live} />
      <p>Lose once and you are out. Level after two halves means next goal wins.</p>
    </section>;
  }

  const unfinished = mine && mine.state === 0;
  const done = mine && mine.state !== 0 ? mine : null;
  return <section className="fluffa-cup" aria-label="World Cup">
    <header>
      <h2><Icon name="trophy" size={22} /> World Cup{!!mine?.titles && <small>Won {mine.titles === 1 ? "once" : `${mine.titles} times`}</small>}</h2>
      <div>
        {unfinished && <button type="button" className="fluffa-ghost fluffa-cup-go" disabled={!open || rivals} onClick={() => enterCup(false)}>
          Carry on: {ROUNDS[mine.scores.length / 2]} v {country(mine.opponents[mine.scores.length / 2]).name}
        </button>}
        <button type="button" className={`fluffa-ghost ${unfinished ? "" : "fluffa-cup-go"}`} disabled={!open || rivals} onClick={() => enterCup(true)}>
          {unfinished ? "Start again" : done ? "Go again" : "Start a run"}
        </button>
      </div>
    </header>
    {done ? <Road run={done} /> : null}
    <p>{done?.state === 1 ? `${country(done.nation).name} are champions of the world.`
      : done ? `Out in the ${ROUNDS[done.scores.length / 2 - 1].toLowerCase()}. There is always next time.`
      : rivals ? "A run is you and friends against the computer, all on one side."
      : unfinished ? `Your ${country(mine.nation).name} run is waiting where you left it.`
      : joined ? "Four knockout matches with your nation. Every round is tougher." : "Join the match to start a knockout run."}</p>
    <div className="fluffa-level">
      <span>Computer: <b className="sr-only">{LEVELS[level]}</b></span>
      <div className="fluffa-segments" role="group" aria-label="Computer difficulty">
        {LEVELS.map((name, i) => <button key={name} type="button" disabled={!open} aria-pressed={level === i} onClick={() => setLevel(i)}>{name}</button>)}
      </div>
    </div>
  </section>;
}
