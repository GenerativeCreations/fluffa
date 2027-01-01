"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getBallSpin, getBallSuper } from "@/net/spacetime";
import { useTeams } from "../hud/teams";
import { sampleEntity } from "../interpolation";
import { strike } from "./strike";

export const BALL_R = .6;
const TRAIL = 18;
const UP = new THREE.Vector3(0, 1, 0);
/** Seconds of flight the trail shows, whatever the frame rate. */
const TRAIL_SECONDS = .3;

const PRINTS = (() => {
  const prints: { pad: readonly number[]; east: readonly number[]; north: readonly number[]; warm: boolean }[] = [];
  const corner = 1 / Math.sqrt(3);
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const pad = [x * corner, y * corner, z * corner], flat = Math.hypot(x, z);
    const east = [z / flat, 0, -x / flat];
    const north = [pad[1] * east[2] - pad[2] * east[1], pad[2] * east[0] - pad[0] * east[2], pad[0] * east[1] - pad[1] * east[0]];
    prints.push({ pad, east, north, warm: x * y * z > 0 });
  }
  return prints;
})();
/** Toe centres and radii around one paw print, in the plane touching the ball. */
const TOES = [[-.36, .16, .115], [-.14, .37, .125], [.14, .37, .125], [.36, .16, .115]] as const;

/** Our own match ball: eight paw prints, one per cube corner, so there is no pole or seam. */
export function ballPanels(width = 512, height = 256) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const base = [250, 251, 247], navy = [28, 44, 84], blaze = [255, 122, 48], seam = [186, 193, 202];
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const theta = (j + .5) / height * Math.PI, phi = (i + .5) / width * Math.PI * 2;
    const x = Math.sin(theta) * Math.cos(phi), y = Math.cos(theta), z = Math.sin(theta) * Math.sin(phi);
    let nearest = PRINTS[0], best = -1;
    for (const print of PRINTS) {
      const facing = x * print.pad[0] + y * print.pad[1] + z * print.pad[2];
      if (facing > best) { best = facing; nearest = print; }
    }
    const u = (x * nearest.east[0] + y * nearest.east[1] + z * nearest.east[2]) / best;
    const v = (x * nearest.north[0] + y * nearest.north[1] + z * nearest.north[2]) / best;
    // Heel pad: a rounded triangle, wide at the bottom.
    let inside = 1 - Math.hypot(u / (.3 - v * .22), (v + .13) / .2);
    for (const [tx, ty, radius] of TOES) inside = Math.max(inside, 1 - Math.hypot((u - tx) / radius, (v - ty) / (radius * 1.25)));
    const edge = Math.min(Math.abs(x), Math.abs(y), Math.abs(z));
    const color = inside > 0 ? nearest.warm ? blaze : navy : edge < .014 ? seam : base;
    const o = (j * width + i) * 4;
    pixels[o] = color[0]; pixels[o + 1] = color[1]; pixels[o + 2] = color[2]; pixels[o + 3] = 255;
  }
  return pixels;
}

function ballTexture() {
  const texture = new THREE.DataTexture(new Uint8Array(ballPanels().buffer), 512, 256);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

const trailVertex = `
attribute float age;
varying float vAge;
varying float vSide;
attribute float side;
void main() { vAge = age; vSide = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const trailFragment = `
varying float vAge;
varying float vSide;
uniform vec3 color;
uniform float strength;
void main() {
  // A white-hot middle inside the kicker's colour, thinning to a point.
  float across = abs(vSide), fade = (1.0 - vAge) * (1.0 - vAge * .4);
  float core = smoothstep(.62, .30, across + vAge * .35), a = smoothstep(1.0, .72, across) * fade * strength;
  gl_FragColor = vec4(mix(color, vec3(1.0, .99, .94), core), a * mix(.8, 1.0, core));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Camera-facing ribbon through the ball's recent path; only visible on struck balls. */
function Trail() {
  const mesh = useRef<THREE.Mesh>(null);
  const history = useRef<{ x: number; y: number; z: number; age: number }[]>([]);
  const spine = useMemo(() => Array.from({ length: TRAIL }, () => new THREE.Vector3()), []);
  const power = useRef(0), teams = useTeams();
  const scratch = useMemo(() => ({ along: new THREE.Vector3(), side: new THREE.Vector3(), view: new THREE.Vector3() }), []);
  const geometry = useMemo(() => {
    const next = new THREE.BufferGeometry(), ages: number[] = [], sides: number[] = [], index: number[] = [];
    for (let i = 0; i < TRAIL; i++) {
      ages.push(i / (TRAIL - 1), i / (TRAIL - 1)); sides.push(-1, 1);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    next.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    next.setAttribute("age", new THREE.Float32BufferAttribute(ages, 1));
    next.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
    next.setIndex(index);
    return next;
  }, []);
  const uniforms = useMemo(() => ({ color: { value: new THREE.Color("#ffffff") }, strength: { value: 0 } }), []);
  const material = useRef<THREE.ShaderMaterial>(null);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ camera }, dt) => {
    const pose = sampleEntity("ball"), path = history.current;
    if (!pose || !mesh.current || !material.current) return;
    const head = path[0], y = BALL_R + pose.y;
    const jump = head ? Math.hypot(pose.x - head.x, pose.z - head.z) : Infinity;
    if (jump > 14) path.length = 0;
    else if (path.length > 1 && jump > .05) {
      // A touch that turns the ball starts a new streak, so the ribbon never folds over itself.
      const back = path[1], dx = head.x - back.x, dz = head.z - back.z;
      if ((dx * (pose.x - head.x) + dz * (pose.z - head.z)) < .8 * jump * Math.hypot(dx, dz)) path.length = 1;
    }
    for (const point of path) point.age += dt;
    while (path.length > 2 && path[path.length - 2].age > TRAIL_SECONDS) path.pop();
    path.unshift({ x: pose.x, y, z: pose.z, age: 0 });
    // Even steps in time along the recorded path; where it is shorter, the tail gathers at its end.
    for (let i = 0, k = 0; i < TRAIL; i++) {
      const age = i / (TRAIL - 1) * TRAIL_SECONDS;
      while (k < path.length - 2 && path[k + 1].age < age) k++;
      const a = path[k], b = path[Math.min(k + 1, path.length - 1)], f = Math.min(1, Math.max(0, (age - a.age) / Math.max(b.age - a.age, .0001)));
      spine[i].set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
    }
    const speed = jump > 14 ? 0 : jump / Math.max(dt, .001), sup = getBallSuper();
    power.current += ((sup ? 1 : THREE.MathUtils.smoothstep(speed, 15, 27) * .85) - power.current) * Math.min(1, dt * 8);
    material.current.uniforms.strength.value = power.current;
    material.current.uniforms.color.value.set(sup ? "#ff9a2e" : teams[strike.team].kit.jersey);
    mesh.current.visible = power.current > .02;
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL; i++) {
      const a = spine[Math.max(0, i - 1)], b = spine[Math.min(TRAIL - 1, i + 1)], p = spine[i];
      scratch.along.subVectors(a, b);
      scratch.view.subVectors(camera.position, p);
      scratch.side.crossVectors(scratch.along, scratch.view);
      if (scratch.side.lengthSq() < 1e-8) scratch.side.set(0, 1, 0);
      scratch.side.normalize().multiplyScalar(BALL_R * (sup ? 1.25 : 1.05) * (1 - i / TRAIL * .92));
      position.setXYZ(i * 2, p.x - scratch.side.x, p.y - scratch.side.y, p.z - scratch.side.z);
      position.setXYZ(i * 2 + 1, p.x + scratch.side.x, p.y + scratch.side.y, p.z + scratch.side.z);
    }
    position.needsUpdate = true;
  });
  return <mesh ref={mesh} geometry={geometry} frustumCulled={false} visible={false} renderOrder={3}>
    <shaderMaterial ref={material} uniforms={uniforms} vertexShader={trailVertex} fragmentShader={trailFragment} transparent depthWrite={false} side={THREE.DoubleSide} />
  </mesh>;
}

export function MatchBall() {
  const lift = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const previous = useRef({ x: 0, z: 0 });
  const axis = useRef(new THREE.Vector3());
  const texture = useMemo(() => ballTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame((_, dt) => {
    const pose = sampleEntity("ball");
    if (!pose || !lift.current || !mesh.current || !material.current) return;
    lift.current.position.set(pose.x, BALL_R + Math.max(0, pose.y), pose.z);
    const dx = pose.x - previous.current.x, dz = pose.z - previous.current.z;
    previous.current.x = pose.x;
    previous.current.z = pose.z;
    const travelled = Math.hypot(dx, dz);
    if (travelled > .0005) mesh.current.rotateOnWorldAxis(axis.current.set(dz, 0, -dx).normalize(), Math.min(travelled, 4) / BALL_R);
    // A curling ball visibly whirls round its upright axis as well as rolling.
    const spin = getBallSpin();
    if (spin) mesh.current.rotateOnWorldAxis(UP, -spin * 26 * Math.min(dt, .05));
    const sup = getBallSuper();
    material.current.emissive.set(sup ? "#ff8a1e" : "#000000");
    material.current.emissiveIntensity = sup ? 1.6 : 0;
    lift.current.scale.setScalar(sup ? 1.35 : 1);
  });
  return <>
    <group ref={lift}>
      <mesh ref={mesh} castShadow>
        <sphereGeometry args={[BALL_R, 32, 24]} />
        <meshStandardMaterial ref={material} map={texture} roughness={.32} envMapIntensity={1.1} />
      </mesh>
    </group>
    <Trail />
  </>;
}
