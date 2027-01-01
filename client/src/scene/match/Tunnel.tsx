"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { usePitchGeometry } from "../pitchGeometry";
import { GeometryBatch } from "../stadium/geometry";
import { DUGOUT } from "../stadium/spectatorGeometry";
import { FONT_STACK } from "./ledBoards";

const RADIUS = 3.5, LEG = 1.1, BACK = 2.6;

/** The players' tunnel at halfway: an inflatable arch in both teams' colours over a lit corridor. */
export function buildTunnel(z: number, colors: readonly [string, string]) {
  const batch = new GeometryBatch(), rings = 12;
  for (let i = 0; i < rings; i++) {
    const arc = Math.PI / rings;
    batch.add(new THREE.TorusGeometry(RADIUS, .62, 12, 6, arc + .01), i % 2 ? "#f4f6fa" : colors[i < rings / 2 ? 1 : 0], [0, LEG, z], [1, .82, 1], [0, 0, i * arc]);
  }
  for (const side of [-1, 1]) {
    batch.add(new THREE.CylinderGeometry(.62, .7, LEG + .1, 16), colors[side < 0 ? 0 : 1], [side * RADIUS, LEG / 2, z]);
    batch.add(new THREE.CylinderGeometry(.84, .9, .32, 16), "#26313f", [side * RADIUS, .16, z]);
  }
  // Red carpet and a welcome mat, because everybody has muddy paws.
  batch.box([0, .05, z + 1.4], [4.4, .06, 4.6], "#b3202c");
  batch.box([0, .09, z + 1.5], [3.4, .05, 1.5], "#7a5636");
  return batch.finish();
}

function corridor() {
  const shape = new THREE.Shape();
  shape.moveTo(-RADIUS, 0); shape.lineTo(-RADIUS, LEG);
  shape.absellipse(0, LEG, RADIUS, RADIUS * .82, Math.PI, 0, true, 0);
  shape.lineTo(RADIUS, 0);
  return new THREE.ShapeGeometry(shape, 20);
}

function signTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 768; canvas.height = 144;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#121b2e"; g.beginPath(); g.roundRect(4, 4, 760, 136, 44); g.fill();
  g.strokeStyle = "#ffd93b"; g.lineWidth = 8; g.beginPath(); g.roundRect(10, 10, 748, 124, 40); g.stroke();
  g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `italic 900 78px ${FONT_STACK}`;
  g.fillText("WIPE YOUR PAWS", 384, 78, 690);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function Tunnel({ home, away }: { home: string; away: string }) {
  const { halfZ } = usePitchGeometry(), z = -(halfZ + DUGOUT.setback) + .6;
  const arch = useMemo(() => buildTunnel(z, [home, away]), [z, home, away]);
  const hall = useMemo(() => corridor(), []);
  const sign = useMemo(() => signTexture(), []);
  const glow = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // A corridor in perspective on one plane: carpet, panelled walls and ceiling lights running back to the dressing rooms.
    fragmentShader: `varying vec2 vAt;
void main() {
  vec2 at = vAt - vec2(0.0, 1.45);
  float wall = abs(at.x) / 2.9, roof = at.y / 2.1, ground = -at.y / 1.5;
  float t = max(wall, max(roof, ground)), deep = 1.0 / max(t, .14);
  float lamp = smoothstep(.62, .72, fract(deep * 1.1)) * smoothstep(1.0, .94, fract(deep * 1.1));
  vec3 color;
  if (ground >= t) color = mix(vec3(.10, .11, .15), vec3(.62, .06, .08), step(abs(at.x) / max(-at.y, .01), 1.15)) * (.55 + .5 * lamp);
  else if (roof >= t) color = vec3(.07, .09, .14) + vec3(1.0, .93, .78) * lamp * step(abs(at.x) / max(at.y, .01), .75) * 1.5;
  else color = mix(vec3(.13, .18, .30), vec3(.80, .84, .90), smoothstep(-.02, .02, at.y / max(abs(at.x), .01) + .12)) * (.34 + .3 * lamp);
  color *= mix(1.0, .55, smoothstep(1.0, 4.5, deep));
  color = mix(color, vec3(1.0, .86, .58) * 1.2, smoothstep(.2, .15, t));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` }), []);
  useEffect(() => () => arch.dispose(), [arch]);
  useEffect(() => () => { hall.dispose(); glow.dispose(); sign?.dispose(); }, [hall, glow, sign]);
  return <group name="players-tunnel">
    <mesh geometry={arch} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={.42} /></mesh>
    <mesh geometry={hall} material={glow} position={[0, 0, z - BACK * .2]} />
    {sign && <mesh position={[0, LEG + RADIUS * .82 + .3, z + .9]}><planeGeometry args={[5.2, .975]} /><meshBasicMaterial map={sign} transparent toneMapped={false} /></mesh>}
  </group>;
}
