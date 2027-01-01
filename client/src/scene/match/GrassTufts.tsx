"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { usePitchGeometry } from "../pitchGeometry";
import { furView } from "../fur";
import { cameraFocus } from "./BroadcastCamera";
import { TURF_FUNCTIONS, turfUniforms, type TurfLook } from "./turfMaterial";
import { useQuality } from "./useQuality";

const PATCH = 30, SIDE = 116, BLADES = 4;
/** Real blades only read when the lens is close; past this the painted turf carries it. */
const NEAR = 32;

function tuftGeometry() {
  const geometry = new THREE.InstancedBufferGeometry(), positions: number[] = [], normals: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    const turn = i / BLADES * Math.PI + .4, lean = .5 + i * .2, c = Math.cos(turn), s = Math.sin(turn);
    const x = (i - 1.5) * .07, z = (i % 2 - .5) * .12;
    positions.push(x - c * .021, 0, z - s * .021, x + c * .021, 0, z + s * .021, x + s * lean * .09, 1, z - c * lean * .09);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  const seats = new Float32Array(SIDE * SIDE * 4), step = PATCH / SIDE;
  for (let i = 0; i < SIDE * SIDE; i++) {
    const roll = (n: number) => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    seats.set([(i % SIDE + roll(1)) * step, (Math.floor(i / SIDE) + roll(2)) * step, .55 + roll(3) * .75, roll(4) * Math.PI * 2], i * 4);
  }
  geometry.setAttribute("seat", new THREE.InstancedBufferAttribute(seats, 4));
  geometry.instanceCount = SIDE * SIDE;
  return geometry;
}

/** Standing blades around the subject in line-ups and goal scenes, planted in the pitch so they never swim. */
export function GrassTufts({ look, night }: { look: TurfLook; night: boolean }) {
  const pitch = usePitchGeometry(), quality = useQuality();
  const { light, dark, surround, accent, mow } = look;
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => tuftGeometry(), []);
  const [material, stage] = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, envMapIntensity: .35, side: THREE.DoubleSide });
    const stage = { value: new THREE.Vector3() }, uniforms = { ...turfUniforms(pitch, { light, dark, surround, accent, mow }, night), uStage: stage };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n#define TURF_VERTEX\n${TURF_FUNCTIONS}\nattribute vec4 seat;\nuniform vec3 uStage;\nvarying vec3 vBlade;`)
        .replace("#include <begin_vertex>", `
          // A fixed carpet that repeats every patch: moving the lens reveals new blades, old ones stay put.
          vec2 root = uStage.xy + mod(seat.xy - uStage.xy, ${PATCH}.0) - ${PATCH / 2}.0;
          float edge = length(root - uStage.xy) / ${PATCH / 2}.0;
          float tall = .17 * seat.z * (1.0 - smoothstep(.7, 1.0, edge)) * step(max(abs(root.x) - uHalf.x, abs(root.y) - uHalf.y), 5.0) * step(markings(root, .3), .06);
          float turn = seat.w;
          vec2 blade = vec2(position.x * cos(turn) - position.z * sin(turn), position.x * sin(turn) + position.z * cos(turn));
          vec3 transformed = vec3(root.x + blade.x * step(.001, tall), position.y * tall, root.y + blade.y * step(.001, tall));
          vBlade = vec3(root, position.y);`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${TURF_FUNCTIONS}\nvarying vec3 vBlade;`)
        .replace("#include <map_fragment>", `
          vec2 tp = vBlade.xy;
          float mow = mown(tp, 0.0);
          if (max(abs(tp.x) - uHalf.x, abs(tp.y) - uHalf.y) > 0.0) mow = .22;
          vec3 grass = mix(uDark, uLight, mow) * (.9 + tFbm(tp * .055 + 11.0) * .22);
          diffuseColor.rgb = grass * mix(.74, 1.2, vBlade.z) * roofShade(tp);`)
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;");
    };
    material.customProgramCacheKey = () => "fluffa-tufts";
    return [material, stage] as const;
  }, [pitch, light, dark, surround, accent, mow, night]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera }) => {
    if (!mesh.current) return;
    const reach = Math.hypot(camera.position.x - cameraFocus.x, camera.position.z - cameraFocus.z);
    mesh.current.visible = quality === "high" && reach < NEAR && furView.distance < NEAR;
    // Centre the carpet between the lens and the subject.
    const share = Math.min(1, 7 / Math.max(reach, 1));
    stage.value.set(cameraFocus.x + (camera.position.x - cameraFocus.x) * share, cameraFocus.z + (camera.position.z - cameraFocus.z) * share, 0);
  });
  return <mesh ref={mesh} name="grass-tufts" geometry={geometry} material={material} frustumCulled={false} receiveShadow visible={false} />;
}
