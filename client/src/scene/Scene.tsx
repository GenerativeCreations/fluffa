"use client";

import { boundTo, keyCode, useBindings } from "@/state/bindings";
import { Canvas, useThree } from "@react-three/fiber";
import { RenderMetrics } from "./stadium/RenderMetrics";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { configuredDeveloperView, configuredRendererInstrumentationEnabled } from "@/state/developerView";
import { subscribeBrowserLocation, browserHref, serverHref } from "@/state/browserLocation";
import * as THREE from "three";
import { Animal } from "./Animal";
import { Arena } from "./Arena";
import { BroadcastCamera } from "./match/BroadcastCamera";
import { Lineup } from "./showcase/Lineup";
import { showcaseMode } from "./showcase/poses";
import { MatchBall } from "./match/MatchBall";
import { champion } from "./match/champion";
import { MatchEffects } from "./match/MatchEffects";
import { MatchSound } from "./match/MatchSound";
import { CurlLine } from "./match/CurlLine";
import { PassMarker } from "./match/PassMarker";
import { HumanMarkers } from "./match/HumanMarkers";
import { PlayerMarker } from "./match/PlayerMarker";
import { PostFX } from "./match/PostFX";
import { Referee } from "./match/Referee";
import { useQuality } from "./match/useQuality";
import { useGameStore } from "@/state/gameStore";
import { useReplay } from "@/state/replay";
import { GoalReplay } from "./match/GoalReplay";
import { animalFor, animalByIndex } from "@/state/countries";
import { CAM_FOV, orbit, zoomBy, resetCam } from "@/state/cameraControls";
import { keeperKits } from "@/state/matchKits";
import { useTeams } from "./hud/teams";
import { QUALITY } from "@/state/quality";
import { useCommitProbe } from "@/state/useCommitProbe";

/** Wheel to zoom, drag to orbit (yaw + pitch), R to reset the view. */
function CameraInput() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement;
    let pid: number | null = null;
    let lx = 0;
    let ly = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(-e.deltaY * 0.02);
    };
    const onDown = (e: PointerEvent) => {
      pid = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      orbit((e.clientX - lx) * 0.009, (e.clientY - ly) * 0.006);
      lx = e.clientX;
      ly = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = null;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {}
    };
    const onCtx = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      // C4: don't hijack "r" while the user is typing (chat / name field).
      const t = document.activeElement?.tagName;
      if (t === "INPUT" || t === "TEXTAREA" || (document.activeElement as HTMLElement | null)?.isContentEditable) return;
      if (!e.metaKey && !e.ctrlKey && boundTo(useBindings.getState().keys, keyCode(e))?.action === "camera") {
        resetCam();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    el.addEventListener("contextmenu", onCtx);
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      el.removeEventListener("contextmenu", onCtx);
      window.removeEventListener("keydown", onKey);
    };
  }, [gl]);
  return null;
}

function Players({ hideLabels }: { hideLabels: boolean }) {
  useCommitProbe('Players');
  const roster = useGameStore((s) => s.roster);
  const t0 = useGameStore((s) => s.team0Country);
  const t1 = useGameStore((s) => s.team1Country);
  const c0 = useGameStore((s) => s.team0Custom);
  const c1 = useGameStore((s) => s.team1Custom);
  const teams = useTeams();
  // Whose goal is being celebrated, or null outside the celebration.
  const replaying = useReplay(s => s.on);
  const scored = useGameStore((s) => s.phase === 3 ? s.events.findLast(event => event.kind === 0) ?? null : null);
  // Nobody celebrates a goal that has not gone in yet.
  const goal = replaying ? null : scored;
  const score0 = useGameStore(s => s.score0), score1 = useGameStore(s => s.score1), phase = useGameStore(s => s.phase);
  const winner = champion(phase, score0, score1, roster);
  const keepers = useMemo(() => keeperKits([teams[0].kit, teams[1].kit]), [teams]);
  const a0 = useGameStore((s) => s.team0Animals);
  const a1 = useGameStore((s) => s.team1Animals);
  return (
    <>
      {roster.map((p) => {
        const custom = p.team === 0 ? c0 : c1;
        const countryId = p.team === 0 ? t0 : t1;
        const animals = p.team === 0 ? a0 : a1;
        const def = custom ? animalByIndex(animals[p.slot] ?? 0) : animalFor(countryId, p.slot);
        const kit = (p.slot === 0 ? keepers : teams.map(team => team.kit))[p.team === 1 ? 1 : 0];
        return (
          <Animal
            key={p.id}
            id={p.id}
            hideLabels={hideLabels}
            def={def}
            kit={kit}
            isMe={p.isMe}
            name={p.isBot ? undefined : p.name}
            mood={winner ? (winner.team === p.team ? 1 : -1) : goal === null ? 0 : goal.team === p.team ? 1 : -1}
            isScorer={winner ? winner.id === p.id : goal !== null && goal.team === p.team && goal.who === p.name}
            hoist={winner?.id === p.id}
            chat={p.chat}
            emote={p.emote}
            downedUntilMs={p.downedUntilMs}
            slideUntilMs={p.slideUntilMs}
            yellow={p.yellow}
            red={p.red}
            num={p.slot + 1}
          />
        );
      })}
    </>
  );
}

export default function Scene() {
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const quality = useQuality();
  const showcase = useGameStore((s) => showcaseMode(s.selectedMatchId, s.worldStatus, s.phase));
  const diagnostics = configuredDeveloperView(href);
  useEffect(() => {
    const fire = () => window.dispatchEvent(new Event("resize"));
    const r = requestAnimationFrame(fire);
    const t = setTimeout(fire, 120);
    return () => {
      cancelAnimationFrame(r);
      clearTimeout(t);
    };
  }, []);

  return (
    <Canvas
      shadows="soft"
      camera={{ position: [0, 30, 60], fov: CAM_FOV, near: 1, far: 2400 }}
      dpr={[1, QUALITY[quality].maxDpr]}
      onCreated={({ gl }) => {
        // Reading back every compile result stalls the first frames; only developers need it.
        gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
      }}
      // Smoothing is fixed when the canvas is made. Anything short of the top tier may yet step down to
      // plain rendering, which has nothing else to smooth its edges.
      gl={{ antialias: quality !== "high", toneMapping: THREE.NeutralToneMapping, powerPreference: "high-performance" }}
    >
      {/* sky, haze, light rig, turf and stands all come from Arena, themed per host stadium */}
      {configuredRendererInstrumentationEnabled(href) && <RenderMetrics />}
      <BroadcastCamera />
      <CameraInput />
      <Arena hideHud={diagnostics.hideHud} />
      {showcase ? <Lineup mode={showcase} /> : <>
        <Players hideLabels={diagnostics.hideHud} />
        <Referee hideOverlay={diagnostics.hideHud} />
        <HumanMarkers />
        <PlayerMarker />
        <PassMarker />
        <CurlLine />
        <MatchEffects />
      </>}
      <MatchBall />
      <MatchSound />
      <GoalReplay />
      <PostFX />
    </Canvas>
  );
}
