"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { useGameStore } from "@/state/gameStore";
import { QUALITY } from "@/state/quality";
import { renderTimeMs, sampleEntity } from "../interpolation";
import { strike } from "../match/strike";
import { useQuality } from "../match/useQuality";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { advanceGoalPulse, type GoalPulseRef } from "./regionalCrowdGeometry";
import { spectatorAtlas } from "./spectatorAtlas";
import { buildSpectators, type CrowdBanner } from "./spectatorGeometry";
import { buildCrowdFlags, buildCrowdFlashes } from "./crowdFlags";
import { crowdClock, fanMaterial, flagMaterial, flashMaterial, relight } from "./crowdMaterials";

const FALLBACK: NonNullable<StadiumSpec["crowd"]> = { home: "#d8c996", accent: "#426952", tifo: "", tifoPattern: "stripes", ultrasEnd: "far", flagRing: false };

/** The whole crowd in one draw, plus its flags and camera flashes; it bobs, runs a wave and erupts when a goal goes in. */
export function Spectators({ spec, path, layout, away, furs, goalPulse, banner }: {
  spec: StadiumSpec; path: BowlPath; layout: BowlLayout; away: string; furs: string; goalPulse: GoalPulseRef | RefObject<GoalPulseRef["current"]>; banner?: CrowdBanner;
}) {
  const crowd = spec.crowd ?? FALLBACK, density = QUALITY[useQuality()].crowd;
  const fans = useMemo(() => buildSpectators(crowd, path, layout, away, furs.split("|").filter(Boolean), density, banner), [crowd, path, layout, away, furs, density, banner]);
  const flags = useMemo(() => buildCrowdFlags(crowd, path, layout, away, banner), [crowd, path, layout, away, banner]);
  const flashes = useMemo(() => buildCrowdFlashes(path, layout), [path, layout]);
  const atlas = useMemo(() => spectatorAtlas(), []);
  const [clock] = useState(crowdClock);
  const materials = useMemo(() => ({ fans: fanMaterial(clock, atlas), flags: flagMaterial(clock), flashes: flashMaterial(clock) }), [clock, atlas]);
  useLayoutEffect(() => relight([materials.fans, materials.flags], spec), [materials, spec]);
  const shared = useRef(clock);
  useEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials]);
  useEffect(() => () => fans.geometry.dispose(), [fans]);
  useEffect(() => () => flags.dispose(), [flags]);
  useEffect(() => () => flashes.dispose(), [flashes]);
  useEffect(() => () => atlas?.dispose(), [atlas]);
  useFrame(({ clock: { elapsedTime: elapsed }, camera, size }, dt) => {
    const state = useGameStore.getState();
    advanceGoalPulse(goalPulse.current, `${state.identity ?? "anonymous"}:${state.selectedMatchId ?? "0"}`,
      state.status === "connected" && state.worldStatus === "ready", state.score0 + state.score1, elapsed);
    shared.current.time.value = elapsed;
    // Winners keep the party going for as long as the trophy is up.
    const won = state.phase === 5 && state.score0 !== state.score1;
    shared.current.goalAge.value = won ? 1.5 : elapsed - goalPulse.current.lastGoalAt;
    const ball = state.phase === 2 ? sampleEntity("ball") : null, danger = ball ? THREE.MathUtils.smoothstep(Math.abs(ball.x), 22, 46) * (1 - THREE.MathUtils.smoothstep(Math.abs(ball.z), 14, 30)) : 0;
    shared.current.heat.value = THREE.MathUtils.damp(shared.current.heat.value, danger, danger > shared.current.heat.value ? 2.2 : .9, dt);
    shared.current.saveAge.value = strike.gloves && state.phase === 2 ? Math.max(0, (renderTimeMs() - strike.atMs) / 1000) : 100;
    shared.current.saveEnd.value = strike.x;
    // Cards are already up when the kick-off shot opens and come down over the first seconds of play.
    const cards = shared.current.cards;
    cards.value = state.phase === 1 ? 1.5 : Math.max(0, cards.value - dt * .45);
    shared.current.cameraRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
    shared.current.scale.value = size.height;
  }, -10);
  return <>
    <mesh name={`spectators-${fans.count}`} geometry={fans.geometry} material={materials.fans} frustumCulled={false} />
    <mesh name="crowd-flags" geometry={flags} material={materials.flags} frustumCulled={false} />
    <points name="crowd-flashes" geometry={flashes} material={materials.flashes} frustumCulled={false} />
  </>;
}
