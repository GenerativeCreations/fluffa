"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { usePitchGeometry } from "../pitchGeometry";

const HALF_Z = 9;
const GOAL_HEIGHT = 4; // server CROSSBAR_HEIGHT
const DEPTH = 3.4;
const TOP_DEPTH = 1.5;
const POST = .17;

function netTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.strokeStyle = "#ffffff";
  g.lineWidth = 7;
  g.strokeRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Hanging net: roof, sagging back and two cheeks, in local space with the mouth at x=0. */
export function buildNet() {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  const sheet = (columns: number, rows: number, at: (u: number, v: number) => [number, number, number], width: number, height: number) => {
    const base = positions.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
      positions.push(...at(i / columns, j / rows));
      uvs.push(i / columns * width / .42, j / rows * height / .42);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
      const a = base + j * (columns + 1) + i, b = a + 1, c = a + columns + 1, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  };
  // Back edge depth at a height: a slack curve rather than a flat board.
  const back = (v: number) => TOP_DEPTH + (DEPTH - TOP_DEPTH) * (1 - v) ** .8;
  const sag = (u: number, v: number) => Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * .35;
  sheet(24, 10, (u, v) => [back(v) + sag(u, v), v * GOAL_HEIGHT, (u - .5) * HALF_Z * 2], HALF_Z * 2, GOAL_HEIGHT);
  sheet(24, 3, (u, v) => [v * TOP_DEPTH, GOAL_HEIGHT - Math.sin(v * Math.PI) * .12, (u - .5) * HALF_Z * 2], HALF_Z * 2, TOP_DEPTH);
  for (const side of [-1, 1]) sheet(6, 10, (u, v) => [u * back(v), v * GOAL_HEIGHT, side * HALF_Z], DEPTH, GOAL_HEIGHT);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function Goals() {
  const { halfX } = usePitchGeometry();
  const net = useMemo(() => buildNet(), []);
  const texture = useMemo(() => netTexture(), []);
  const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .25, envMapIntensity: 1.2 }), []);
  useEffect(() => () => { net.dispose(); texture?.dispose(); frame.dispose(); }, [net, texture, frame]);
  return <>{[1, -1].map(side => <group key={side} name="goal" position={[side * halfX, 0, 0]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
    {[-HALF_Z, HALF_Z].map(z => <group key={z}>
      <mesh position={[0, GOAL_HEIGHT / 2, z]} material={frame} castShadow><cylinderGeometry args={[POST, POST, GOAL_HEIGHT + POST, 14]} /></mesh>
      <mesh position={[TOP_DEPTH / 2, GOAL_HEIGHT, z]} rotation={[0, 0, Math.PI / 2]} material={frame}><cylinderGeometry args={[.07, .07, TOP_DEPTH, 8]} /></mesh>
      <mesh position={[(TOP_DEPTH + DEPTH) / 2, GOAL_HEIGHT / 2, z]} rotation={[0, 0, Math.atan2(DEPTH - TOP_DEPTH, GOAL_HEIGHT)]} material={frame}><cylinderGeometry args={[.07, .07, Math.hypot(GOAL_HEIGHT, DEPTH - TOP_DEPTH), 8]} /></mesh>
    </group>)}
    <mesh position={[0, GOAL_HEIGHT, 0]} rotation={[Math.PI / 2, 0, 0]} material={frame} castShadow><cylinderGeometry args={[POST, POST, HALF_Z * 2 + POST, 14]} /></mesh>
    <mesh position={[DEPTH, .07, 0]} rotation={[Math.PI / 2, 0, 0]} material={frame}><cylinderGeometry args={[.07, .07, HALF_Z * 2, 8]} /></mesh>
    <mesh geometry={net} renderOrder={2}>
      <meshStandardMaterial alphaMap={texture} color="#ffffff" transparent opacity={.8} depthWrite={false} side={THREE.DoubleSide} roughness={.8} />
    </mesh>
  </group>)}</>;
}

export function CornerFlags({ color }: { color: string }) {
  const { halfX, halfZ } = usePitchGeometry();
  return <>{[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => <group key={`${sx}${sz}`} position={[sx * halfX, 0, sz * halfZ]}>
    <mesh position={[0, 1.1, 0]} castShadow><cylinderGeometry args={[.055, .055, 2.2, 8]} /><meshStandardMaterial color="#ffffff" roughness={.4} /></mesh>
    <mesh position={[-sx * .42, 1.86, 0]} castShadow><boxGeometry args={[.8, .56, .04]} /><meshStandardMaterial color={color} roughness={.7} /></mesh>
  </group>)}</>;
}
