"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { useGameStore } from "@/state/gameStore";
import { showcaseMode } from "../showcase/poses";
import { usePitchGeometry } from "../pitchGeometry";
import { crowdClock, fanMaterial, relight } from "../stadium/crowdMaterials";
import { GeometryBatch } from "../stadium/geometry";
import { spectatorAtlas } from "../stadium/spectatorAtlas";
import { Tunnel } from "./Tunnel";
import { buildPitchside, DUGOUT } from "../stadium/spectatorGeometry";

const HEIGHT = 4.5, DEPTH = 3.4, STEPS = 6;

/** Two curved team shelters with a bench each, in one draw. */
export function buildDugouts(halfZ: number, colors: readonly [string, string], halfX = 0) {
  const batch = new GeometryBatch();
  colors.forEach((color, index) => {
    const x = (index ? 1 : -1) * DUGOUT.x, z = -(halfZ + DUGOUT.setback);
    batch.box([x, .3, z - .2], [DUGOUT.width, .6, DEPTH], "#9aa3ad");
    batch.box([x, .95, z - .3], [DUGOUT.width - 1.2, .3, 1.1], "#2a3442");
    // Quarter-round roof: back wall sweeping up and over the bench.
    for (let step = 0; step < STEPS; step++) {
      const a = step / STEPS * Math.PI / 2, b = (step + 1) / STEPS * Math.PI / 2;
      const from = [z - DEPTH / 2 + (1 - Math.cos(a)) * DEPTH * .8, Math.sin(a) * HEIGHT], to = [z - DEPTH / 2 + (1 - Math.cos(b)) * DEPTH * .8, Math.sin(b) * HEIGHT];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) + .06;
      batch.box([x, (from[1] + to[1]) / 2 + .3, (from[0] + to[0]) / 2], [DUGOUT.width, length, .16], step > 3 ? color : "#c9d3dc", [Math.atan2(to[0] - from[0], to[1] - from[1]), 0, 0]);
    }
    batch.box([x, HEIGHT + .34, z + DEPTH * .3], [DUGOUT.width + .3, .5, .3], color);
    for (const side of [-1, 1]) batch.box([x + side * DUGOUT.width / 2, HEIGHT / 2 + .2, z - DEPTH * .22], [.18, HEIGHT, DEPTH * .5], "#aeb9c4");
  });
  // Broadcast cameras, spare balls and drinks behind each goal, clear of the net and the run-off.
  if (halfX > 0) for (const end of [-1, 1]) for (const flank of [-1, 1]) {
    const x = end * (halfX + 10.4), z = flank * (halfZ - 4.5), color = colors[end < 0 ? 0 : 1];
    batch.box([x, 1.5, z], [.22, 3, .22], "#2b3340");
    for (const [dx, dz] of [[.5, 0], [-.35, .45], [-.35, -.45]]) batch.box([x + dx, .7, z + dz], [.14, 1.5, .14], "#2b3340", [dz * .7, 0, -dx * .7]);
    batch.box([x, 3.2, z], [1.9, 1, .95], "#1d2430", [0, -end * flank * .5, 0]);
    batch.box([x - end * 1.15, 3.2, z - flank * .55], [.8, .62, .62], "#0f141c", [0, -end * flank * .5, 0]);
    batch.box([x + end * .2, 3.85, z], [.9, .3, .5], color, [0, -end * flank * .5, 0]);
    batch.box([x, .45, z - flank * 4], [1.5, .9, 2.2], color);
    batch.box([x, .95, z - flank * 4], [1.6, .16, 2.3], "#f3efe2");
    for (let bottle = -1; bottle <= 1; bottle++) batch.box([x, 1.3, z - flank * 4 + bottle * .6], [.26, .6, .26], bottle ? "#58b7e8" : "#f3efe2");
  }
  return batch.finish();
}

/** Match-day life between the boards and the stands. */
export function Pitchside({ spec, home, away, furs }: { spec: StadiumSpec; home: string; away: string; furs: string }) {
  const { halfX, halfZ } = usePitchGeometry();
  // The title screen poses its cast right in front of the arch, so it stays packed away there.
  const title = useGameStore(state => showcaseMode(state.selectedMatchId, state.worldStatus, state.phase) === "front");
  const people = useMemo(() => buildPitchside(halfX, halfZ, home, away, furs.split("|").filter(Boolean)), [halfX, halfZ, home, away, furs]);
  const dugouts = useMemo(() => buildDugouts(halfZ, [home, away], halfX), [halfZ, halfX, home, away]);
  const atlas = useMemo(() => spectatorAtlas(), []);
  const [clock] = useState(crowdClock);
  const material = useMemo(() => fanMaterial(clock, atlas), [clock, atlas]);
  useLayoutEffect(() => relight([material], spec), [material, spec]);
  const shared = useRef(clock);
  useEffect(() => () => people.geometry.dispose(), [people]);
  useEffect(() => () => dugouts.dispose(), [dugouts]);
  useEffect(() => () => atlas?.dispose(), [atlas]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera, clock: { elapsedTime } }) => {
    shared.current.time.value = elapsedTime;
    shared.current.cameraRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
  }, -10);
  return <group name="pitchside">
    <mesh geometry={people.geometry} material={material} frustumCulled={false} />
    <mesh geometry={dugouts} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={.55} side={THREE.DoubleSide} /></mesh>
    {!title && <Tunnel home={home} away={away} />}
  </group>;
}
