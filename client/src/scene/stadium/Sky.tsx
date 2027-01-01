"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { QUALITY } from "@/state/quality";
import { useQuality } from "../match/useQuality";
import { buildSky } from "./environment";
import { createSkyMaterial } from "./skyMaterial";

/** Camera-centred sky dome shared by every ground. */
export function Sky({ spec }: { spec: StadiumSpec }) {
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const layers = QUALITY[useQuality()].post ? 3 : 2;
  const geometry = useMemo(() => buildSky(), []);
  const material = useMemo(() => createSkyMaterial(spec, layers), [spec, layers]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera, clock }) => {
    if (!mesh.current) return;
    mesh.current.position.copy(camera.position);
    mesh.current.material.uniforms.uTime.value = clock.elapsedTime;
  });
  return <mesh ref={mesh} name="stadium-sky" geometry={geometry} material={material} renderOrder={-10} frustumCulled={false} />;
}
