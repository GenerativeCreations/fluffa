"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { runInMatch, trophyAtStake } from "@/state/cup";
import { useGameStore } from "@/state/gameStore";
import { goalStage } from "./cameraFollow";
import { PODIUM_HEIGHT } from "./champion";

/** A chewed bone standing upright, used for the stem and the two handles. */
function bone(length: number, thick: number) {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(thick, thick, length, 12)];
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    const knob = new THREE.SphereGeometry(thick * 1.42, 12, 8);
    knob.translate(0, end * length / 2, side * thick * 1.15);
    parts.push(knob);
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach(part => part.dispose());
  return merged;
}

let cup: THREE.BufferGeometry | null = null;
/** The Golden Bowl: a pet's dinner bowl on a bone, with bones for handles. Origin at the stem, where a paw holds it. */
export function trophyGeometry() {
  if (cup) return cup;
  const profile = ([[.001, .34], [.2, .36], [.34, .46], [.46, .64], [.52, .86], [.6, .88], [.6, .95], [.5, .96], [.44, .84], [.3, .7], [.001, .66]] as const).map(([x, y]) => new THREE.Vector2(x, y));
  const foot = ([[.001, -.42], [.42, -.42], [.42, -.32], [.3, -.26], [.12, -.2], [.001, -.2]] as const).map(([x, y]) => new THREE.Vector2(x, y));
  const stem = bone(.5, .1); stem.translate(0, .08, 0);
  const handles = [-1, 1].map(side => { const handle = bone(.42, .065); handle.rotateX(side * -.42); handle.translate(0, .68, side * .66); return handle; });
  const parts = [new THREE.LatheGeometry(profile, 32), new THREE.LatheGeometry(foot, 28), stem, ...handles];
  // One raised paw print on the front of the bowl.
  for (const [y, z, r] of [[.62, 0, .1], [.76, -.12, .05], [.8, -.042, .052], [.8, .042, .052], [.76, .12, .05]] as const) {
    const pad = new THREE.SphereGeometry(r, 12, 8);
    pad.scale(.5, 1, 1.05); pad.translate(.46 + (y - .62) * .3, y, z);
    parts.push(pad);
  }
  cup = mergeGeometries(parts, false)!;
  parts.forEach(part => part.dispose());
  return cup;
}

/** A jeweller's window for the gold alone. The stadium's own reflections are mostly grass, which turns a metal cup brown. */
function goldRoom() {
  const width = 64, height = 32, data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const up = y / (height - 1), glow = .05 + up * up * .85;
    // Tall lamps all the way round, so a bright streak slides over the bowl as it turns.
    const lamp = Math.max(0, Math.cos(x / width * Math.PI * 10)) ** 6 * Math.exp(-(((up - .66) / .17) ** 2)) * 6;
    data.set([glow + lamp, glow * .95 + lamp, glow * .86 + lamp * .94, 1], (y * width + x) * 4);
  }
  const room = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  room.mapping = THREE.EquirectangularReflectionMapping;
  room.magFilter = room.minFilter = THREE.LinearFilter;
  room.wrapS = THREE.RepeatWrapping;
  room.needsUpdate = true;
  return room;
}
const GOLD = new THREE.MeshStandardMaterial({ color: "#ffbf2e", emissive: "#5a2c00", emissiveIntensity: .12, metalness: 1, roughness: .2, envMap: goldRoom(), envMapIntensity: 1 });
const DINNER = new THREE.MeshStandardMaterial({ color: "#8a4f27", roughness: .9 });
let kibble: THREE.BufferGeometry | null = null;
function kibbleGeometry() {
  if (kibble) return kibble;
  const bits = Array.from({ length: 22 }, (_, i) => {
    const angle = i * 2.4, reach = .4 * Math.sqrt(i / 22), bit = new THREE.SphereGeometry(.1, 7, 5);
    bit.scale(1, .7, 1); bit.translate(Math.cos(angle) * reach, 1 - reach * .32, Math.sin(angle) * reach);
    return bit;
  });
  kibble = mergeGeometries(bits, false)!;
  bits.forEach(bit => bit.dispose());
  return kibble;
}

export function Prize() {
  const earned = useGameStore(s => trophyAtStake(runInMatch(s.cupRuns, s.selectedMatchId, s.cupSide)));
  return earned ? <Trophy /> : null;
}

function Trophy() {
  return <>
    <mesh geometry={trophyGeometry()} material={GOLD} dispose={null} castShadow />
    <mesh geometry={kibbleGeometry()} material={DINNER} dispose={null} />
  </>;
}

/** The winners' step, laid out only while the trophy is lifted. */
export function Podium({ color }: { color: string }) {
  const group = useRef<THREE.Group>(null);
  const side = useMemo(() => new THREE.Color(color), [color]);
  useFrame(() => {
    if (!group.current) return;
    group.current.visible = goalStage.on && goalStage.final;
    group.current.position.set(goalStage.x, 0, goalStage.z);
  });
  return <group ref={group} visible={false}>
    <mesh position={[0, PODIUM_HEIGHT * .25, 0]} receiveShadow castShadow><cylinderGeometry args={[2.5, 2.6, PODIUM_HEIGHT * .5, 48]} /><meshStandardMaterial color={side} roughness={.5} /></mesh>
    <mesh position={[0, PODIUM_HEIGHT * .5, 0]} receiveShadow castShadow><cylinderGeometry args={[2.05, 2.15, PODIUM_HEIGHT, 48]} /><meshStandardMaterial color="#f7f4ea" roughness={.45} /></mesh>
    <mesh position={[0, PODIUM_HEIGHT, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[2.05, .07, 8, 48]} /><primitive object={GOLD} attach="material" dispose={null} /></mesh>
  </group>;
}
