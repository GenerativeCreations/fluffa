"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { usePitchGeometry } from "../pitchGeometry";
import { createTurfMaterial, type TurfLook } from "./turfMaterial";
import { buildLedBoards, ledOffset, ledTexture, type LedLook } from "./ledBoards";

/** Pitch, runoff and concourse edge in one draw. */
export function Turf({ look, night }: { look: TurfLook; night: boolean }) {
  const pitch = usePitchGeometry();
  const { light, dark, surround, accent, mow } = look;
  const material = useMemo(() => createTurfMaterial(pitch, { light, dark, surround, accent, mow }, night), [pitch, light, dark, surround, accent, mow, night]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh name="match-turf" rotation={[-Math.PI / 2, 0, 0]} material={material} receiveShadow>
    <planeGeometry args={[pitch.halfX * 2 + 44, pitch.halfZ * 2 + 44]} />
  </mesh>;
}

/** Animated pitchside screens. Single-sided, so the near row never blocks the camera. */
export function LedBoards({ look }: { look: LedLook }) {
  const pitch = usePitchGeometry();
  const { home, accent, name } = look;
  const geometry = useMemo(() => buildLedBoards(pitch), [pitch]);
  const texture = useMemo(() => ledTexture({ home, accent, name }), [home, accent, name]);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useEffect(() => () => { geometry.face.dispose(); geometry.frame.dispose(); }, [geometry]);
  useEffect(() => () => texture?.dispose(), [texture]);
  useFrame(({ clock }) => {
    const map = material.current?.map;
    if (map) map.offset.y = ledOffset(clock.elapsedTime);
  });
  return <group name="led-boards">
    <mesh geometry={geometry.face}>
      <meshBasicMaterial ref={material} map={texture} color={[.98, .98, .98]} />
    </mesh>
    <mesh geometry={geometry.frame} castShadow receiveShadow><meshStandardMaterial color="#1b2230" roughness={.5} /></mesh>
  </group>;
}
