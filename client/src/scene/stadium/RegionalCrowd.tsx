"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { useGameStore } from "@/state/gameStore";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { crowdFragmentShader, crowdVertexShader, flagVertexShader } from "./Crowd";
import {
  advanceGoalPulse,
  buildRegionalCrowd,
  buildRegionalFlags,
  createGoalPulseTracker,
  type GoalPulseRef,
  REGIONAL_FLAG_COUNT,
} from "./regionalCrowdGeometry";

const FALLBACK_CROWD: NonNullable<StadiumSpec["crowd"]> = {
  home: "#d8c996", accent: "#426952", tifo: "", tifoPattern: "stripes",
  ultrasEnd: "far", flagRing: false, bounce: 1,
};

export function RegionalCrowd({ spec, path, layout, away, furs, goalPulse }: {
  spec: StadiumSpec;
  path: BowlPath;
  layout: BowlLayout;
  away: string;
  furs: string;
  goalPulse?: GoalPulseRef;
}) {
  const crowdSpec = spec.crowd ?? FALLBACK_CROWD;
  const crowd = useMemo(
    () => buildRegionalCrowd(crowdSpec, path, layout, away, furs.split("|").filter(Boolean)),
    [away, crowdSpec, furs, layout, path],
  );
  const flags = useMemo(() => buildRegionalFlags(crowdSpec, path, layout), [crowdSpec, layout, path]);
  const crowdMaterial = useRef<THREE.ShaderMaterial>(null);
  const flagMaterial = useRef<THREE.ShaderMaterial>(null);
  const localTracker = useRef(createGoalPulseTracker());
  const tracker = goalPulse ?? localTracker;
  const uniforms = useMemo(() => THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { time: { value: 0 }, goalAge: { value: 100 }, cameraRight: { value: new THREE.Vector3(1, 0, 0) } },
  ]), []);
  const flagUniforms = useMemo(() => THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { time: { value: 0 }, cameraRight: { value: new THREE.Vector3(1, 0, 0) } },
  ]), []);
  useEffect(() => () => crowd.geometry.dispose(), [crowd]);
  useEffect(() => () => flags?.dispose(), [flags]);
  useFrame(({ clock, camera }) => {
    const elapsed = clock.elapsedTime;
    const state = useGameStore.getState();
    const sessionKey = `${state.identity ?? "anonymous"}:${state.selectedMatchId ?? "0"}`;
    const ready = state.status === "connected" && state.worldStatus === "ready";
    advanceGoalPulse(tracker.current, sessionKey, ready, state.score0 + state.score1, elapsed);
    if (crowdMaterial.current) {
      crowdMaterial.current.uniforms.time.value = elapsed;
      crowdMaterial.current.uniforms.goalAge.value = elapsed - tracker.current.lastGoalAt;
      crowdMaterial.current.uniforms.cameraRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
    }
    if (flagMaterial.current) {
      flagMaterial.current.uniforms.time.value = elapsed;
      flagMaterial.current.uniforms.cameraRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
    }
  }, -10);
  return <group name="regional-crowd-and-flags">
    <mesh name={`regional-crowd-${crowd.count}-animals`} geometry={crowd.geometry} frustumCulled={false}>
      <shaderMaterial ref={crowdMaterial} uniforms={uniforms} vertexShader={crowdVertexShader} fragmentShader={crowdFragmentShader} side={THREE.DoubleSide} fog />
    </mesh>
    {flags && <mesh name={`${REGIONAL_FLAG_COUNT}-regional-rim-flags`} geometry={flags} frustumCulled={false}>
      <shaderMaterial ref={flagMaterial} uniforms={flagUniforms} vertexShader={flagVertexShader} fragmentShader={crowdFragmentShader} side={THREE.DoubleSide} fog />
    </mesh>}
  </group>;
}
