"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import type { BowlLayout, BowlPath } from "./bowlGeometry";
import { buildRegionalFlags, REGIONAL_FLAG_COUNT } from "./regionalCrowdGeometry";

const flagFragmentShader = `
varying vec3 vColor;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const flagVertexShader = `
attribute vec3 center;
attribute vec3 color;
attribute float angle;
uniform float time;
uniform vec3 cameraRight;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  float flutter = sin(time * 2.4 + position.x * 1.4 + angle) * position.x * .10;
  vec3 world = center + cameraRight * position.x + vec3(0.0, position.y + flutter, 0.0);
  vec4 mvPosition = modelViewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vColor = color * (.86 + .28 * sin(time * 2.4 + position.x * 1.4 + angle + 1.2) * step(.1, position.x));
  #include <fog_vertex>
}`;

/** Ring of national banners along the top of the bowl. */
export function RegionalFlags({ spec, path, layout }: { spec: StadiumSpec; path: BowlPath; layout: BowlLayout }) {
  const flags = useMemo(() => spec.crowd ? buildRegionalFlags(spec.crowd, path, layout) : null, [spec.crowd, path, layout]);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: { value: 0 }, cameraRight: { value: new THREE.Vector3(1, 0, 0) } }), []);
  useEffect(() => () => flags?.dispose(), [flags]);
  useFrame(({ clock, camera }) => {
    if (!material.current) return;
    material.current.uniforms.time.value = clock.elapsedTime;
    material.current.uniforms.cameraRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
  });
  return flags && <mesh name={`${REGIONAL_FLAG_COUNT}-regional-rim-flags`} geometry={flags} frustumCulled={false}>
    <shaderMaterial ref={material} uniforms={uniforms} vertexShader={flagVertexShader} fragmentShader={flagFragmentShader} side={THREE.DoubleSide} fog />
  </mesh>;
}
