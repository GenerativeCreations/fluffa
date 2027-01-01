"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { cameraFocus } from "./BroadcastCamera";
import { useGameStore } from "@/state/gameStore";
import { showcaseMode } from "../showcase/poses";
import { goalStage, lightGrade } from "./cameraFollow";
import { QUALITY } from "@/state/quality";
import { useQuality } from "./useQuality";

/** Where the key light stands and how it colours the picture, by the hour each stadium is played at. */
const HOURS = {
  evening: { offset: new THREE.Vector3(-74, 50, 30), sun: "#ffcf90", wash: .32, key: 5.36, sky: "#9dbbe8", fill: .38, rim: 2.7, room: .39, warmth: 1 },
  noon: { offset: new THREE.Vector3(-46, 80, 44), sun: "#fff1d2", wash: .1, key: 3.99, sky: "#a9ccf5", fill: .31, rim: 2.0, room: .36, warmth: .35 },
  cool: { offset: new THREE.Vector3(-56, 62, 46), sun: "#fbf1e0", wash: .15, key: 3.76, sky: "#a3bee6", fill: .34, rim: 2.3, room: .38, warmth: -.25 },
  night: { offset: new THREE.Vector3(-46, 70, 52), sun: "#e6efff", wash: .2, key: 3.99, sky: "#6f8fd0", fill: .31, rim: 2.9, room: .33, warmth: -.8 },
} as const;
function hourOf({ light }: StadiumSpec): keyof typeof HOURS {
  if (light.night) return "night";
  const { r, b } = new THREE.Color(light.sun);
  return r - b > .3 ? "evening" : b > r ? "cool" : "noon";
}
const SHADOW_RANGE = 46;
/** Over the photographer's left shoulder, high enough to keep a shadow under every brow and chin. */
const PORTRAIT = new THREE.Vector3(-46, 54, 66);

/** Small gradient room baked into a reflection map: soft sky light with coloured bounce. */
function environmentScene(spec: StadiumSpec) {
  const scene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(10, 24, 16);
  // Each nation tints the light; faces, white kits and lines must still read as neutral.
  const white = new THREE.Color("#ffffff");
  const sky = new THREE.Color(spec.light.hemiSky).lerp(white, .5), ground = new THREE.Color(spec.light.hemiGround).lerp(new THREE.Color("#6f8f6a"), .5), sun = new THREE.Color(spec.light.sun).lerp(white, .7);
  const position = geometry.getAttribute("position"), colors: number[] = [], color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 10;
    color.copy(ground).lerp(sky, THREE.MathUtils.smoothstep(y, -.25, .35));
    if (y > .3) color.lerp(sun, .25);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // Bright panels give eyes, boots and the ball crisp stadium-light highlights.
  for (const [x, y, z] of [[-6, 6, 4], [6, 6, 4], [-6, 6, -4], [6, 6, -4]]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(sun).multiplyScalar(spec.light.night ? 14 : 8), side: THREE.DoubleSide }));
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    scene.add(panel);
  }
  return scene;
}

/** One match-wide light rig, tinted by each stadium: shadowed key, cool rim, sky fill. */
export function LightRig({ spec }: { spec: StadiumSpec }) {
  const gl = useThree(state => state.gl), scene = useThree(state => state.scene);
  const quality = QUALITY[useQuality()];
  const key = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const night = spec.light.night === true;
  const hour = HOURS[hourOf(spec)];
  const sun = useMemo(() => new THREE.Color(hour.sun).lerp(new THREE.Color("#ffffff"), hour.wash), [hour]);
  useEffect(() => { lightGrade.warmth = hour.warmth; return () => { lightGrade.warmth = 0; }; }, [hour]);
  // Before the first frame: materials that first draw without a reflection map compile twice.
  useLayoutEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const room = environmentScene(spec);
    const baked = generator.fromScene(room, .03);
    /* eslint-disable react-hooks/immutability */
    scene.environment = baked.texture;
    scene.environmentIntensity = hour.room;
    /* eslint-enable react-hooks/immutability */
    room.traverse(object => {
      if (object instanceof THREE.Mesh) { object.geometry.dispose(); (object.material as THREE.Material).dispose(); }
    });
    generator.dispose();
    return () => { scene.environment = null; baked.dispose(); };
  }, [gl, scene, spec, hour]);
  useFrame(() => {
    const light = key.current;
    if (!light) return;
    // Snap to whole shadow texels so edges do not shimmer while the camera tracks play.
    const texel = SHADOW_RANGE * 2 / quality.shadowMap * 8;
    target.position.set(Math.round(cameraFocus.x / texel) * texel, 0, Math.round(cameraFocus.z / texel) * texel);
    // Posed line-ups and the trophy photograph are lit from the photographer's side, so faces are never in shade.
    const { selectedMatchId, worldStatus, phase } = useGameStore.getState();
    light.position.copy(target.position).add(goalStage.final || showcaseMode(selectedMatchId, worldStatus, phase) ? PORTRAIT : hour.offset);
    target.updateMatrixWorld();
  });
  return <>
    <primitive object={target} />
    <hemisphereLight args={[hour.sky, spec.light.hemiGround, hour.fill]} />
    <directionalLight
      key={quality.shadowMap}
      ref={key}
      target={target}
      color={sun}
      intensity={hour.key}
      castShadow
      shadow-mapSize={[quality.shadowMap, quality.shadowMap]}
      shadow-bias={-.0004}
      shadow-normalBias={.05}
      shadow-radius={3}
    >
      <orthographicCamera attach="shadow-camera" args={[-SHADOW_RANGE, SHADOW_RANGE, SHADOW_RANGE * .8, -SHADOW_RANGE * .8, 10, 190]} />
    </directionalLight>
    <directionalLight position={[40, 34, -80]} color={night ? "#a9c8ff" : spec.light.fill} intensity={hour.rim} />
  </>;
}
