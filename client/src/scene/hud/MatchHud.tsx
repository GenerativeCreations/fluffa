"use client";

import { useEffect, useState, type ReactNode } from "react";
import { getMyStamina } from "@/net/spacetime";
import { animalFor, animalByIndex, type AnimalDef } from "@/state/countries";
import { cupRoundName, cupVerdict, runInMatch, trophyAtStake } from "@/state/cup";
import { chargeFrac, heldShape } from "@/state/charge";
import { formationName } from "@/state/formations";
import { useGameStore, useTraining, type GameEventLite } from "@/state/gameStore";
import { SCRIMMAGE } from "@/state/lessons";
import { actionKey } from "@/state/bindings";
import { controlLabel, useControlLabel, type Control } from "@/state/controlLabels";
import { PAD, padLabel, usePad } from "@/state/gamepad";
import { getMatchClock } from "@/state/matchClock";
import { useReplay } from "@/state/replay";
import { useCommitProbe } from "@/state/useCommitProbe";
import { champion } from "../match/champion";
import { athleteAnimal, athleteName } from "./names";
import { Crest } from "./Crest";
import { Portrait } from "./Portrait";
import { momentQuip } from "./quips";
import { inkOn, useTeams } from "./teams";

// Phases: 0 lobby · 1 countdown · 2 playing · 3 celebration · 4 halftime · 5 fulltime

function Clock() {
  useCommitProbe("Clock");
  const [, tick] = useState(0);
  useEffect(() => {
    const h = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(h);
  }, []);
  const phase = useGameStore(s => s.phase);
  const training = useTraining();
  const { clockMs, half } = getMatchClock();
  const total = Math.floor(clockMs / 1000);
  if (phase === 4 || phase === 5) return <div className="fluffa-bug-clock"><span>{phase === 4 ? "HT" : "FT"}</span></div>;
  // Nobody is counting the minutes there.
  if (training) return <div className="fluffa-bug-clock fluffa-bug-mode"><span>{training.mode === SCRIMMAGE ? "Scrimmage" : "Practice"}</span></div>;
  return <div className="fluffa-bug-clock">
    <span>{Math.floor(total / 60)}:{String(total % 60).padStart(2, "0")}</span>
    <small>{half === 1 ? "1st" : "2nd"}</small>
  </div>;
}

export function ScoreBug() {
  const [home, away] = useTeams();
  const score0 = useGameStore(s => s.score0), score1 = useGameStore(s => s.score1);
  const overtime = useGameStore(s => s.overtime), phase = useGameStore(s => s.phase);
  const teamSize = useGameStore(s => s.teamSize);
  const formation0 = useGameStore(s => s.team0Formation), formation1 = useGameStore(s => s.team1Formation);
  const golden = overtime && (phase === 2 || phase === 3);
  return <div className="fluffa-scoreboard pointer-events-none absolute z-20">
    <div className="fluffa-bug" role="group" aria-label={`${home.name} ${score0}, ${away.name} ${score1}`}>
      <div className="fluffa-bug-team" style={{ background: home.kit.jersey, color: inkOn(home.kit.jersey) }}><Crest kit={home.kit} size={46} /><b title={home.name}>{home.code}</b></div>
      <div className="fluffa-bug-score"><span key={`h${score0}`}>{score0}</span><i /><span key={`a${score1}`}>{score1}</span></div>
      <div className="fluffa-bug-team" style={{ background: away.kit.jersey, color: inkOn(away.kit.jersey) }}><b title={away.name}>{away.code}</b><Crest kit={away.kit} size={46} /></div>
      <Clock />
    </div>
    {golden
      ? <div className="fluffa-bug-note fluffa-bug-golden">Golden goal: next one wins</div>
      : phase === 1 && <div className="fluffa-bug-note" aria-label="Team formations">{formationName(teamSize, formation0)} v {formationName(teamSize, formation1)}</div>}
  </div>;
}

/** The World Cup run this match belongs to, if it is not a friendly. */
function useCupRun() {
  return useGameStore(s => runInMatch(s.cupRuns, s.selectedMatchId, s.cupSide));
}

function latestGoal(events: GameEventLite[]) {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].kind === 0) return events[i];
  return null;
}

/** Lower-third sweep in the scorers' colours, or the half-time card. */
function MomentBanner() {
  const replaying = useReplay(s => s.on);
  const phase = useGameStore(s => s.phase), events = useGameStore(s => s.events);
  const score0 = useGameStore(s => s.score0), score1 = useGameStore(s => s.score1);
  const teams = useTeams();
  if (phase !== 3 || replaying) return null;
  const goal = latestGoal(events);
  const team = goal ? teams[goal.team === 1 ? 1 : 0] : null;
  const scorer = goal ? athleteAnimal(useGameStore.getState(), goal.team, goal.who) : null;
  // A computer athlete already goes by its animal, so it gets its shirt number instead of the same word twice.
  const shirt = goal && /^CPU (\d+)$/.exec(goal.who)?.[1];
  const color = team?.kit.jersey ?? "#141b2b";
  return <div role="status" className="fluffa-moment pointer-events-none absolute" style={{ ["--team" as string]: color, ["--ink" as string]: inkOn(color), ["--trim" as string]: team?.kit.accent ?? "#ffd93b" }}>
    <div className="fluffa-moment-band">
      {team && <Crest kit={team.kit} size={84} />}
      <strong>GOAL!</strong>
    </div>
    <div className="fluffa-moment-line">
      <b>{goal ? athleteName(useGameStore.getState(), goal.team, goal.who) : "What a finish"}{scorer && <small>{shirt ? `No. ${shirt}` : scorer.name}</small>}</b>
      <span>{teams[0].code} {score0} – {score1} {teams[1].code}</span>
    </div>
    <div className="fluffa-moment-quip">{momentQuip("goal", score0 + score1)}</div>
  </div>;
}

type Side = 0 | 1;
/** The face of a side: you if you play for it, otherwise its first forward. */
function useCaptain(team: Side): AnimalDef {
  const mine = useGameStore(s => s.roster.find(p => p.id === s.myPlayerId && p.team === team)?.slot);
  const size = useGameStore(s => s.teamSize);
  const custom = useGameStore(s => team === 1 ? s.team1Custom : s.team0Custom), nation = useGameStore(s => team === 1 ? s.team1Country : s.team0Country);
  const squad = useGameStore(s => team === 1 ? s.team1Animals : s.team0Animals);
  const slot = mine ?? Math.min(3, size - 1);
  return custom ? animalByIndex(squad[slot] ?? 0) : animalFor(nation, slot);
}

/** One line per scorer, most goals first. */
function Scorers({ team, limit }: { team: Side; limit: number }) {
  const roster = useGameStore(s => s.roster), [home, away] = useTeams();
  const scored = roster.filter(p => p.team === team && p.goals > 0).sort((a, b) => b.goals - a.goals).slice(0, limit);
  if (!scored.length) return null;
  return <ul aria-label={`${(team ? away : home).name} scorers`}>{scored.map(p => <li key={p.id}>
    <Portrait animal={athleteAnimal(useGameStore.getState(), p.team, p.name) ?? animalFor(0, 0)} color={(team ? away : home).kit.jersey} size={34} />
    <span>{athleteName(useGameStore.getState(), p.team, p.name)}</span><b aria-label={`${p.goals} goals`}>{p.goals}</b>
  </li>)}</ul>;
}

/** Broadcast strip across the bottom of the picture: the two sides face each other over whatever sits in the middle. */
function Fixture({ label, middle, quip, scorers = false }: { label: string; middle: ReactNode; quip: string; scorers?: boolean }) {
  const teams = useTeams(), captains = [useCaptain(0), useCaptain(1)];
  return <div role="status" className="fluffa-fixture pointer-events-none absolute">
    <div className="fluffa-fixture-label">{label}</div>
    <div className="fluffa-fixture-band">
      {([0, 1] as const).map(team => <div key={team} className="fluffa-fixture-side" data-side={team} style={{ ["--team" as string]: teams[team].kit.jersey, ["--ink" as string]: inkOn(teams[team].kit.jersey), ["--trim" as string]: teams[team].kit.accent }}>
        <Portrait animal={captains[team]} color="transparent" size={220} />
        <div><Crest kit={teams[team].kit} size={58} /><b>{teams[team].name}</b></div>
        {scorers && <Scorers team={team} limit={2} />}
      </div>)}
      <div className="fluffa-fixture-middle">{middle}</div>
    </div>
    <div className="fluffa-fixture-quip">{quip}</div>
  </div>;
}

function Countdown() {
  const [n, setN] = useState(3);
  useEffect(() => {
    // The server's countdown window is exactly 3s and this mounts the instant phase flips
    // to it, so anchor the digits to LOCAL time: the server-clock offset is derived from
    // entity snapshots, which barely flow before kick-off and can be many seconds stale.
    const start = Date.now();
    const update = () => setN(Math.max(0, 3 - Math.floor((Date.now() - start) / 1000)));
    update();
    const h = setInterval(update, 100);
    return () => clearInterval(h);
  }, []);
  const run = useCupRun();
  return <Fixture label={run ? `World Cup · ${cupRoundName(run, false)}` : "Kick-off"} quip={momentQuip("kickoff", useGameStore(s => s.team0Country + s.team1Country))}
    middle={<span key={n} className="fluffa-fixture-count">{n > 0 ? n : "GO!"}</span>} />;
}

function HalfTime() {
  const score0 = useGameStore(s => s.score0), score1 = useGameStore(s => s.score1);
  return <Fixture label="HALF-TIME" scorers quip={momentQuip("half", score0 + score1)} middle={<><b>{score0}</b><i /><b>{score1}</b></>} />;
}

function FullTime() {
  const [home, away] = useTeams();
  const score0 = useGameStore(s => s.score0), score1 = useGameStore(s => s.score1), roster = useGameStore(s => s.roster);
  const run = useCupRun();
  const winner = score0 > score1 ? home : score1 > score0 ? away : null;
  if (!winner) return <Fixture label="FULL-TIME" scorers quip={`Honours even. ${momentQuip("full", score0 + score1)}`} middle={<><b>{score0}</b><i /><b>{score1}</b></>} />;
  const captain = champion(5, score0, score1, roster);
  return <div role="status" className="fluffa-result pointer-events-none absolute" style={{ ["--team" as string]: winner.kit.jersey, ["--ink" as string]: inkOn(winner.kit.jersey), ["--trim" as string]: winner.kit.accent }}>
    <div className="fluffa-result-tag">{run ? `World Cup · ${cupRoundName(run, true)}` : "FULL-TIME"}</div>
    <div className="fluffa-result-head"><strong>{winner.name}</strong><em>{run ? cupVerdict(run) : "win the Golden Bowl!"}</em></div>
    <div className="fluffa-result-score">
      <Crest kit={home.kit} size={64} /><span>{home.code}</span><b>{score0}</b><i /><b>{score1}</b><span>{away.code}</span><Crest kit={away.kit} size={64} />
    </div>
    <div className="fluffa-result-list"><Scorers team={0} limit={3} /><Scorers team={1} limit={3} /></div>
    <p>{captain && trophyAtStake(run) && `${athleteName(useGameStore.getState(), captain.team, captain.name)} has the bowl. `}{momentQuip("full", score0 + score1)}</p>
  </div>;
}

function useSampled(read: () => number, everyMs: number) {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const h = setInterval(() => setValue(read()), everyMs);
    return () => clearInterval(h);
  }, [read, everyMs]);
  return value;
}
const readStamina = () => Math.round(getMyStamina() * 50) / 50;

/** 1 for spin, 2 for lift, 3 for both. */
const readShape = () => { const held = heldShape(); return (held?.side ? 1 : 0) + (held?.lift ? 2 : 0); };
const SHAPES = ["Power", "Spin", "Lift", "Spin + lift"];

/** Who I am, what is left in the legs, and how hard the next kick will be. */
export function PlayerBar({ touch }: { touch: boolean }) {
  const [home, away] = useTeams();
  const me = useGameStore(s => s.roster.find(p => p.id === s.myPlayerId));
  const custom = useGameStore(s => me?.team === 1 ? s.team1Custom : s.team0Custom);
  const nation = useGameStore(s => me?.team === 1 ? s.team1Country : s.team0Country);
  const squad = useGameStore(s => me?.team === 1 ? s.team1Animals : s.team0Animals);
  const stamina = useSampled(readStamina, 150), charge = useSampled(chargeFrac, 40), shape = useSampled(readShape, 40);
  const slot = me?.slot ?? 0, kit = (me?.team === 1 ? away : home).kit;
  const animal = custom ? animalByIndex(squad[slot] ?? 0) : animalFor(nation, slot);
  const powered = charge >= .8, celebrating = useGameStore(s => s.phase !== 2);
  return <div className={`fluffa-stamina fluffa-player pointer-events-none absolute ${touch ? "fluffa-stamina-touch" : ""}`}>
    <div className={`fluffa-power ${powered ? "is-super" : ""}`} data-active={charge > 0 || undefined} aria-hidden={charge <= 0}>
      <span>{powered ? shape ? `Super! ${SHAPES[shape]}! Let go` : "Super! Let go" : SHAPES[shape]}</span>
      <div><i style={{ transform: `scaleX(${charge})` }} /></div>
    </div>
    <div className="fluffa-player-card" data-aside={celebrating || undefined} style={{ ["--team" as string]: kit.jersey, ["--ink" as string]: inkOn(kit.jersey), ["--trim" as string]: kit.accent }}>
      <div className="fluffa-player-face"><Portrait animal={animal} color="transparent" size={92} /></div>
      <div className="fluffa-player-plate">
        <strong>{animal.name}</strong><b aria-hidden="true">{slot + 1}</b>
        <div role="status" className="sr-only">Controlling {slot === 0 ? "keeper" : `player ${slot + 1}`}</div>
        <div className="fluffa-energy" data-low={stamina < .25 || undefined}><i style={{ transform: `scaleX(${stamina})` }} /></div>
      </div>
    </div>
  </div>;
}

const TAUGHT: readonly (readonly [Control, string])[] = [
  ["move", "Move"], ["sprint", "Sprint"], ["kick", "Kick (hold)"], ["spin", "Spin"], ["lift", "Lift"], ["pass", "Pass"], ["through", "Through ball"],
  ["lob", "Lob"], ["dash", "Dash"], ["slide", "Slide"], ["foul", "Foul (hold)"], ["switch", "Switch"],
];
function guide(pad: boolean, label: typeof controlLabel): (readonly [string, string])[] {
  // One button does both on a controller.
  if (pad) return [...TAUGHT.filter(([control]) => control !== "slide").map(([control, name]) => [label(control, "gamepad"), control === "lob" ? "Lob or slide" : name] as const), [padLabel(PAD.start, usePad.getState().make, usePad.getState().standard), "Controls"]];
  const emotes = ([1, 2, 3, 4, 5] as const).map(n => actionKey(`emote${n}`)).join(" ");
  return [...TAUGHT.map(([control, name]) => [label(control, "keyboard"), name] as const),
    [emotes === "1 2 3 4 5" ? "1-5" : emotes, "Emotes"], [actionKey("sound"), "Sound"], [actionKey("music"), "Music"], ["Esc", "Leave pitch"]];
}
/** Keyboard guide shown up to the opening seconds, then out of the way of the match. */
export function KeyGuide() {
  const phase = useGameStore(s => s.phase);
  const pad = usePad(s => s.on), label = useControlLabel();
  const [seen, setSeen] = useState(false);
  const training = useTraining();
  useEffect(() => {
    if (phase !== 2 || seen) return;
    const h = setTimeout(() => setSeen(true), 9000);
    return () => clearTimeout(h);
  }, [phase, seen]);
  if (seen || phase > 2 || training) return null;
  return <dl className="fluffa-keys pointer-events-none absolute" aria-label={pad ? "Controller buttons" : "Keyboard controls"}>
    {guide(pad, label).map(([key, action]) => <div key={action}><dt>{key}</dt><dd>{action}</dd></div>)}
  </dl>;
}

/** Marks the second look at a goal, with a sweep across the cut either way. */
function ReplayBug() {
  const on = useReplay(s => s.on), phase = useGameStore(s => s.phase);
  if (phase !== 3) return null;
  return <>
    <div key={String(on)} className="fluffa-wipe" data-on={on || undefined} aria-hidden="true" />
    {on && <div className="fluffa-replay absolute z-20"><strong>Replay</strong>
      <button type="button" className="fluffa-ghost" onClick={() => window.dispatchEvent(new Event("fluffa-skip-replay"))}>Skip<kbd>Enter</kbd></button></div>}
  </>;
}

export function MatchHud() {
  const phase = useGameStore(s => s.phase);
  if (phase === 0) return null;
  return <>
    <ScoreBug />
    <MomentBanner />
    <ReplayBug />
    {phase === 1 && <Countdown />}
    {phase === 4 && <HalfTime />}
    {phase === 5 && <FullTime />}
  </>;
}
