"use client";
import { useEffect, useMemo } from "react";
import { useGameStore } from "@/state/gameStore";
import { useTeams } from "./hud/teams";
import { country, homeTheme } from "@/state/countries";
import { stadiumSpec, DEFAULT_STADIUM } from "@/state/stadiums";
import { clubArena } from "@/state/stadiumDefaults";
import { LightRig } from "./match/LightRig";
import { GroundShade } from "./match/GroundShade";
import { CornerFlags, Goals } from "./match/Goals";
import { LedBoards, Turf } from "./match/Turf";
import { GrassTufts } from "./match/GrassTufts";
import { TurfSpray } from "./match/TurfSpray";
import { Pitchside } from "./match/Pitchside";
import { turfLook } from "./match/turfLook";
import { Stadium } from "./stadium/Stadium";
import { HolidaySky } from "./stadium/Fireworks";
import { RegionalStadium } from "./stadium/RegionalStadium";
import { useCommitProbe } from "@/state/useCommitProbe";

/** Preserve approved Brazil; all other national hosts share the authored regional renderer. */
export function Arena({ hideHud = false }: { hideHud?: boolean }) {
  useCommitProbe('Arena');
  useEffect(() => {
    if (!hideHud) return;
    const style = document.createElement("style");
    style.textContent = "#fluffa-game[data-fluffa-hide-hud] > :not([data-fluffa-scene]):not([data-fluffa-hud-essential]) { display: none !important; }";
    document.head.appendChild(style);
    return () => style.remove();
  }, [hideHud]);
  const host=useGameStore(s=>s.host),t0=useGameStore(s=>s.team0Country),t1=useGameStore(s=>s.team1Country);
  const c0=useGameStore(s=>s.team0Custom),c1=useGameStore(s=>s.team1Custom);
  const k0=useGameStore(s=>s.team0Kit),k1=useGameStore(s=>s.team1Kit);
  const a0=useGameStore(s=>s.team0Animals),a1=useGameStore(s=>s.team1Animals);
  const theme=useMemo(()=>homeTheme(host,t0,c0,k0,a0,t1,c1,k1,a1),[host,t0,c0,k0,a0,t1,c1,k1,a1]);
  const hostCountry=host===2?null:host===0?(c0?null:t0):(c1?null:t1);
  let selected=hostCountry;
  if(process.env.NODE_ENV!=="production"&&typeof window!=="undefined") {
    const override=new URLSearchParams(window.location.search).get("stadium");
    if(override!==null&&override!==""&&Number.isInteger(Number(override)))selected=Number(override);
  }
  const hosted=stadiumSpec(selected);
  // Custom and neutral hosts share one modern ground dressed in their own colours.
  const spec=useMemo(()=>hosted===DEFAULT_STADIUM?clubArena(theme.name,theme.kit):hosted,[hosted,theme]);
  const teams=useTeams(),away=teams[host===1?0:1].kit;
  const furs = (selected != null ? homeTheme(0,selected,false,0,[],t1,c1,k1,a1).furs : theme.furs).join("|");
  const colors={home:spec.crowd?.home ?? theme.kit.jersey,accent:spec.crowd?.accent ?? theme.kit.accent};
  return <>
    <LightRig spec={spec} />
    <HolidaySky />
    {selected === 0 ? <Stadium spec={spec} away={away.jersey} furs={furs} /> : <RegionalStadium spec={spec} away={away.jersey} furs={furs} />}
    <Turf look={turfLook(spec)} night={spec.light.night === true} />
    <GrassTufts look={turfLook(spec)} night={spec.light.night === true} />
    <TurfSpray color={turfLook(spec).light} />
    <LedBoards look={{ ...colors, name: selected != null ? country(selected).name : theme.name }} />
    <Pitchside spec={spec} home={host===1?teams[1].kit.jersey:teams[0].kit.jersey} away={away.jersey} furs={furs} />
    <Goals />
    <CornerFlags color={colors.accent} />
    <GroundShade night={spec.light.night === true} />
  </>;
}
