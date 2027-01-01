"use client";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { type StadiumSpec, type BannerMotif } from "@/state/stadiums";
import { buildBowl, GeometryBatch, hash } from "./geometry";
import { usePitchGeometry } from "../pitchGeometry";
import { buildEnvironment, buildGround, buildWater } from "./environment";
import { RegionalFlags } from "./RegionalFlags";
import { Sky } from "./Sky";
import { Spectators } from "./Spectators";
import { createStandMaterial } from "./standMaterial";
import { Floodlights } from "./Floodlights";
import { matchFog, stadiumFit } from "./stadiumFit";
import { createGoalPulseTracker } from "./regionalCrowdGeometry";
import { drawBannerMotif } from "./bannerMotif";
import { drawTifoPattern, type TifoPattern } from "./tifoPattern";
import { sampleBowlPath, layoutBowlTiers } from "./bowlGeometry";
import { buildNationalDetails } from "./nationalDetailGeometry";

/** Height of the strip along the top that carries the name. */
const HEADER = 92;
/** One drawing on a plain field: it keeps its proportions. Everything else is bands and stretches to fit. */
const EMBLEMS: ReadonlySet<BannerMotif["kind"]> = new Set(["sun", "maple", "crescent", "star", "dragon", "wheel", "wings", "pharaoh", "elephant", "clap", "swiss-cross"]);
export function tifoTexture(copy:string, home:string, accent:string, pattern?:TifoPattern, motif?:BannerMotif) {
  if(typeof document==="undefined") return null;
  const canvas=document.createElement("canvas");canvas.width=1024;canvas.height=256;
  const g=canvas.getContext("2d");if(!g)return null;
  if (pattern || motif) {
    if (motif) {
      // The picture hangs whole below its name: a flag needs all of its stripes and a sun its centre.
      g.fillStyle = motif.colors?.[0] ?? home; g.fillRect(0, 0, 1024, 256);
      // The players' tunnel stands in front of the middle, so an emblem hangs either side of it.
      for (const half of EMBLEMS.has(motif.kind) ? [0, 1] : [-1]) {
        g.save();
        if (half < 0) { g.translate(0, HEADER); g.scale(1, (256 - HEADER) / 256); }
        else { g.beginPath(); g.rect(half * 512, 0, 512, 256); g.clip(); g.translate(half ? 330 : -226, HEADER - 8); g.scale(.9, .9); }
        drawBannerMotif(g, motif, home, accent); g.restore();
      }
    }
    else drawTifoPattern(g, pattern!, home, accent);
    // Along the top edge, where the players' tunnel and the dugouts never cover it.
    const header = motif != null || pattern === "fern";
    // A dark strip keeps lettering legible across pale and dark home/away palettes.
    if (copy) {
      g.fillStyle=motif ? "#121b2e" : "rgba(16,30,24,0.82)"; g.fillRect(0,header ? 0 : 67,1024,header ? HEADER : 122);
      g.font=`900 ${header ? 72 : 92}px system-ui, sans-serif`; g.textAlign="center";g.textBaseline="middle";
      g.fillStyle="#fff4d9"; g.fillText(copy,512,header ? 49 : 130,990);
    }
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
  }
  g.fillStyle=home;g.fillRect(0,0,1024,256);
  g.fillStyle=accent;g.fillRect(0,0,1024,20);g.fillRect(0,236,1024,20);
  g.font="900 150px system-ui, sans-serif";g.textAlign="center";g.textBaseline="middle";g.fillText(copy,512,132);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

function buildGlint() {
  const batch=new GeometryBatch();
  for(let i=0;i<18;i++) batch.add(new THREE.PlaneGeometry(1,1),"#ffdd9a",[-265+hash(i+1)*95,-.1,-235+hash(i+62)*55],[3+hash(i+33)*9,.5+hash(i+44)*1.3,1],[-Math.PI/2,0,.4]);
  return batch.finish();
}

import { measureStadium } from "./metrics";
export { measureStadium } from "./metrics";
export type { StadiumMetrics } from "./metrics";

const TIFO = { position: [0,13.6,-94] as [number,number,number], rotationY: 0, width: 40, height: 8 };

export function Stadium({spec,away,furs}:{spec:StadiumSpec;away:string;furs:string}) {
  const group=useRef<THREE.Group>(null),glintMat=useRef<THREE.MeshBasicMaterial>(null);
  const scene=useThree(s=>s.scene);
  const pitch = usePitchGeometry();
  const fit = useMemo(()=>stadiumFit(pitch),[pitch]);
  const stands = useMemo(()=>createStandMaterial(),[]);
  const goalPulse = useRef(createGoalPulseTracker());
  const seating = useMemo(()=>({path:sampleBowlPath("oval"),layout:layoutBowlTiers(spec.bowl)}),[spec.bowl]);
  const ground=useMemo(()=>buildGround(),[]);
  const bowl=useMemo(()=>buildBowl(false),[]),land=useMemo(()=>buildEnvironment(),[]),water=useMemo(()=>buildWater(),[]),glint=useMemo(()=>buildGlint(),[]);
  const details=useMemo(()=>spec.details ? buildNationalDetails(spec.details,sampleBowlPath("oval"),layoutBowlTiers(spec.bowl)) : null,[spec.details,spec.bowl]);
  const banner=useMemo(()=>tifoTexture(spec.crowd!.tifo,spec.crowd!.home,spec.crowd!.accent),[spec.crowd]);
  // Before the first frame, or every material compiles once without fog and again with it.
  useLayoutEffect(()=>{
    // Scene-owned objects are intentionally set through the R3F imperative escape hatch.
    /* eslint-disable react-hooks/immutability */
    scene.background=new THREE.Color(spec.sky.bg);scene.fog=new THREE.Fog(spec.sky.fog,...matchFog(spec));
    /* eslint-enable react-hooks/immutability */
  },[scene,spec]);
  useEffect(()=>()=>{bowl.dispose();ground.dispose();land.dispose();water.dispose();glint.dispose();},[bowl,ground,land,water,glint]);
  useEffect(()=>()=>details?.dispose(),[details]);
  useEffect(()=>()=>stands.dispose(),[stands]);
  useEffect(()=>()=>banner?.dispose(),[banner]);
  const metricsAt=useRef(0);
  useFrame(({clock})=>{
    if(glintMat.current)glintMat.current.opacity=.32+Math.sin(clock.elapsedTime*.9)*.11;
    if(process.env.NODE_ENV!=="production"&&group.current&&clock.elapsedTime>metricsAt.current){
      metricsAt.current=clock.elapsedTime+1;
      window.__fluffaStadiumMetrics=measureStadium(group.current);
    }
  });
  return <>
    <Sky spec={spec} />
    <group ref={group} name="brazil-tier0-stadium" scale={fit}>
    <mesh name="land-ground" geometry={ground}>
      <meshStandardMaterial color={spec.terrain.ground} roughness={1} />
    </mesh>
    <mesh name="double-bowl-halo-plaza-piers-lamps" geometry={bowl}>
      <primitive object={stands} attach="material" />
    </mesh>
    {details && <mesh name="brazil-entrance-and-wave-forecourt" geometry={details}>
      <meshStandardMaterial vertexColors roughness={.9} side={THREE.DoubleSide} />
    </mesh>}
    <mesh name="hills-sugarloaf-settlement-palms" geometry={land}>
      <meshStandardMaterial vertexColors roughness={1} flatShading side={THREE.DoubleSide} />
    </mesh>
    <mesh name="guanabara-bay" geometry={water}>
      <meshBasicMaterial color="#468d9d" fog={false} side={THREE.DoubleSide} />
    </mesh>
    <mesh name="sun-glint-on-bay" geometry={glint}>
      <meshBasicMaterial ref={glintMat} vertexColors transparent opacity={.4} depthWrite={false} side={THREE.DoubleSide} forceSinglePass />
    </mesh>
    <Spectators spec={spec} path={seating.path} layout={seating.layout} away={away} furs={furs} goalPulse={goalPulse} banner={TIFO} />
    <RegionalFlags spec={spec} path={seating.path} layout={seating.layout} />
    <Floodlights path={seating.path} layout={seating.layout} night={spec.light.night} />
    <mesh name="brasil-tifo" position={TIFO.position}>
      <planeGeometry args={[TIFO.width,TIFO.height]} /><meshBasicMaterial map={banner} side={THREE.DoubleSide} />
    </mesh>
    </group>
  </>;
}
