"use client";

import { usePitchGeometry } from "../pitchGeometry";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { homeTheme, type HomeTheme } from "@/state/countries";
import { stadiumSpec, type StadiumSpec } from "@/state/stadiums";

// Must match the pitch constants in Scene.tsx / server.
const HALF_X = 80;
const HALF_Z = 50;

// Stand rake geometry (shared by the shell + the crowd seats).
const TIERS = 4;
const RISE = 1.2;
const DEPTH = 2.4;
const GAP = 3.2; // wider seat spacing so the (2x) bowl keeps a sane crowd count
const BASE_Y = 1.6;
const FRONT_LONG = HALF_Z + 4; // first row distance from center on the long sides
const FRONT_SHORT = HALF_X + 4;

const TOP_Y = BASE_Y + (TIERS - 1) * RISE; // crowd height at the back row
const BACK_LONG = FRONT_LONG + (TIERS - 1) * DEPTH;
const BACK_SHORT = FRONT_SHORT + (TIERS - 1) * DEPTH;

const dummy = new THREE.Object3D();
const hash = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

interface Seat {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  phase: number;
  scale: number;
}

function buildSeats(palette: string[]): Seat[] {
  const seats: Seat[] = [];
  let i = 0;
  const add = (x: number, z: number, y: number) => {
    const h1 = hash(i * 1.7 + 1);
    const h2 = hash(i * 3.3 + 2);
    const h3 = hash(i * 5.1 + 3);
    seats.push({
      x: x + (h1 - 0.5) * 0.8,
      z: z + (h2 - 0.5) * 0.8,
      y: y + (h3 - 0.5) * 0.18,
      color: new THREE.Color(palette[Math.floor(h1 * palette.length) % palette.length]),
      phase: h2 * Math.PI * 2,
      scale: 0.8 + h3 * 0.4,
    });
    i++;
  };
  for (const sgn of [1, -1]) {
    for (let t = 0; t < TIERS; t++) {
      const z = sgn * (FRONT_LONG + t * DEPTH);
      const y = BASE_Y + t * RISE;
      for (let x = -(HALF_X + 3); x <= HALF_X + 3; x += GAP) add(x, z, y);
    }
  }
  for (const sgn of [1, -1]) {
    for (let t = 0; t < TIERS; t++) {
      const x = sgn * (FRONT_SHORT + t * DEPTH);
      const y = BASE_Y + t * RISE;
      for (let z = -(HALF_Z + 1); z <= HALF_Z + 1; z += GAP) add(x, z, y);
    }
  }
  return seats;
}

/** Instanced crowd: each spectator is a little body + head + two ears in a home-palette color. */
function Crowd({ seats }: { seats: Seat[] }) {
  const body = useRef<THREE.InstancedMesh>(null);
  const head = useRef<THREE.InstancedMesh>(null);
  const ears = useRef<THREE.InstancedMesh>(null);
  const n = seats.length;

  useEffect(() => {
    if (!body.current || !head.current || !ears.current) return;
    seats.forEach((s, i) => {
      body.current!.setColorAt(i, s.color);
      head.current!.setColorAt(i, s.color);
      ears.current!.setColorAt(i * 2, s.color);
      ears.current!.setColorAt(i * 2 + 1, s.color);
    });
    for (const m of [body.current, head.current, ears.current]) {
      m.frustumCulled = false;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [seats]);

  useFrame((state) => {
    if (!body.current || !head.current || !ears.current) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < n; i++) {
      const s = seats[i];
      const bob = Math.sin(t * 2.2 + s.phase) * 0.16;
      const sc = s.scale;

      dummy.position.set(s.x, s.y + bob, s.z);
      dummy.scale.setScalar(sc);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      body.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, s.y + 0.55 * sc + bob, s.z);
      dummy.scale.setScalar(sc * 0.72);
      dummy.updateMatrix();
      head.current.setMatrixAt(i, dummy.matrix);

      for (let e = 0; e < 2; e++) {
        dummy.position.set(s.x + (e === 0 ? -1 : 1) * 0.2 * sc, s.y + 0.82 * sc + bob, s.z);
        dummy.scale.setScalar(sc * 0.5);
        dummy.updateMatrix();
        ears.current.setMatrixAt(i * 2 + e, dummy.matrix);
      }
    }
    body.current.instanceMatrix.needsUpdate = true;
    head.current.instanceMatrix.needsUpdate = true;
    ears.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh
        ref={body}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, n]}
      >
        <capsuleGeometry args={[0.26, 0.34, 3, 6]} />
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
      <instancedMesh
        ref={head}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, n]}
      >
        <sphereGeometry args={[0.3, 8, 8]} />
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
      <instancedMesh
        ref={ears}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, n * 2]}
      >
        <coneGeometry args={[0.11, 0.26, 5]} />
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
    </group>
  );
}

/** Stepped stand structure under the crowd (the concrete bowl), tinted in home colors. */
function StandShell({ accent }: { accent: string }) {
  const dark = useMemo(() => new THREE.Color(accent).multiplyScalar(0.55).getStyle(), [accent]);
  const slabs: React.ReactElement[] = [];
  for (const sgn of [1, -1]) {
    for (let t = 0; t < TIERS; t++) {
      const z = sgn * (FRONT_LONG + t * DEPTH);
      const y = BASE_Y + t * RISE - 0.75;
      slabs.push(
        <mesh key={`l${sgn}${t}`} position={[0, y, z]} receiveShadow>
          <boxGeometry args={[2 * (HALF_X + 6), RISE + 0.6, DEPTH + 0.4]} />
          <meshStandardMaterial color={t % 2 ? accent : dark} roughness={0.97} />
        </mesh>,
      );
    }
  }
  for (const sgn of [1, -1]) {
    for (let t = 0; t < TIERS; t++) {
      const x = sgn * (FRONT_SHORT + t * DEPTH);
      const y = BASE_Y + t * RISE - 0.75;
      slabs.push(
        <mesh key={`s${sgn}${t}`} position={[x, y, 0]} receiveShadow>
          <boxGeometry args={[DEPTH + 0.4, RISE + 0.6, 2 * (HALF_Z + 6)]} />
          <meshStandardMaterial color={t % 2 ? accent : dark} roughness={0.97} />
        </mesh>,
      );
    }
  }
  return <group>{slabs}</group>;
}

/** Pitch-side advertising hoardings in the home jersey color. */
function AdBoards({ color }: { color: string }) {
  const {halfX: HALF_X,halfZ: HALF_Z} = usePitchGeometry();
  return (
    <group>
      {[1, -1].map((s) => (
        <mesh key={`l${s}`} position={[0, 0.6, s * (HALF_Z + 1.6)]}>
          <boxGeometry args={[2 * HALF_X, 1.2, 0.3]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <mesh key={`s${s}`} position={[s * (HALF_X + 1.6), 0.6, 0]}>
          <boxGeometry args={[0.3, 1.2, 2 * HALF_Z]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** Four corner floodlight pylons with emissive lamp banks. */
function Floodlights() {
  const corners: [number, number][] = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  return (
    <group>
      {corners.map(([sx, sz], i) => {
        const x = sx * (BACK_SHORT + 4);
        const z = sz * (BACK_LONG + 4);
        return (
          <group key={i} position={[x, 0, z]}>
            <mesh position={[0, 9, 0]}>
              <cylinderGeometry args={[0.4, 0.6, 18, 8]} />
              <meshStandardMaterial color="#cfd6da" roughness={0.7} />
            </mesh>
            <mesh position={[-sx * 1.6, 18, -sz * 1.6]} rotation={[sz * 0.4, 0, -sx * 0.4]}>
              <boxGeometry args={[4, 2.2, 0.5]} />
              <meshStandardMaterial color="#fff8e0" emissive="#fff3c4" emissiveIntensity={1.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Scene mood from the stadium spec: background, distance haze, and the full light rig.
 *  background/fog are set imperatively — `attach` from inside a <group> would target the
 *  group, not the scene, and silently do nothing. */
function SkyMood({ spec }: { spec: StadiumSpec }) {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    // Imperatively set scene-level props (the intended R3F escape hatch; the immutability lint
    // rule doesn't know these are the live three.js scene, not React state).
    /* eslint-disable react-hooks/immutability */
    scene.background = new THREE.Color(spec.sky.bg);
    scene.fog = new THREE.Fog(spec.sky.fog, spec.sky.fogNear + Math.hypot(34, 40, 34) * 5, spec.sky.fogFar + Math.hypot(34, 40, 34) * 5);
    /* eslint-enable react-hooks/immutability */
  }, [scene, spec]);
  return (
    <>
      <hemisphereLight args={[spec.light.hemiSky, spec.light.hemiGround, spec.light.hemi]} />
      <ambientLight intensity={spec.light.ambient} />
      <directionalLight position={[30, 55, 18]} intensity={spec.light.sunIntensity} color={spec.light.sun} />
      <directionalLight position={[-40, 18, -30]} intensity={spec.light.fillIntensity} color={spec.light.fill} />
    </>
  );
}

/** Instanced tree ring on the land beyond the bowl (palms for the jungle archetype). */
function TerrainRing({ spec }: { spec: StadiumSpec }) {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const canopies = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => {
    const pts: { x: number; z: number; s: number; rot: number }[] = [];
    let i = 0;
    let guard = 0;
    while (pts.length < spec.terrain.density && guard < spec.terrain.density * 20) {
      guard++;
      const x = (hash(guard * 2.1 + 5) - 0.5) * 2 * (BACK_SHORT + 95);
      const z = (hash(guard * 4.7 + 9) - 0.5) * 2 * (BACK_LONG + 75);
      // keep clear of the bowl + a small apron
      if (Math.abs(x) < BACK_SHORT + 10 && Math.abs(z) < BACK_LONG + 10) continue;
      pts.push({ x, z, s: 0.8 + hash(i * 7.3 + 2) * 0.7, rot: hash(i * 3.9 + 4) * Math.PI * 2 });
      i++;
    }
    return pts;
  }, [spec.terrain.density]);

  useEffect(() => {
    if (!trunks.current || !canopies.current) return;
    spots.forEach((p, i) => {
      dummy.position.set(p.x, 2.6 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0.06);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trunks.current!.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 5.4 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.s, p.s * 0.55, p.s);
      dummy.updateMatrix();
      canopies.current!.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [trunks.current, canopies.current]) {
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
    }
  }, [spots]);

  if (spec.terrain.props === "none" || spots.length === 0) return null;
  return (
    <group>
      <instancedMesh
        ref={trunks}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, spots.length]}
      >
        <cylinderGeometry args={[0.28, 0.45, 5.2, 6]} />
        <meshStandardMaterial color="#7a5a38" roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={canopies}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, spots.length]}
      >
        <sphereGeometry args={[3.4, 7, 6]} />
        <meshStandardMaterial color="#1f6b2d" roughness={0.95} flatShading />
      </instancedMesh>
    </group>
  );
}

/** Hero horizon silhouette (fog-faded, far outside the bowl). */
function Landmark({ kind }: { kind: NonNullable<StadiumSpec["landmark"]> }) {
  if (kind !== "sugarloaf") return null;
  return (
    <group position={[-150, 0, -175]}>
      {/* the big loaf */}
      <mesh position={[0, 6, 0]} scale={[1, 1.75, 1]}>
        <sphereGeometry args={[34, 12, 10]} />
        <meshStandardMaterial color="#46584a" roughness={1} flatShading />
      </mesh>
      {/* the smaller companion peak */}
      <mesh position={[46, 2, 14]} scale={[1, 1.35, 1]}>
        <sphereGeometry args={[22, 10, 8]} />
        <meshStandardMaterial color="#3f5244" roughness={1} flatShading />
      </mesh>
      {/* a tiny statue speck on the companion peak, arms out */}
      <group position={[46, 32.5, 14]}>
        <mesh position={[0, 1.2, 0]}>
          <boxGeometry args={[0.7, 3.4, 0.7]} />
          <meshStandardMaterial color="#e8e4da" />
        </mesh>
        <mesh position={[0, 1.9, 0]}>
          <boxGeometry args={[3.4, 0.6, 0.6]} />
          <meshStandardMaterial color="#e8e4da" />
        </mesh>
      </group>
    </group>
  );
}

/** Maracanã-style thin ring roof floating over the back tiers. */
function RingRoof() {
  const y = TOP_Y + 2.3;
  const color = "#ece7db";
  return (
    <group>
      {[1, -1].map((s) => (
        <mesh key={`l${s}`} position={[0, y, s * (BACK_LONG - 1.2)]}>
          <boxGeometry args={[2 * (HALF_X + 9), 0.45, DEPTH + 4.5]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <mesh key={`s${s}`} position={[s * (BACK_SHORT - 1.2), y, 0]}>
          <boxGeometry args={[DEPTH + 4.5, 0.45, 2 * (HALF_Z + 9)]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

const BANNER_BASE: React.CSSProperties = {
  pointerEvents: "none",
  whiteSpace: "nowrap",
  fontWeight: 900,
  letterSpacing: "0.12em",
  textShadow: "0 2px 8px rgba(0,0,0,0.6)",
  userSelect: "none",
};

export function LegacyArena() {
  const host = useGameStore((s) => s.host);
  const t0 = useGameStore((s) => s.team0Country);
  const t1 = useGameStore((s) => s.team1Country);
  const c0 = useGameStore((s) => s.team0Custom);
  const c1 = useGameStore((s) => s.team1Custom);
  const k0 = useGameStore((s) => s.team0Kit);
  const k1 = useGameStore((s) => s.team1Kit);
  const a0 = useGameStore((s) => s.team0Animals);
  const a1 = useGameStore((s) => s.team1Animals);

  const theme: HomeTheme = useMemo(
    () => homeTheme(host, t0, c0, k0, a0, t1, c1, k1, a1),
    [host, t0, c0, k0, a0, t1, c1, k1, a1],
  );

  // Regional stadium spec for the host nation (custom/neutral hosts → generic arena).
  // Dev QA override: ?stadium=<countryId> forces any nation's stadium.
  const spec: StadiumSpec = useMemo(() => {
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("stadium");
      if (q != null && q !== "" && !Number.isNaN(Number(q))) return stadiumSpec(Number(q));
    }
    const hostCountry = host === 2 ? null : host === 0 ? (c0 ? null : t0) : c1 ? null : t1;
    return stadiumSpec(hostCountry);
  }, [host, t0, t1, c0, c1]);

  const palette = useMemo(() => {
    const p: string[] = [];
    theme.furs.forEach((f) => p.push(f, f));
    p.push(theme.kit.jersey, theme.kit.jersey, theme.kit.accent, theme.kit.shorts);
    return p;
  }, [theme]);

  const seats = useMemo(() => buildSeats(palette), [palette]);
  const themeKey = palette.join("|");

  return (
    <group>
      <SkyMood spec={spec} />

      {/* stadium ground beneath the stands (stretches to the fog line for regional terrain) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.07, 0]} receiveShadow>
        <planeGeometry args={[760, 760]} />
        <meshStandardMaterial color={spec.terrain.ground} roughness={1} />
      </mesh>

      <TerrainRing spec={spec} />
      {spec.landmark && <Landmark kind={spec.landmark} />}
      {spec.bowl.roof === "ring" && <RingRoof />}
      {spec.mist && (
        <Sparkles
          count={70}
          scale={[240, 10, 50]}
          position={[0, 16, -(BACK_LONG + 40)]}
          size={18}
          speed={0.06}
          opacity={0.16}
          color="#ffe3bd"
        />
      )}

      <StandShell accent={theme.kit.accent} />
      <Crowd key={themeKey} seats={seats} />
      <AdBoards color={theme.kit.jersey} />
      <Floodlights />

      {/* host nation name on the far long stand (constant-size label — no distanceFactor on ortho) */}
      <Html position={[0, TOP_Y + 3, -(BACK_LONG + 0.5)]} center zIndexRange={[5, 0]}>
        <div style={{ ...BANNER_BASE, color: "#ffffff", fontSize: 22 }}>
          {theme.flag} {theme.name.toUpperCase()}
        </div>
      </Html>

      {/* tournament banner on the far short stand */}
      <Html position={[-(BACK_SHORT + 0.5), TOP_Y + 3, 0]} center zIndexRange={[5, 0]}>
        <div style={{ ...BANNER_BASE, color: "#f4d03f", fontSize: 16 }}>FLUFFA · WORLD CUP</div>
      </Html>
    </group>
  );
}
