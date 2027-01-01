"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "../../state/stadiums";
import { buildBowlKit } from "./bowlGeometry";
import { buildRegionalEnvironment, buildRegionalWater } from "./regionalEnvironment";
import { buildLandmark } from "./landmarks";
import { Sky } from "./Sky";
import { tifoTexture } from "./Stadium";
import { measureStadium } from "./metrics";
import { RegionalFlags } from "./RegionalFlags";
import { Spectators } from "./Spectators";
import { createStandMaterial } from "./standMaterial";
import { Floodlights } from "./Floodlights";
import { matchFog, stadiumFit } from "./stadiumFit";
import { createGoalPulseTracker } from "./regionalCrowdGeometry";
import { useSeason } from "@/state/season";
import { AmbientFX } from "./AmbientFX";
import { usePitchGeometry } from "../pitchGeometry";
import { buildApron, buildWaterGlints } from "./stadiumDecor";
import { buildNationalDetails } from "./nationalDetailGeometry";
import { layoutRegionalBanner } from "./regionalBannerLayout";

/** Shared architecture review renderer. Nation selection remains separate from this component. */
export function RegionalStadium({ spec, away, furs }: { spec: StadiumSpec; away: string; furs: string }) {
  const season = useSeason();
  const goalPulse = useRef(createGoalPulseTracker());
  const group = useRef<THREE.Group>(null);
  const lastMetric = useRef(0);
  const glintMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const bowl = useMemo(() => buildBowlKit(spec.bowl, spec.light.night), [spec.bowl, spec.light.night]);
  const environment = useMemo(() => buildRegionalEnvironment(spec), [spec]);
  const water = useMemo(() => buildRegionalWater(spec.terrain.water ?? "none"), [spec.terrain.water]);
  const landmark = useMemo(() => spec.landmark ? buildLandmark(spec.landmark, spec.light.night) : null, [spec.landmark, spec.light.night]);
  const apron = useMemo(() => buildApron(bowl.path, bowl.layout), [bowl]);
  const details = useMemo(() => spec.details ? buildNationalDetails(spec.details, bowl.path, bowl.layout) : null, [spec.details, bowl]);
  const stands = useMemo(() => createStandMaterial(), []);
  const pitch = usePitchGeometry();
  const fit = useMemo(() => stadiumFit(pitch), [pitch]);
  const glints = useMemo(() => water ? buildWaterGlints(water) : null, [water]);
  const banner = useMemo(() => spec.crowd?.tifo ? tifoTexture(spec.crowd.tifo, spec.crowd.home, spec.crowd.accent, spec.crowd.tifoPattern, spec.crowd.bannerMotif) : null, [spec.crowd]);
  const bannerLayout = useMemo(
    () => layoutRegionalBanner(bowl.path, bowl.layout, spec.crowd?.ultrasEnd ?? "far"),
    [bowl, spec.crowd?.ultrasEnd],
  );
  useEffect(() => () => { bowl.opaque.dispose(); bowl.nightEmissive?.dispose(); }, [bowl]);
  useEffect(() => () => { environment.land.dispose(); environment.windows?.dispose(); }, [environment]);
  useEffect(() => () => water?.dispose(), [water]);
  useEffect(() => () => landmark?.dispose(), [landmark]);
  useEffect(() => () => stands.dispose(), [stands]);
  useEffect(() => () => apron.dispose(), [apron]);
  useEffect(() => () => details?.dispose(), [details]);
  useEffect(() => () => glints?.dispose(), [glints]);
  useEffect(() => () => banner?.dispose(), [banner]);
  useFrame(({ clock }) => {
    if (glintMaterial.current) glintMaterial.current.opacity = .3 + Math.sin(clock.elapsedTime * .8) * .1;
    if (process.env.NODE_ENV !== "production" && group.current && clock.elapsedTime >= lastMetric.current) {
      lastMetric.current = clock.elapsedTime + 1;
      const metrics = measureStadium(group.current);
      metrics.scope = "regional stadium review scene; excludes preview pitch and players";
      window.__fluffaStadiumMetrics = metrics;
    }
  });
  return <>
    <color attach="background" args={[spec.sky.bg]} />
    <fog attach="fog" args={[spec.sky.fog, ...matchFog(spec)]} />
    <Sky spec={spec} />
    <group ref={group} name="regional-stadium" scale={fit}>
    <mesh name="regional-ground" rotation={[-Math.PI / 2, 0, 0]} position={[0, -.3, 0]}>
      <planeGeometry args={[2400, 2400]} /><meshStandardMaterial color={spec.terrain.ground} roughness={1} />
    </mesh>
    {/* Open-ended grounds turn their gap toward the gantry, so play always has a full stand behind it. */}
    <group rotation={[0, bowl.path.isOpening ? Math.PI : 0, 0]}>
    <mesh name="regional-bowl-roof-facade" geometry={bowl.opaque}>
      <primitive object={stands} attach="material" />
    </mesh>
    <mesh name="regional-plaza-apron" geometry={apron}><meshStandardMaterial color={spec.terrain.apron ?? "#939584"} roughness={1} side={THREE.DoubleSide} /></mesh>
    {details && <mesh name="national-entrances-and-forecourts" geometry={details}>
      <meshStandardMaterial vertexColors roughness={.9} side={THREE.DoubleSide} />
    </mesh>}
    {bowl.nightEmissive && <mesh name="regional-night-glass-and-rim" geometry={bowl.nightEmissive}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
    </mesh>}
    {banner && <mesh name="regional-tifo-banner" position={bannerLayout.position} rotation={[0, bannerLayout.rotationY, 0]}>
      <planeGeometry args={[bannerLayout.width, bannerLayout.height]} /><meshBasicMaterial map={banner} side={THREE.DoubleSide} />
    </mesh>}
    <Spectators spec={spec} path={bowl.path} layout={bowl.layout} away={away} furs={furs} goalPulse={goalPulse} banner={banner ? bannerLayout : undefined} />
    <RegionalFlags spec={spec} path={bowl.path} layout={bowl.layout} />
    <Floodlights path={bowl.path} layout={bowl.layout} night={spec.light.night} />
    </group>
    <mesh name="regional-terrain-settlement-props" geometry={environment.land}>
      <meshStandardMaterial vertexColors roughness={1} flatShading side={THREE.DoubleSide} />
    </mesh>
    {environment.windows && <mesh name="regional-settlement-windows" geometry={environment.windows}>
      <meshStandardMaterial vertexColors emissive={spec.light.night ? "#e7d9b1" : "#000000"} emissiveIntensity={.7} />
    </mesh>}
    {water && <mesh name="regional-water" geometry={water}>
      <meshBasicMaterial color={spec.light.night ? "#365b6d" : "#4a9daf"} fog={false} side={THREE.DoubleSide} />
    </mesh>}
    {glints && <mesh name="regional-water-glints" geometry={glints}>
      <meshBasicMaterial ref={glintMaterial} vertexColors transparent opacity={.3} depthWrite={false} side={THREE.DoubleSide} forceSinglePass />
    </mesh>}
    {landmark && <mesh name={`landmark-${spec.landmark}`} geometry={landmark} position={spec.landmarkPosition ?? (spec.landmark === "sugarloaf" && spec.terrain.water === "bay" ? [-220, 0, -230] : [0, 0, -320])}>
      <meshStandardMaterial vertexColors roughness={1} flatShading side={THREE.DoubleSide} />
    </mesh>}
    <AmbientFX goalPulse={goalPulse} weather={season?.falling ? undefined : spec.weather} mist={spec.mist} night={spec.light.night} />
    </group>
  </>;
}
