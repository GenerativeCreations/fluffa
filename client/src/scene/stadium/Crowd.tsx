"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { buildCrowd, buildFlags } from "./crowdGeometry";
import { advanceGoalPulse, createGoalPulseTracker } from "./regionalCrowdGeometry";

export const crowdFragmentShader = `
varying vec3 vColor;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
export const crowdVertexShader = `
attribute vec3 center;
attribute vec3 color;
attribute float angle;
attribute float ultras;
uniform float time;
uniform float goalAge;
uniform vec3 cameraRight;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  float cycle = mod(time, 100.0);
  float wave = pow(max(0.0, cos(angle-cycle*1.0472)), 12.0) * (1.0-step(6.0,cycle));
  float jump = sin(clamp(goalAge/1.2,0.0,1.0)*3.14159) * (1.0-step(1.2,goalAge));
  float bob = sin(time*2.4+angle*11.0)*(.04+ultras*.1) + wave*.9 + jump*1.7;
  vec3 world = center + cameraRight*position.x + vec3(0.0,position.y+bob,0.0);
  vec4 mvPosition = modelViewMatrix * vec4(world,1.0);
  gl_Position = projectionMatrix * mvPosition;
  // The stands sit back from the athletes: softer colour, no bright whites, and darker towards the top.
  vec3 calm = mix(vec3(dot(color, vec3(.2126,.7152,.0722))), color, .84);
  calm /= 1.0 + .55 * max(calm.r, max(calm.g, calm.b));
  vColor = calm * mix(1.08, .74, smoothstep(5.0, 26.0, center.y));
  #include <fog_vertex>
}`;
export const flagVertexShader = `
attribute vec3 center;
attribute vec3 color;
attribute float angle;
uniform float time;
uniform vec3 cameraRight;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  float flutter=sin(time*2.0+position.x*1.4+angle)*position.x*.10;
  vec3 world=center+cameraRight*position.x+vec3(0.0,position.y+flutter,0.0);
  vec4 mvPosition=modelViewMatrix*vec4(world,1.0);
  gl_Position=projectionMatrix*mvPosition;
  vColor=color;
  #include <fog_vertex>
}`;

export function Crowd({ home, accent, away, furs }: { home:string; accent:string; away:string; furs:string }) {
  const crowd = useMemo(()=>buildCrowd(home,accent,away,furs.split("|")),[home,accent,away,furs]);
  const flags = useMemo(()=>buildFlags(),[]);
  const material=useRef<THREE.ShaderMaterial>(null),flagMaterial=useRef<THREE.ShaderMaterial>(null);
  const uniforms=useMemo(()=>THREE.UniformsUtils.merge([THREE.UniformsLib.fog,{time:{value:0},goalAge:{value:100},cameraRight:{value:new THREE.Vector3(1,0,0)}}]),[]);
  const flagUniforms=useMemo(()=>THREE.UniformsUtils.merge([THREE.UniformsLib.fog,{time:{value:0},cameraRight:{value:new THREE.Vector3(1,0,0)}}]),[]);
  const goalPulse=useRef(createGoalPulseTracker());
  useEffect(()=>()=>{crowd.geometry.dispose();},[crowd]);
  useEffect(()=>()=>{flags.dispose();},[flags]);
  useFrame(({clock,camera})=>{
    const t=clock.elapsedTime,state=useGameStore.getState(),score=state.score0+state.score1;
    advanceGoalPulse(goalPulse.current, `${state.identity ?? "anonymous"}:${state.selectedMatchId ?? "0"}`, state.status === "connected" && state.worldStatus === "ready", score, t);
    if(material.current){material.current.uniforms.time.value=t;material.current.uniforms.goalAge.value=t-goalPulse.current.lastGoalAt;material.current.uniforms.cameraRight.value.setFromMatrixColumn(camera.matrixWorld,0);}
    if(flagMaterial.current){flagMaterial.current.uniforms.time.value=t;flagMaterial.current.uniforms.cameraRight.value.setFromMatrixColumn(camera.matrixWorld,0);}
  });
  return <group name="brazil-crowd-and-flags">
    <mesh name={`crowd-${crowd.count}-animals`} geometry={crowd.geometry} frustumCulled={false}>
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={crowdVertexShader} fragmentShader={crowdFragmentShader} side={THREE.DoubleSide} fog />
    </mesh>
    <mesh name="32-national-rim-flags" geometry={flags} frustumCulled={false}>
      <shaderMaterial ref={flagMaterial} uniforms={flagUniforms} vertexShader={flagVertexShader} fragmentShader={crowdFragmentShader} side={THREE.DoubleSide} fog />
    </mesh>
  </group>;
}
