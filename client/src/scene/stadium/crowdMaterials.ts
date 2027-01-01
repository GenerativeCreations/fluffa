import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { crowdFlagFragment, crowdFlagVertex, flashFragment, flashVertex } from "./crowdFlags";
import { spectatorFragmentShader, spectatorVertexShader } from "./spectatorGeometry";

/** Clocks shared by everything in the stands; written once a frame. */
export function crowdClock() {
  return { time: { value: 0 }, goalAge: { value: 100 }, cards: { value: 0 }, /** 0 in midfield, 1 with the ball in front of goal. */ heat: { value: 0 }, saveAge: { value: 100 }, /** Pitch x of the goal where the last save was made. */ saveEnd: { value: 0 }, cameraRight: { value: new THREE.Vector3(1, 0, 0) }, scale: { value: 1 } };
}
export type CrowdClock = ReturnType<typeof crowdClock>;

function crowdLight(spec: StadiumSpec) {
  return new THREE.Color(spec.light.sun).lerp(new THREE.Color("#ffffff"), .6).multiplyScalar(spec.light.night ? .68 : .84);
}
function uniformsFor(clock: CrowdClock, atlas: THREE.Texture | null = null) {
  return { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...clock, atlas: { value: atlas }, light: { value: new THREE.Color(1, 1, 1) }, cardHome: { value: new THREE.Color() }, cardAccent: { value: new THREE.Color() } };
}
/** Retints in place: replacing the materials would drop and recompile their shaders. */
export function relight(materials: readonly THREE.ShaderMaterial[], spec: StadiumSpec) {
  const light = crowdLight(spec);
  for (const { uniforms } of materials) {
    (uniforms.light.value as THREE.Color).copy(light);
    (uniforms.cardHome.value as THREE.Color).set(spec.crowd?.home ?? "#d8c996");
    (uniforms.cardAccent.value as THREE.Color).set(spec.crowd?.accent ?? "#426952");
  }
}
export function fanMaterial(clock: CrowdClock, atlas: THREE.Texture | null) {
  return new THREE.ShaderMaterial({ uniforms: uniformsFor(clock, atlas), vertexShader: spectatorVertexShader, fragmentShader: spectatorFragmentShader, side: THREE.DoubleSide, fog: true });
}
export function flagMaterial(clock: CrowdClock) {
  return new THREE.ShaderMaterial({ uniforms: uniformsFor(clock), vertexShader: crowdFlagVertex, fragmentShader: crowdFlagFragment, side: THREE.DoubleSide, fog: true });
}
export function flashMaterial(clock: CrowdClock) {
  return new THREE.ShaderMaterial({ uniforms: { ...clock }, vertexShader: flashVertex, fragmentShader: flashFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
}
