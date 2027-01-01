"use client";

import { useFrame, useThree, type RootState } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { memo, useContext, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { AnimalAsset, AnimalAssetBoundary } from "./AnimalAsset";
import { AnimalModelNotice, type AnimalModelReporter } from "./AnimalModelNotice";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { renderTimeMs, sampleEntity, shownSnapshot } from "./interpolation";
import { cadence, createPoseBlend, type PoseKind } from "./poseBlend";
import { createAnimalActionPose, createAnimalCelebrationPose, writeAnimalActionPose, writeAnimalCelebrationPose, type AnimalActionKind } from "./animalActionPose";
import { replay } from "@/state/replay";
import { serverNowMs } from "@/state/matchClock";
import { useGameStore } from "@/state/gameStore";
import { configuredDeveloperView } from "@/state/developerView";
import { useCommitProbe } from "@/state/useCommitProbe";
import { foxEarScale, resolveAnimalAnatomy, type AnimalAnatomy } from "./animalAnatomy";
import { speciesIdentity, identityTopology } from "./speciesIdentity";
import { bodyDetailNumberX, SpeciesDetail } from "./SpeciesDetail";
import { CoatHeadMarkings, CoatForearmMarking, coatMarkingTopology, resolveCoatMarkings } from "./CoatMarkings";
import { BirdFace } from "./BirdFace";
import { createCelebrationRoutine, routineFor, writeCelebrationRoutine } from "./celebrationRoutine";
import { furView } from "./fur";
import { shirtCrest } from "./shirtCrest";
import { Coat, coatOf } from "./coat";
import { CLOTH, coveringFor, FEATHER, ghost, HIDE, PELT } from "./toyShading";
import { birdFaceTopology, resolveBirdFaceProfile } from "./birdFaceProfile";
import { resolvePlushProfile } from "./plushProfiles";
import { CheerMouth, PlushFace, PlushHeadFeatures, PlushTail } from "./PlushSpecies";
import { EMOTE_ICONS, Icon } from "./hud/icons";
import { resolvePhysique } from "./physique";
import { snoutOffset, snoutShape } from "./snoutShape";
import { skullForm, skullGeometry } from "./skullForms";
import { eyeGlow, resolveTemperament } from "./temperament";
import { DizzyStars } from "./DizzyStars";
import { inkOn } from "./hud/teams";
import { gaitFor } from "./gait";
import { clearOfBall, writeKeeperDive } from "./keeperDive";
import { saveMood, strike } from "./match/strike";
import { frameScorer, goalStage, huddleSpot, lensClearance, offstage, stagedAt } from "./match/cameraFollow";
import { PODIUM_HEIGHT } from "./match/champion";
import { Prize } from "./match/Trophy";
import { PlushEars, plushEarTopology } from "./PlushEars";
import {
  plushBrowHalfSpan,
  plushBrowX,
  plushBrowY,
  plushHeadFloor,
  plushHeadGeometry,
  plushHeadSurfaceX,
  plushHeadSurfaceYaw,
} from "./plushHeadGeometry";
import { getProceduralAnimalBatch, type ProceduralAnimalBatchRegistration } from "./proceduralAnimalBatch";
import { genericCollarGeometry } from "./genericClothingGeometry";
import {
  BOOT, BOOT_SOLE, bootColor, CUFF, FOREARM, hemGeometry, jerseyGeometry, shortLegGeometry, shortsGeometry, SLEEVE,
  EYELID, HEAD_TUFTS, kitPattern, neckGeometry, patternGeometry, pawGeometry, sockBandGeometry, sockGeometry, thighGeometry, WING,
} from "./athleteGeometry";
import {
  type AnimalDef,
  type Build,
  type Kit,
} from "@/state/countries";

const DARK = "#1a1a1a";
/** Creature proportions: a big readable head over a compact body. */
const HEAD_CHARM = 1.2;
/** Athletes stand taller than their collision radius so faces read from the broadcast gantry. */
const ATHLETE_SCALE = 1.28;

// Shared geometry/materials keep the anatomical details inexpensive across a team.
// The cached resources live for the module lifetime and aren't disposed per player.
const TOY_SPHERE = new THREE.SphereGeometry(1, 16, 12);
/** Pure white has no room left for light and shade; hold it well below. */
function tameWhite(hex: string) {
  const color = new THREE.Color(hex), luma = color.r * .2126 + color.g * .7152 + color.b * .0722;
  return luma > .64 ? color.multiplyScalar(.64 / luma) : color;
}
const toyMaterials = new Map<string, THREE.MeshStandardMaterial>();
function toyMaterial(color: string, roughness = PELT) {
  const key = `${color}:${roughness}`;
  let material = toyMaterials.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: tameWhite(color), roughness, metalness: 0 });
    toyMaterials.set(key, material);
  }
  return material;
}
// Body volumes carry their own baked shading, multiplied by the kit or fur colour.
const bodyMaterials = new Map<string, THREE.MeshStandardMaterial>();
function bodyMaterial(color: string, roughness: number) {
  const key = `${color}:${roughness}`;
  let material = bodyMaterials.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: tameWhite(color), roughness, metalness: 0, vertexColors: true });
    bodyMaterials.set(key, material);
  }
  return material;
}
function Body({ geometry, color, of = "cloth" }: { geometry: THREE.BufferGeometry; color: string; of?: "cloth" | "boot" | "coat" }) {
  const { surface } = useContext(Coat);
  return <mesh geometry={geometry} material={bodyMaterial(color, of === "boot" ? .38 : of === "coat" ? surface : CLOTH)} dispose={null} castShadow />;
}
const LOWER_LID = EYELID.clone().rotateX(Math.PI);
/** Eyes squeezed shut with joy: a thick upward arc. */
const HAPPY_EYE = new THREE.TorusGeometry(.105, .026, 8, 20, Math.PI).rotateY(Math.PI / 2);
const BROW_SHADE = new Map<string, string>();
/** Brows are a deeper tone of the coat, or the expression is lost in the fur. */
function browShade(fur: string) {
  let shade = BROW_SHADE.get(fur);
  if (!shade) BROW_SHADE.set(fur, shade = `#${new THREE.Color(fur).multiplyScalar(.42).getHexString()}`);
  return shade;
}
const EYE = new THREE.SphereGeometry(.135, 18, 14);
const EYE_WHITE = new THREE.MeshStandardMaterial({ color: "#fdfdfb", roughness: .3 });
const SPARKLE = new THREE.MeshBasicMaterial({ color: "#ffffff" });
/** How far the outer corner of an almond eye sweeps up. */
const ALMOND_TILT = .3;
/** A four-pointed light for starry eyes. */
const STAR = new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: 8 }, (_, i) => {
  const reach = i % 2 ? .016 : .058, turn = i * Math.PI / 4;
  return new THREE.Vector2(Math.sin(turn) * reach, Math.cos(turn) * reach);
}))).rotateY(Math.PI / 2);
/** Three lashes at the outer corner, one geometry for each side, carried by the upper lid. */
const LASHES = [1, -1].map(side => {
  const lashes = [.62, .98, 1.34].map((turn, i) => new THREE.ConeGeometry(.017, .085 - i * .006, 5).translate(0, .034, 0).rotateZ(-1.05).rotateY(-turn * side).translate(Math.cos(turn) * .13, .004, Math.sin(turn) * .13 * side));
  const merged = mergeGeometries(lashes)!;
  lashes.forEach(lash => lash.dispose());
  return merged;
});
const LASH = new THREE.MeshStandardMaterial({ color: "#1d1719", roughness: .7 });
const glossMaterials = new Map<string, THREE.MeshStandardMaterial>();
function toyGloss(color: string) {
  let material = glossMaterials.get(color);
  if (!material) glossMaterials.set(color, material = new THREE.MeshStandardMaterial({ color, roughness: .16 }));
  return material;
}
type V3 = [number, number, number];
const ARM_DOWN = new THREE.Vector3(0, -1, 0), aim = new THREE.Vector3(), catchAt = new THREE.Vector3(), headAt = new THREE.Vector3(), lensWay = new THREE.Vector3(), diveWay = new THREE.Vector3();
/** Authored length of every arm that has been stretched, so it can spring back. */
const armLength = new WeakMap<THREE.Group, number>();
function relaxArm(arm: THREE.Group | null) {
  if (!arm) return;
  arm.rotation.y = 0;
  arm.scale.y = armLength.get(arm) ?? arm.scale.y;
}
/** Points a hanging arm from its shoulder at a place in the world, with the palm to one side of it. */
function reachFor(arm: THREE.Group | null, x: number, y: number, z: number, palm: number) {
  if (!arm?.parent) return;
  arm.parent.worldToLocal(aim.set(x, y, z)).sub(arm.position);
  aim.z += palm;
  if (!(aim.lengthSq() > .01)) return;
  // Plush arms give a little at full stretch, so stubby ones still get a hand to it.
  const length = armLength.get(arm) ?? arm.scale.y;
  armLength.set(arm, length);
  arm.scale.y = length * THREE.MathUtils.clamp(aim.length() / (1.05 * length), 1, 1.5);
  arm.quaternion.setFromUnitVectors(ARM_DOWN, aim.normalize());
}
function spreadShoulder(arm: THREE.Group | null, side: number, spread: number, rest: WeakMap<THREE.Group, number>) {
  if (!arm) return;
  let baseline = rest.get(arm);
  if (baseline == null) {
    baseline = arm.rotation.x;
    rest.set(arm, baseline);
  }
  // Store each actual bound node's authored transform, including hero assets and
  // late Suspense replacements. Reset on every frame so a cheer cannot stick.
  arm.rotation.x = baseline - side * spread;
}
function SoftShape({ at = [0, 0, 0], size, color, turn = 0, yaw = 0 }: { at?: V3; size: V3; color: string; turn?: number; yaw?: number }) {
  return <mesh position={at} scale={size} rotation={[0, yaw, turn]} geometry={TOY_SPHERE} material={toyMaterial(color, useContext(Coat).surface)} dispose={null} castShadow />;
}

function BatchedProcedural({ children, contract }: { children: ReactNode; contract: string }) {
  const scene = useThree(state => state.scene);
  const source = useRef<THREE.Group>(null);
  const registration = useRef<ProceduralAnimalBatchRegistration | null>(null);
  useLayoutEffect(() => {
    if (!source.current) return;
    const current = getProceduralAnimalBatch(scene, source.current).register(source.current);
    registration.current = current;
    return () => {
      registration.current = null;
      current.batch.unregister(current);
    };
  }, [scene, contract]);
  useLayoutEffect(() => {
    const current = registration.current;
    if (current) current.batch.setAppearance(current);
  });
  // Animal poses run at -1, then this priority-0 callback copies the same frame's
  // finished nested world transforms without taking over R3F's render loop.
  useFrame(() => {
    const current = registration.current;
    if (current) current.batch.sync(current);
  }, 0);
  return <group ref={source}>{children}</group>;
}

const trunkCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.43, -0.06, 0), new THREE.Vector3(0.63, -0.31, 0),
  new THREE.Vector3(0.67, -0.62, 0), new THREE.Vector3(0.84, -0.69, 0),
  new THREE.Vector3(0.94, -0.53, 0),
]);
const TRUNK = new THREE.TubeGeometry(trunkCurve, 18, 0.115, 10, false);
// A taper joins the broad root to a small curled tip. A constant-radius tube
// reads as a hose at match distance, even if the curve itself is correct.
const trunkPositions = TRUNK.getAttribute("position");
for (let ring = 0; ring <= 18; ring++) {
  const center = trunkCurve.getPointAt(ring / 18);
  const taper = (0.21 - ring / 18 * 0.10) / 0.115;
  for (let side = 0; side <= 10; side++) {
    const index = ring * 11 + side;
    trunkPositions.setXYZ(index,
      center.x + (trunkPositions.getX(index) - center.x) * taper,
      center.y + (trunkPositions.getY(index) - center.y) * taper,
      center.z + (trunkPositions.getZ(index) - center.z) * taper);
  }
}
TRUNK.computeVertexNormals();
// One smooth banana of a bill: deep at the face, tapering in plan and curving down to the tip.
const TOUCAN_BILL = new THREE.SphereGeometry(1, 22, 16);
const billPositions = TOUCAN_BILL.getAttribute("position");
const billColors = new Float32Array(billPositions.count * 3);
const billColor = new THREE.Color();
const billYellow = new THREE.Color("#ffc83c");
const billOrange = new THREE.Color("#eda129");
const billDark = new THREE.Color("#272728");
for (let i = 0; i < billPositions.count; i++) {
  const along = (billPositions.getX(i) + 1) / 2, taper = 1 - along ** 1.8 * .5;
  const x = along * .84 - .06, y = billPositions.getY(i) * .175 * taper - along ** 2 * .17 + .02;
  billPositions.setXYZ(i, x, y, billPositions.getZ(i) * .165 * taper);
  billColor.copy(billYellow).lerp(billOrange, THREE.MathUtils.smoothstep(-billPositions.getY(i) - along ** 2 * .17, .0, .1));
  billColor.lerp(billDark, THREE.MathUtils.smoothstep(along, .84, .9));
  billColor.toArray(billColors, i * 3);
}
TOUCAN_BILL.setAttribute("color", new THREE.BufferAttribute(billColors, 3));
TOUCAN_BILL.computeVertexNormals();
const BILL_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5 });

// Bird face markings follow the surface of the head rather than becoming white
// bulging cheek balls. Project a small ellipse onto the shared head ellipsoid.
function makeFacePatch(headScale: V3, centerZ: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= 8; ring++) {
    for (let segment = 0; segment <= 16; segment++) {
      const angle = segment / 16 * Math.PI * 2;
      const y = -0.075 + Math.sin(angle) * 0.345 * ring / 8;
      const side = Math.sign(centerZ);
      const z = side * Math.max(0.001, side * (centerZ + Math.cos(angle) * 0.22 * ring / 8));
      const x = headScale[0] * Math.sqrt(Math.max(0.001, 1 - (y / headScale[1]) ** 2 - (z / headScale[2]) ** 2)) + 0.008;
      positions.push(x, y, z);
      if (ring < 8 && segment < 16) {
        const i = ring * 17 + segment;
        indices.push(i, i + 1, i + 17, i + 1, i + 18, i + 17);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
const BIRD_PATCHES = {
  toucan: [-1, 1].map((side) => makeFacePatch([0.47, 0.53, 0.47], side * 0.185)),
  penguin: [-1, 1].map((side) => makeFacePatch([0.46, 0.49, 0.48], side * 0.185)),
};

function SpeciesEars({ anatomy: a, def }: { anatomy: AnimalAnatomy; def: AnimalDef }) {
  return <>{[-1, 1].map((side) => {
    if (a.kind === "capybara") return <group key={side} position={[-0.12, 0.47, side * 0.40]}>
      <SoftShape size={[0.12, 0.15, 0.13]} color={def.fur} />
      <SoftShape at={[0.09, 0.015, 0]} size={[0.035, 0.087, 0.074]} color="#765039" />
    </group>;
    if (a.kind === "fox") return <group key={side} position={[-0.04, 0.57, side * 0.33]} rotation={[side * 0.15, 0, -0.10]} scale={foxEarScale(def)}>
      <mesh castShadow><coneGeometry args={[0.25, 0.64, 4]} /><meshStandardMaterial color={def.fur} roughness={PELT} /></mesh>
      <mesh position={[0.12, 0.015, 0]}><coneGeometry args={[0.14, 0.43, 4]} /><meshStandardMaterial color={def.accent} roughness={PELT} /></mesh>
    </group>;
    if (a.kind === "elephant") return <group key={side} position={[-0.13, 0.06, side * 0.65]}>
      <SoftShape size={[0.17, 0.53, 0.39]} color={def.fur} />
      <SoftShape at={[0.14, -0.015, side * 0.02]} size={[0.048, 0.41, 0.29]} color={def.accent} />
    </group>;
    return null;
  })}</>;
}

function SpeciesFace({ anatomy: a, def }: { anatomy: AnimalAnatomy; def: AnimalDef }) {
  if (a.kind === "capybara") return <>
    <SoftShape at={[0.42, -0.16, 0]} size={[0.50, 0.30, 0.46]} color={def.fur} />
    <SoftShape at={[0.82, -0.14, 0]} size={[0.14, 0.20, 0.35]} color="#795137" />
    {[-1, 1].map((side) => <SoftShape key={side} at={[0.92, -0.06, side * 0.22]} size={[0.035, 0.035, 0.062]} color="#38291f" />)}
    <CheerMouth jaw={def.accent} at={[.93, -.25, 0]} />
    <mesh position={[0.944, -0.23, 0]} rotation={[0, Math.PI / 2, Math.PI]}><torusGeometry args={[0.10, 0.013, 5, 12, Math.PI]} /><meshStandardMaterial color="#503524" /></mesh>
  </>;
  if (a.kind === "fox") return <>
    {[-1, 1].map((side) => <SoftShape key={side} at={[0.29, -0.20, side * 0.30]} size={[0.24, 0.18, 0.28]} color={def.accent} turn={-0.16} />)}
    <SoftShape at={[0.51, -0.18, 0]} size={[0.34, 0.19, 0.24]} color={def.accent} turn={-0.11} />
    <SoftShape at={[0.56, -0.08, 0]} size={[0.30, 0.14, 0.20]} color={def.fur} turn={-0.14} />
    <SoftShape at={[0.82, -0.11, 0]} size={[0.09, 0.07, 0.095]} color={DARK} />
    <CheerMouth jaw={def.accent} at={[.80, -.27, 0]} scale={[.9, .9, .9]} />
    <mesh position={[0.815, -0.24, 0]} rotation={[0, Math.PI / 2, Math.PI]}><torusGeometry args={[0.095, 0.016, 5, 12, Math.PI]} /><meshStandardMaterial color="#614936" /></mesh>
  </>;
  if (a.kind === "toucan") return <>
    {BIRD_PATCHES.toucan.map((geometry, i) => <mesh key={i} geometry={geometry} material={toyMaterial(def.accent, FEATHER)} dispose={null} />)}
    <mesh position={[0.36, -0.04, 0]} scale={[1.04, 1.34, 1.12]} geometry={TOUCAN_BILL} material={BILL_MATERIAL} dispose={null} castShadow />
  </>;
  if (a.kind === "elephant") return <>
    <SoftShape at={[0.42, -0.11, 0]} size={[0.24, 0.25, 0.24]} color={def.fur} />
    <mesh geometry={TRUNK} material={toyMaterial(def.fur, HIDE)} dispose={null} castShadow />
    <SoftShape at={[0.942, -0.527, 0]} size={[0.112, 0.055, 0.112]} color="#5f6972" turn={-0.5} />
  </>;
  return <>
    {BIRD_PATCHES.penguin.map((geometry, i) => <mesh key={i} geometry={geometry} material={toyMaterial(def.accent, FEATHER)} dispose={null} />)}
    <SoftShape at={[0.54, -0.13, 0]} size={[0.21, 0.105, 0.155]} color="#f5b62a" />
    <SoftShape at={[0.57, -0.18, 0]} size={[0.15, 0.025, 0.125]} color="#db8724" />
  </>;
}

function SpeciesTail({ anatomy: a, def }: { anatomy: AnimalAnatomy; def: AnimalDef }) {
  if (a.kind === "capybara") return null;
  if (a.kind === "fox") return <group position={[-0.36, 0.18, 0]} rotation={[0, -0.35, 0.4]}>
    <SoftShape at={[-0.37, 0.13, 0]} size={[0.57, 0.26, 0.28]} color={def.fur} turn={-0.50} />
    <SoftShape at={[-0.78, 0.38, 0]} size={[0.24, 0.19, 0.20]} color={def.accent} turn={-0.60} />
  </group>;
  if (a.kind === "elephant") return <group position={[-0.50, 0.2, 0]}>
    <SoftShape at={[-0.12, -0.13, 0]} size={[0.055, 0.27, 0.055]} color={def.fur} turn={-0.55} />
    <SoftShape at={[-0.23, -0.33, 0]} size={[0.08, 0.105, 0.08]} color="#687078" />
  </group>;
  return <SoftShape at={[-0.44, 0.18, 0]} size={[0.26, 0.13, 0.22]} color={def.fur} turn={-0.35} />;
}

// Jersey-number textures (canvas-drawn, cached per number). Avoids troika <Text>,
// which crashes the WebGL context on software GL.
const numTexCache = new Map<number, THREE.CanvasTexture>();
function numberTexture(n: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  let t = numTexCache.get(n);
  if (!t) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d");
    if (!g) return null;
    g.clearRect(0, 0, 128, 128);
    g.font = "900 92px system-ui, -apple-system, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 18;
    g.lineJoin = "round";
    g.strokeStyle = "#141d33"; // a solid outline keeps it readable across white and patterned kits
    g.strokeText(String(n), 64, 70);
    g.fillStyle = "#ffffff";
    g.fillText(String(n), 64, 70);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    numTexCache.set(n, t);
  }
  return t;
}

const BUILD: Record<Build, { scale: number; tx: number; tz: number }> = {
  normal: { scale: 1.0, tx: 0.64, tz: 0.92 },
  stocky: { scale: 0.97, tx: 0.78, tz: 1.06 },
  lean: { scale: 1.06, tx: 0.54, tz: 0.82 },
  tiny: { scale: 0.8, tx: 0.6, tz: 0.86 },
  tall: { scale: 1.16, tx: 0.58, tz: 0.82 },
};

/** Foxes wear dark gloves; the white one would look as if it had borrowed them. */
const foxGlove = (def: AnimalDef) => def.name === "Arctic Fox" ? def.accent : "#5b4235";
/** Families whose cheeks and crown carry loose fur. */
const FLUFFY = new Set(["feline", "fox", "canine", "dog", "small-carnivore", "rodent", "primate", "bear", "marsupial", "woolly-ungulate"]);

export interface AnimalProps {
  /** Authorized HUD-hidden scene presentation; no simulation change. */
  hideLabels?: boolean;
  id: number;
  def: AnimalDef;
  kit: Kit;
  isMe: boolean;
  /** Shown above other people's athletes; computer players stay unlabelled. */
  name?: string;
  /** Snapshot key when it is not a rostered player (the referee). */
  entity?: string;
  /** Standing for a picture: looks at the camera and ignores the ball. */
  posed?: boolean;
  /** Reaction to a goal: 1 celebrates, -1 despairs. */
  mood?: -1 | 0 | 1;
  /** Has the goal close-up, so keeps facing the camera. */
  isScorer?: boolean;
  /** Lifts the trophy on the winners' step at full time. */
  hoist?: boolean;
  chat?: boolean;
  emote?: number;
  downedUntilMs?: number;
  slideUntilMs?: number;
  yellow?: number;
  red?: boolean;
  num?: number; // jersey number (slot + 1)
  model?: "procedural" | "hero"; // explicit hero preview until art approval
  onModelStatus?: AnimalModelReporter;
  actionKind?: AnimalActionKind;
  /** Server timestamp of confirmed ball contact, never a cooldown or input attempt. */
  actionContactAtMs?: number;
  /** Development art-lab only: freeze contact age and ambient motion for capture. */
  actionPreviewAgeMs?: number;
  /** Development art-lab sampling of the existing animation equations. */
  animationPreviewTimeMs?: number;
  animationPreviewSpeed?: number;
  animationPreviewAppendagesOnly?: boolean;
}

/** Inner-brow tilt in pictures: relaxed, fierce, cheeky, keen and one raised brow. */
const POSED_BROW = [0, -.36, 0, -.08, -.2] as const;

/** Sent off or still flat on the grass. */
const hurtNow = (red: boolean, downedUntilMs: number) => red || serverNowMs() < downedUntilMs;

function bend(left: RefObject<THREE.Group | null>, right: RefObject<THREE.Group | null>, l: number, r: number) {
  if (left.current) left.current.rotation.z = l;
  if (right.current) right.current.rotation.z = r;
}

// Memoized: props are referentially stable (defs/kits are module constants), so a
// roster meta change re-renders only the affected player — matters at 22 animals.
export const Animal = memo(function Animal({
  id,
  hideLabels,
  def,
  kit,
  isMe,
  name,
  entity = `p:${id}`,
  posed = false,
  mood = 0,
  isScorer = false, hoist = false,
  chat,
  emote,
  downedUntilMs = 0,
  slideUntilMs: lungeUntilMs = 0,
  yellow = 0,
  red = false,
  num,
  model = "procedural",
  onModelStatus,
  actionKind,
  actionContactAtMs,
  actionPreviewAgeMs,
  animationPreviewTimeMs,
  animationPreviewSpeed = 0,
  animationPreviewAppendagesOnly = false,
}: AnimalProps) {
  useCommitProbe(`Animal:${id}`);
  const anatomy = resolveAnimalAnatomy(def);
  const identityDetails = speciesIdentity(def);
  const plush = resolvePlushProfile(def);
  const coat = resolveCoatMarkings(def);
  const eyeBulges = plush.features.includes("eye-bulges");
  const eyeSpacing = anatomy?.eyeSpacing ?? plush.eyeSpacing ?? .2;
  const eyeY = anatomy?.eyeY ?? plush.eyeY ?? .14;
  const plushEyeX = plush.eyeX ?? plushHeadSurfaceX(plush.headShape, eyeY, eyeSpacing);
  const browHalfSpan = anatomy ? .105 : plushBrowHalfSpan(plush.headShape);
  const initialBrowY = anatomy ? anatomy.eyeY + .195 : plushBrowY(eyeY, false, eyeBulges, plush.headShape, eyeSpacing);
  const initialBrowX = anatomy ? anatomy.eyeX - .02 : plushBrowX(initialBrowY, eyeSpacing, eyeBulges, plush.headShape, eyeY);
  const physique = resolvePhysique(def, plush);
  const snout = snoutShape(def.name, plush);
  const temperament = resolveTemperament(def, plush);
  const birdFace = resolveBirdFaceProfile(def);
  const covering = coveringFor(anatomy?.kind ?? plush.family);
  const coatInfo = coatOf(def, covering);
  const skull = skullForm(def.name, plush), skullLobes = anatomy ? undefined : skullGeometry(skull);
  const headScale = (anatomy ? [1, 1, 1] : plush.headScale.map((value, axis) => value * skull.scale[axis])).map(value => value * HEAD_CHARM * physique.head) as V3;
  const base = { ...BUILD[def.build], scale: physique.scale * BUILD[def.build].scale * (identityDetails.scale ?? 1) * ATHLETE_SCALE };
  const b = anatomy ? { ...base, tx: anatomy.depth * (physique.depth + 1) / 2, tz: anatomy.width * (physique.width + 1) / 2 }
    : { ...base, tx: base.tx * plush.bodyScale[0] * physique.depth, tz: base.tz * plush.bodyScale[1] * physique.width };
  const hipHeight = (anatomy?.hipHeight ?? (def.build === "tall" ? .8 : .74)) * physique.hip;
  const knee = hipHeight * .46, trunk = physique.trunk, { torso } = physique, chest = torso[2];
  // Chest prints sit 40% of the way round to the side, where the shirt has already curved back 5%.
  const badgeX = b.tx * chest[0] * .5 * .95 + .035 + chest[2];
  // Closed, smiling eyes need to show on black faces too.
  const smileColor = def.name === "Panda" || new THREE.Color(def.fur).getHSL({ h: 0, s: 0, l: 0 }).l < .14 ? "#f6ead2" : "#17141b";
  // The jaw rests on the collar, or on a bare neck for long-necked species.
  const reach = 1.1 * trunk + physique.neck + ((anatomy?.headHeight ?? 1.42) - 1.03) * physique.head;
  const bareNeck = physique.neck > .1 || plush.headShape === "crocodilian";
  // Shallow heads (fish, lizards, weasels) would hover over the collar, so they come down until the chin is tucked in.
  const headY = anatomy || bareNeck ? reach : Math.min(reach, 1.05 * trunk - plushHeadFloor(plush.headShape) * headScale[1] - .07);
  // Labels float clear of a coat of spines.
  const quillRise = identityDetails.head === "long-quills" ? .42 : identityDetails.body === "short-quills" || identityDetails.body === "echidna-spines" ? .16 : 0;
  const pattern = kitPattern(kit);
  const legColor = physique.birdLegs ? "#f0902e" : coat.forearmColor ?? def.fur;
  const fluffy = !anatomy && plush.headShape === "rounded" && FLUFFY.has(plush.family);
  const limb = anatomy?.limb ?? plush.limb;
  // Floating DOM labels (flag/emote/card) only during a match — they'd otherwise show
  // sharp over the blurred lobby as "random flags everywhere".
  const matchPhase = useGameStore((s) => s.phase);
  const hideProofLabels = useMemo(() => hideLabels ?? (typeof window !== "undefined" && configuredDeveloperView(window.location.href).hideHud), [hideLabels]);
  const labels = matchPhase !== 0 && !hideProofLabels;

  const root = useRef<THREE.Group>(null);
  const momentum = useRef({ x: 0, z: 0, surge: 0, bank: 0 });
  const rig = useRef<THREE.Group>(null);
  const upper = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const kneeL = useRef<THREE.Group>(null);
  const kneeR = useRef<THREE.Group>(null);
  const elbowL = useRef<THREE.Group>(null);
  const elbowR = useRef<THREE.Group>(null);
  const lids = useRef<(THREE.Group | null)[]>([]);
  const mouth = useRef<THREE.Object3D | null | undefined>(undefined);
  const eyes = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const ears = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const prize = useRef<THREE.Group>(null);
  const stars = useRef<THREE.Group>(null);
  const flight = useRef({ heading: 0, dx: 0, dz: 0 });
  const badge = useRef<THREE.Mesh>(null);
  const plate = useRef<THREE.Mesh>(null);
  const eyeballs = useRef<(THREE.Group | null)[]>([]);
  const happyEyes = useRef<(THREE.Mesh | null)[]>([]);
  const pupils = useRef<(THREE.Group | null)[]>([]);
  const brows = useRef<(THREE.Group | null)[]>([]);
  const prev = useRef({ x: 0, z: 0, speed: 0, initialized: false });
  /** How far a cheering body has turned to the camera, followed the short way round so it never whips across. */
  const celebrateTurn = useRef(0);
  /** When this cheer began, so the scorer's party piece starts from its first beat. */
  const cheer = useRef({ from: 0, mood: 0, lifting: false });
  const verdict = useRef({ atMs: NaN, side: 0 });
  const huddle = useRef({ on: false, x: 0, z: 0, facing: 0, spot: { x: 0, z: 0 } });
  useEffect(() => () => { stagedAt.delete(entity); offstage.delete(entity); }, [entity]);
  const routine = useRef(createCelebrationRoutine());
  const actionPose = useRef(createAnimalActionPose());
  const celebrationPose = useRef(createAnimalCelebrationPose());
  const shoulderRest = useMemo(() => new WeakMap<THREE.Group, number>(), []);
  const poseRefs = useMemo(() => ({ upper, head, legL, legR, armL, armR, eyes, ears, tail, pupils, brows }), []);
  const heroReady = useCallback(() => onModelStatus?.(id, "hero"), [id, onModelStatus]);

  const blend = useRef<ReturnType<typeof createPoseBlend> | null>(null);
  const stride = useRef(0);
  /** Where the eyes are heading, kept apart from the head itself: poses add to the head, and must never feed back into this. */
  const look = useRef(0);

  // Writes the pose this moment calls for and says what kind it was.
  const animate = (state: RootState, dt: number): PoseKind | null => {
    const sampled = sampleEntity(entity);
    if (!sampled || !root.current) return null;
    // While play is frozen after a goal, team-mates run in to the scorer. The server's positions are
    // untouched and take over again the moment the match restarts.
    const run = huddle.current;
    let pose = sampled;
    const lifting = hoist && goalStage.on && goalStage.final;
    if (lifting) {
      run.on = false; run.x = goalStage.x; run.z = goalStage.z; run.facing = 0;
      stagedAt.set(entity, run);
      pose = { ...sampled, x: run.x, z: run.z, facing: 0 };
    } else if (mood > 0 && !isScorer && goalStage.on && !posed && (goalStage.final || Math.hypot(goalStage.x - sampled.x, goalStage.z - sampled.z) < 38)) {
      if (!run.on) {
        run.on = true; run.x = sampled.x; run.z = sampled.z; run.facing = sampled.facing;
        // The trophy shot opens on a cut, with the squad already closing in on the step.
        if (goalStage.final) { const spot = huddleSpot(num ?? id, run, run.spot); run.x = spot.x - Math.sin(goalStage.yaw) * 5; run.z = spot.z - Math.cos(goalStage.yaw) * 5; }
      }
      const spot = huddleSpot(num ?? id, run, run.spot), gapX = spot.x - run.x, gapZ = spot.z - run.z, gap = Math.hypot(gapX, gapZ), step = Math.min(gap, (goalStage.final ? 16 : 26) * dt);
      if (gap > .15) { run.x += gapX / gap * step; run.z += gapZ / gap * step; 
        // Racing round behind the scorer they still show the lens a face: a sideways gallop, never a row of backs.
        const lens = Math.PI / 2 - goalStage.yaw, away = Math.atan2(gapZ, gapX) - lens, off = Math.atan2(Math.sin(away), Math.cos(away));
        const wanted = lens + (goalStage.final ? off : THREE.MathUtils.clamp(off, -1.15, 1.15)) - run.facing;
        run.facing += Math.atan2(Math.sin(wanted), Math.cos(wanted)) * Math.min(1, dt * 14);
      }
      stagedAt.set(entity, run);
      pose = { ...sampled, x: run.x, z: run.z, facing: run.facing };
    } else if (matchPhase === 4 && !posed && !hurtNow(red, downedUntilMs)) {
      // The break: everyone turns and strolls towards the tunnel, each at their own pace.
      if (!run.on) { run.on = true; run.x = sampled.x; run.z = sampled.z; run.facing = sampled.facing; }
      const gapX = (id % 5 - 2) * 1.6 - run.x, gapZ = -44 - run.z, gap = Math.hypot(gapX, gapZ), step = Math.hypot(run.x - sampled.x, run.z - sampled.z) < 17 ? Math.min(gap, (3.1 + id % 4 * .45) * dt) : 0;
      if (gap > .15) { run.x += gapX / gap * step; run.z += gapZ / gap * step; }
      // Once there, stand still: there is no way left to face.
      const turn = gap > .15 ? Math.atan2(gapZ, gapX) - run.facing : 0;
      run.facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
      stagedAt.set(entity, run);
      pose = { ...sampled, x: run.x, z: run.z, facing: run.facing };
    } else if (run.on || stagedAt.has(entity)) { run.on = false; stagedAt.delete(entity); }
    // Bystanders pressed against the goal close-up's lens step out of the picture, beaten rivals
    // from a little further away so the shot belongs to the scoring side.
    root.current.visible = entity === "ref" ? !goalStage.on : isScorer || mood === 0 || Math.hypot(state.camera.position.x - pose.x, state.camera.position.z - pose.z) > lensClearance.current * (mood < 0 ? 1.8 : 1)
      && !(mood < 0 && goalStage.on && lensClearance.current > 6 && Math.hypot(goalStage.x - pose.x, goalStage.z - pose.z) < 12);
    if (root.current.visible) offstage.delete(entity); else offstage.add(entity);
    // A chest badge is a few pixels wide in play, so only close shots pay for it.
    if (badge.current) badge.current.visible = furView.distance < 34;
    // The shirt number is printed separately, so it steps aside with a ghosted body.
    if (plate.current) plate.current.visible = ghost.who !== entity;
    root.current.position.x = pose.x;
    root.current.position.z = pose.z;
    root.current.position.y = lifting ? PODIUM_HEIGHT : 0;
    root.current.rotation.y = -pose.facing;

    const dx = prev.current.initialized ? pose.x - prev.current.x : 0;
    const dz = prev.current.initialized ? pose.z - prev.current.z : 0;
    prev.current.initialized = true;
    const inst = Math.hypot(dx, dz) / Math.max(dt, 0.001);
    // Same settling time on a slow phone as on a fast screen.
    prev.current.speed += (inst - prev.current.speed) * (1 - Math.exp(-13 * dt));
    prev.current.x = pose.x;
    prev.current.z = pose.z;
    const motionPreview = process.env.NODE_ENV !== "production" && Number.isFinite(animationPreviewTimeMs) && animationPreviewTimeMs! >= 0;
    const speed = motionPreview && Number.isFinite(animationPreviewSpeed)
      ? THREE.MathUtils.clamp(animationPreviewSpeed, 0, 18) : prev.current.speed;
    // The server freezes play after a goal, so leftover smoothed speed is not running.
    const moving = speed > 0.6 && (mood === 0 || run.on);

    // The server turns and stops athletes on the spot; the body lags behind and leans into it like real weight.
    const weight = momentum.current, settle = 1 - Math.exp(-6 * dt), frame = Math.max(dt, .001);
    const pushX = dx / frame - weight.x, pushZ = dz / frame - weight.z;
    if (inst < 60) { weight.x += pushX * settle; weight.z += pushZ * settle; }
    const cosF = Math.cos(pose.facing), sinF = Math.sin(pose.facing), swayed = posed || mood !== 0 || inst >= 60 ? 0 : 1;
    weight.surge = THREE.MathUtils.damp(weight.surge, swayed * THREE.MathUtils.clamp((pushX * cosF + pushZ * sinF) * .03, -.36, .15), 14, dt);
    weight.bank = THREE.MathUtils.damp(weight.bank, swayed * THREE.MathUtils.clamp((pushZ * cosF - pushX * sinF) * .034, -.46, .46), 14, dt);

    const preview = process.env.NODE_ENV !== "production" && Number.isFinite(actionPreviewAgeMs);
    const appendageTime = motionPreview ? animationPreviewTimeMs! / 1000 : preview ? 0 : state.clock.elapsedTime;
    // Isolation changes only which time is sampled. Ear/tail equations, pivots
    // and amplitudes remain the production ones; no alternate preview rig exists.
    const t = motionPreview && animationPreviewAppendagesOnly ? 0 : appendageTime;
    // A replay shows the moment it is replaying, down to who was sliding or flat on the grass.
    const latest = shownSnapshot(entity), again = replay.on && !posed ? latest : undefined;
    const now = again ? renderTimeMs() : serverNowMs();
    const slideUntilMs = again ? again.slideUntilMs ?? 0 : lungeUntilMs;
    const hurt = red || now < (again ? again.downedUntilMs ?? 0 : downedUntilMs);
    // Match the 90 ms delayed entity/ball poses. Packets arriving after contact
    // start at their actual recovery age instead of inventing another windup.
    // Contact metadata travels in the imperative snapshots, keeping per-action updates
    // out of the React roster. Explicit props are reserved for controlled art previews.
    const contactAt = actionContactAtMs ?? latest?.actionContactAtMs ?? 0;
    const contactKind = actionKind ?? latest?.actionKind;
    const age = preview ? actionPreviewAgeMs! : contactAt > 0 && Number.isFinite(contactAt) ? renderTimeMs() - contactAt : NaN;
    const action = actionPose.current;
    const acting = writeAnimalActionPose(contactKind, age, action);
    const celebration = celebrationPose.current;
    const celebrating = writeAnimalCelebrationPose(mood > 0 ? 3 : emote ?? 0, hurt, now < slideUntilMs, acting, t, speed, limb === "wing" || limb === "flipper", celebration);
    relaxArm(armL.current);
    relaxArm(armR.current);
    spreadShoulder(armL.current, 1, celebration.shoulderOutX, shoulderRest);
    spreadShoulder(armR.current, -1, celebration.shoulderOutX, shoulderRest);
    const ball = posed ? null : sampleEntity("ball");
    // Face attention follows the ball in the player's local frame; no store writes,
    // React setters or geometry allocations occur in this animation path.
    const ballX = ball ? ball.x - pose.x : 0;
    const ballZ = ball ? ball.z - pose.z : 0;
    const localX = Math.cos(pose.facing) * ballX + Math.sin(pose.facing) * ballZ;
    const localZ = -Math.sin(pose.facing) * ballX + Math.cos(pose.facing) * ballZ;
    // Keep attention continuous when the ball passes directly behind the player:
    // atan2(z, negative x) would otherwise flip between -PI and +PI.
    const gaze = ball && !hurt && mood === 0 ? THREE.MathUtils.clamp(Math.atan2(localZ, Math.max(0.6, localX)), -0.45, 0.45) : 0;
    if (head.current) {
      // Turn first, tip second: a glance swings round the vertical, not round a spine leaning into a sprint.
      head.current.rotation.order = "ZYX";
      // Between touches athletes glance towards the main camera, so play shows faces rather than the backs of heads.
      const lens = Math.atan2(state.camera.position.z - pose.z, state.camera.position.x - pose.x) - pose.facing, toLens = Math.atan2(Math.sin(lens), Math.cos(lens));
      // A cheer on the spot already turns the whole body that way.
      const glance = posed || mood !== 0 || hurt || celebrating && !moving ? 0 : THREE.MathUtils.clamp(toLens, -1.05, 1.05) * (1 - THREE.MathUtils.smoothstep(Math.abs(toLens), 1.9, 2.9)) * .95;
      const attention = -THREE.MathUtils.clamp(gaze * .3 + glance, -1.05, 1.05) * (acting && !hurt && now >= slideUntilMs ? 1 - .3 * action.weight : 1);
      look.current = preview || motionPreview ? attention : THREE.MathUtils.damp(look.current, attention, 9, dt);
      // Faces have to read from the gantry, so heads grow a little in open play and settle for close-ups.
      const charm = posed || mood !== 0 || furView.distance < 30 ? 1 : 1.12;
      head.current.scale.set(headScale[0] * charm, headScale[1] * charm, headScale[2] * charm);
      // All three angles, every frame, so nothing a pose did to the neck can outlive it.
      head.current.rotation.set(0, look.current, hurt ? -0.08 : Math.sin(t * 1.6 + id) * 0.025);
    }
    if (ears.current) ears.current.rotation.x = Math.sin(appendageTime * 3 + id * 1.3) * (moving ? 0.035 : 0.015);
    if (tail.current) tail.current.rotation.y = Math.sin(appendageTime * (moving ? 9 : 2.5) + id) * (moving ? 0.18 : 0.09);
    const ballNear = ball ? Math.hypot(ballX, ballZ) < 13 : false;
    const dizzy = hurt && !red, keeper = num === 1 && !posed && mood === 0 && !hurt;
    // A keeper with the ball coming at them is all eyes; anyone sprinting for it grits and glares.
    const alarmed = keeper && !!ball && (now < slideUntilMs || Math.hypot(ballX, ballZ) < 17);
    // A save lands on everyone close by: the attack cannot believe it, the defence roars.
    let gasp = 0;
    if (strike.gloves && !posed && mood === 0 && !hurt && !acting && num !== 1 && now >= slideUntilMs && Math.hypot(strike.x - pose.x, strike.z - pose.z) < 20) {
      gasp = saveMood(renderTimeMs() - strike.atMs, id);
      if (gasp > 0 && verdict.current.atMs !== strike.atMs) {
        const team = useGameStore.getState().roster.find(player => `p:${player.id}` === entity)?.team;
        verdict.current.atMs = strike.atMs; verdict.current.side = team === undefined ? 0 : team === strike.team ? 1 : -1;
      }
    }
    const denied = gasp > .4 && verdict.current.side < 0, relieved = gasp > .4 && verdict.current.side > 0;
    const chasing = !posed && mood === 0 && !hurt && !alarmed && !denied && !relieved && ballNear && speed > 8.5;
    for (let i = 0; i < 2; i++) {
      const pupil = pupils.current[i];
      if (pupil) {
        // Seeing stars: both eyes roll round after a knock.
        pupil.position.z = dizzy ? Math.cos(t * 8) * .05 : gaze * 0.045;
        // Fright shrinks the pupils to pinpoints.
        pupil.scale.setScalar(alarmed ? .74 : 1);
        pupil.position.y = dizzy ? Math.sin(t * 8) * .05 : hurt ? -0.03 : celebrating ? 0.018 : -0.005;
      }
      const brow = brows.current[i];
      if (brow) {
        // Brow order is -Z then +Z. Angry must lower the inner ends toward
        // the nose; the opposite signs lift them into a worried expression.
        const authoredTilt = brow.userData.fluffaBrowNeutralRotationX;
        const authoredY = brow.userData.fluffaBrowNeutralY;
        const tilt = celebrating || relieved ? 0 : (i === 0 ? -1 : 1) * (emote === 4 || acting ? -.52 : alarmed || denied ? .5 : chasing ? [-.55, -.38, -.46][id % 3] : hurt || mood < 0 ? .42 : (posed ? POSED_BROW[id % 5] * (id % 5 === 4 && i === 0 ? -1 : 1) : ballX * ballX + ballZ * ballZ < 169 && ball ? Math.min(-.13, temperament.brow) : temperament.brow));
        brow.rotation.x = (Number.isFinite(authoredTilt) ? authoredTilt : 0) + tilt;
        brow.position.y = anatomy ? (Number.isFinite(authoredY) ? authoredY : anatomy.eyeY + .195) + (celebrating ? .035 : 0)
          : plushBrowY(eyeY, celebrating, eyeBulges, plush.headShape, Math.abs(brow.position.z));
        if (!anatomy) brow.position.x = plushBrowX(brow.position.y, brow.position.z, eyeBulges, plush.headShape, eyeY);
        if (!anatomy) brow.rotation.y = plushHeadSurfaceYaw(plush.headShape, eyeY, brow.position.z);
        // Scowls press down on the eyes, fright lifts clear of them. In play brows are drawn bolder, for the back row.
        // Seated on the skull first, because the surface lookup rejects heights beyond the brow line.
        brow.position.y += alarmed || denied ? .05 : (acting || chasing) && !hurt ? -.045 : 0;
        brow.scale.setScalar(posed || mood !== 0 || furView.distance < 30 ? 1 : 1.28);
      }
    }

    // Lids carry the expression: relaxed, focused, joyful or dismayed, plus staggered blinks.
    const determined = !posed && mood === 0 && ballNear, sprinting = !posed && moving && speed > 8.5;
    const joyful = celebrating || mood > 0 || relieved, smiling = posed && id % 5 !== 1, gloomy = mood < 0 || hurt, effort = acting || emote === 4;
    const blink = (t + id * 1.37) % 4.2 < 0.13;
    const upper0 = blink && !dizzy && !alarmed ? -.75 : dizzy || alarmed || denied ? 1.12 : gloomy ? .30 : effort ? .30 : joyful ? 1.12 : posed ? (id % 5 === 1 ? .46 : Math.max(temperament.shape === "sleepy" ? .42 : .7, temperament.lid)) : chasing ? Math.min(.34, temperament.lid) : determined ? Math.min(.55, temperament.lid) : temperament.lid;
    // An upswept eye still droops at the corners when its owner is sad.
    const almond = temperament.shape === "almond" ? ALMOND_TILT : 0;
    const lower0 = blink ? -.35 : joyful && !gloomy ? .92 : 1.35;
    for (let i = 0; i < 4; i++) {
      const lid = lids.current[i];
      if (!lid) continue;
      lid.rotation.z = i < 2 ? upper0 : -lower0;
      // The upper lids slant with the brows: down to the nose in a glare, down to the cheeks in dismay.
      lid.rotation.x = i < 2 && !blink ? (i === 0 ? -1 : 1) * (effort && !hurt ? .42 : chasing ? .36 : gloomy ? -.4 - almond : 0) : 0;
      // The eye sits proud of its lid, so it draws back while the lid is shut.
      if (i < 2 && upper0 < 0) pupils.current[i]?.scale.setScalar(.001);
    }
    // Laughter comes in waves: eyes squeezed shut, then a beaming look at the crowd, never all at once.
    const squeezed = joyful && !gloomy && !effort && !moving && Math.sin(t * 1.3 + id * 2.4) > (isScorer ? -.7 : -.1);
    for (let i = 0; i < 2; i++) {
      // One in five winks for the photograph.
      const shut = squeezed || (posed && !joyful && id % 5 === 2 && i === 1);
      eyeballs.current[i]?.scale.setScalar(shut ? .001 : alarmed || dizzy || denied ? 1.14 : 1);
      happyEyes.current[i]?.scale.setScalar(shut ? 1 : .001);
    }
    if (mouth.current === undefined && head.current) mouth.current = head.current.getObjectByName("cheer-mouth") ?? null;
    if (mouth.current) {
      const open = joyful && !gloomy ? 1.3 + .14 * Math.sin(t * 9 + id) : smiling ? .62 : acting ? 1.05 : alarmed || denied ? 1.12 : dizzy ? .9 : gloomy || posed ? .001
        // In the thick of it some pant, some grin and one in three bites its lip.
        : sprinting ? .78 + .16 * Math.sin(t * 8 + id) : id % 3 === 0 ? .001 : determined ? .72 + .12 * Math.sin(t * 5 + id) : .5;
      const wide = THREE.MathUtils.damp(mouth.current.scale.x, open, preview || motionPreview ? 999 : 14, dt);
      // A cheer drops the jaw further than it widens the grin.
      mouth.current.scale.set(wide, wide * (1 + .4 * THREE.MathUtils.smoothstep(wide, .7, 1.2)), wide);
    }

    if (rig.current && !hurt) { rig.current.position.x = 0; rig.current.position.z = 0; if (tail.current) tail.current.rotation.z = 0; }
    if (stars.current) { stars.current.visible = hurt && !red; stars.current.rotation.y = t * 4.2; }
    // Knocked down (or sent off) → sprawled on the deck, no running.
    if (hurt) {
      if (rig.current) {
        // Flat on the back like a tipped-over toy, boots pedalling at the sky.
        rig.current.rotation.set(.12, 0, 1.38 + Math.sin(t * 3 + id) * .04);
        if (head.current) { head.current.rotation.z = -.35; head.current.rotation.y = Math.sin(t * 2.4 + id) * .3; }
        // Slid along so the body, not the boots, lies on its own shadow.
        rig.current.position.set((hipHeight + headY) * b.scale * .5, .32 * b.scale * b.tx / .64, 0);
        // The tail flops out sideways from the hip instead of propping the body up.
        if (tail.current) tail.current.rotation.set(0, 1.3, 0);
        rig.current.scale.setScalar(b.scale);
      }
      const pedal = red ? 0 : Math.sin(t * 7 + id);
      if (legL.current) legL.current.rotation.z = 1.05 + pedal * .4;
      if (legR.current) legR.current.rotation.z = 1.05 - pedal * .4;
      spreadShoulder(armL.current, 1, 1.25, shoulderRest);
      spreadShoulder(armR.current, -1, 1.25, shoulderRest);
      if (armL.current) armL.current.rotation.z = -.1;
      if (armR.current) armR.current.rotation.z = -.1;
      if (upper.current) upper.current.rotation.z = 0;
      bend(kneeL, kneeR, -.9 + pedal * .4, -.9 - pedal * .4);
      bend(elbowL, elbowR, .4, .4);
      return "down";
    }
    // Slide tackle → commit to the deck: body laid out near-horizontal along the
    // direction of travel (forward = local +X), legs stretched out ahead, sliding.
    if (now < slideUntilMs && num === 1) {
      // Keepers go hands first. The direction settles on the opening strides, so it never jitters mid-air.
      const travel = flight.current, sin = Math.sin(pose.facing), cos = Math.cos(pose.facing);
      travel.dx = travel.dx * .8 + dx; travel.dz = travel.dz * .8 + dz;
      if (Math.hypot(travel.dx, travel.dz) > .05) travel.heading = Math.atan2(-travel.dx * sin + travel.dz * cos, travel.dx * cos + travel.dz * sin);
      if (rig.current) {
        writeKeeperDive(THREE.MathUtils.clamp(travel.heading * .74, -.6, .6), (slideUntilMs - now) / 420, hipHeight * b.scale, rig.current.quaternion, rig.current.position,
          Math.atan2(-(state.camera.position.x - pose.x) * sin + (state.camera.position.z - pose.z) * cos, (state.camera.position.x - pose.x) * cos + (state.camera.position.z - pose.z) * sin));
        rig.current.scale.setScalar(b.scale);
      }
      // Eyes on the gloves: chin up along the dive, never face down in the grass.
      if (head.current) head.current.rotation.set(0, 0, .9);
      const reach = limb === "wing" || limb === "flipper" ? 1.9 : 2.75;
      spreadShoulder(armL.current, 1, reach, shoulderRest);
      spreadShoulder(armR.current, -1, reach, shoulderRest);
      if (armL.current) armL.current.rotation.z = .15;
      if (armR.current) armR.current.rotation.z = .15;
      if (upper.current) upper.current.rotation.set(0, 0, 0);
      if (legL.current) legL.current.rotation.set(0, 0, -.12);
      if (legR.current) legR.current.rotation.set(0, 0, .5);
      bend(kneeL, kneeR, -.15, -1.15);
      bend(elbowL, elbowR, .05, .05);
      // Within reach, both gloves go to the ball itself, one either side of it.
      const loose = sampleEntity("ball");
      if (loose && upper.current && Math.hypot(loose.x - pose.x, loose.z - pose.z) < 5.5) {
        const height = .6 + Math.max(0, loose.y);
        // The body gives way so the ball arrives in the gloves, never against the face.
        if (rig.current?.parent && head.current) {
          head.current.getWorldPosition(headAt);
          rig.current.getWorldPosition(diveWay).subVectors(headAt, diveWay).normalize();
          lensWay.subVectors(state.camera.position, headAt).normalize();
          clearOfBall(headAt, catchAt.set(loose.x, height, loose.z), lensWay, diveWay, .62 + .56 * b.scale * Math.max(...headScale), catchAt);
          rig.current.parent.getWorldPosition(headAt).add(catchAt);
          rig.current.position.add(rig.current.parent.worldToLocal(headAt));
        }
        upper.current.updateWorldMatrix(true, false);
        reachFor(armL.current, loose.x, height, loose.z, .6);
        reachFor(armR.current, loose.x, height, loose.z, -.6);
      }
      return "dive";
    }
    if (now < slideUntilMs) {
      // The chest opens to whichever side the camera is on, or every tackle is the back of a head.
      const open = (state.camera.position.x - pose.x) * -Math.sin(pose.facing) + (state.camera.position.z - pose.z) * Math.cos(pose.facing) > 0 ? -1 : 1;
      if (rig.current) {
        // Down on the seat of the shorts, boots first, chest and chin up to watch the ball.
        const recline = 1.36, seat = .34 * b.tx / .64;
        rig.current.rotation.set(open * .2, 0, recline);
        rig.current.position.set(hipHeight * b.scale * Math.sin(recline) * .9, (seat - hipHeight * Math.cos(recline)) * b.scale, 0);
        rig.current.scale.setScalar(b.scale);
      }
      const skid = Math.sin(t * 38 + id) * .02;
      if (legL.current) legL.current.rotation.set(-.06, 0, .26 + skid); // lead leg skims the grass for the poke
      if (legR.current) legR.current.rotation.set(.34, 0, .8); // trailing leg folded underneath
      if (upper.current) upper.current.rotation.set(0, open * .5, -.34 + skid);
      if (head.current) head.current.rotation.set(0, open * .4, -.46);
      // One arm trails for balance, the other is flung up.
      spreadShoulder(armL.current, 1, open < 0 ? .7 : 1.95, shoulderRest);
      spreadShoulder(armR.current, -1, open < 0 ? 1.95 : .7, shoulderRest);
      if (armL.current) armL.current.rotation.z = open < 0 ? -.95 : -.35;
      if (armR.current) armR.current.rotation.z = open < 0 ? -.35 : -.95;
      bend(kneeL, kneeR, -.04, -2.05);
      bend(elbowL, elbowR, .3, .35);
      return "slide";
    }

    if (rig.current) {
      rig.current.rotation.x = 0;
      rig.current.rotation.z = 0;
    }

    let twist = 0;
    // Contesting: hovering by the ball but not really running → busy footwork / jockeying
    // instead of the static back-and-forth shake that two close players used to show.
    const contesting = !moving && !!ball && Math.hypot(ball.x - pose.x, ball.z - pose.z) < 2.6;

    if (contesting) {
      const fast = t * 13 + id * 1.7; // per-player offset so they don't move in lockstep
      const tap = Math.sin(fast);
      const weave = Math.sin(t * 5 + id);
      if (rig.current) {
        rig.current.position.y = Math.abs(tap) * 0.07;
        rig.current.rotation.y = weave * 0.2; // shifting weight side to side
        rig.current.scale.setScalar(b.scale);
      }
      if (upper.current) upper.current.rotation.set(0, 0, weave * 0.14);
      if (legL.current) legL.current.rotation.set(-.13, 0, tap * 0.55); // quick alternating steps
      if (legR.current) legR.current.rotation.set(.13, 0, -tap * 0.55);
      if (armL.current) armL.current.rotation.z = -0.5 - tap * 0.2; // arms out for balance/shielding
      if (armR.current) armR.current.rotation.z = 0.5 + tap * 0.2;
      bend(kneeL, kneeR, -.45 + tap * .25, -.45 - tap * .25);
      bend(elbowL, elbowR, .7, .7);
    } else {
      const run = THREE.MathUtils.smoothstep(speed, .4, 10);
      // On your toes: knees bent, feet apart, weight rolling from one side to the other.
      const ready = !moving && !posed && mood === 0;
      const shift = ready ? Math.sin(t * 2.3 + id * 1.9) : 0;
      // Nobody waits the same way: crouched, bouncing, hands on knees, or calling for the ball.
      const guard = ready && num === 1, wait = guard ? 4 : ready ? id % 4 : -1, skip = wait === 1 ? Math.abs(Math.sin(t * 5 + id)) : 0, call = wait === 3 ? .5 + .5 * Math.sin(t * 1.1 + id) : 0;
      // Flat out, everything goes further: a longer stride, a deeper lean, bigger arms.
      const flat = THREE.MathUtils.smoothstep(speed, 14, 25);
      if (moving) stride.current += dt * cadence(speed);
      const phase = motionPreview ? t * cadence(speed) : stride.current + id * 1.7;
      const swing = moving ? Math.sin(phase) * (THREE.MathUtils.lerp(.62, 1.12, run) + flat * .22) : Math.sin(t * 1.5) * 0.05;
      // The recovering leg folds at the knee; the planted one stays almost straight.
      const recovery = Math.cos(phase);
      if (moving) bend(kneeL, kneeR, -.12 - Math.max(0, recovery) * (.5 + run * 1.05), -.12 - Math.max(0, -recovery) * (.5 + run * 1.05));
      else bend(kneeL, kneeR, ready ? (wait === 2 ? -.6 : -.5) - shift * .18 : -.05, ready ? (wait === 2 ? -.6 : -.5) + shift * .18 : -.05);
      // Four ways to run: pumping sprinter, arms-out waddler (every wing and flipper), proud high-stepper and head-down charger.
      const gait = !moving || posed ? 0 : gaitFor(id, limb === "wing" || limb === "flipper");
      if (gait === 1) bend(elbowL, elbowR, .18, .18);
      else if (gait === 3) bend(elbowL, elbowR, .12 + run * .1, .12 + run * .1);
      else bend(elbowL, elbowR, moving ? .55 + run * .75 + swing * .5 : ready ? (wait === 2 ? .35 : 1.25) + shift * .12 : .22, moving ? .55 + run * .75 - swing * .5 : ready ? (wait === 2 ? .35 : 1.25) - shift * .12 - call * .8 : .22);

      if (rig.current) {
        rig.current.position.y = moving ? Math.abs(Math.cos(phase)) * (.1 + run * .2) : skip * .16 + Math.sin(t * 2) * 0.03;
        rig.current.rotation.y = 0;
        // Squash & stretch: plush little bounce — squash at ground contact, stretch at hop apex.
        const sq = moving ? 1 - Math.abs(Math.cos(phase)) : 0;
        rig.current.scale.set(
          b.scale * (1 + sq * 0.07),
          b.scale * (1 - sq * 0.1),
          b.scale * (1 + sq * 0.07),
        );
      }
      if (moving) {
        // The whole body falls into the run from the boots up, elbows clear of the shirt.
        if (rig.current) rig.current.rotation.z = -[.2, .12, .08, .22][gait] * run - flat * .2;
        const open = [.2, .85, .24, .5][gait], flap = gait === 1 ? swing * .3 : 0;
        spreadShoulder(armL.current, 1, open + run * .22 + flap, shoulderRest);
        spreadShoulder(armR.current, -1, open + run * .22 - flap, shoulderRest);
      }
      if (upper.current) {
        upper.current.rotation.z = -physique.lean - (moving ? .16 + run * [.34, .2, .04, .3][gait] : ready ? (wait === 2 ? .36 : .17) : 0);
        upper.current.rotation.x = shift * .07;
      }
      if (rig.current) {
        rig.current.rotation.x = (gait === 1 ? swing * .17 : -shift * .035) + weight.bank;
        rig.current.rotation.z -= weight.surge;
      }
      // However deep the lean, the eyes stay on the play.
      if (head.current && moving && !acting) head.current.rotation.z += run * .36 + flat * .3;
      // Arms fly out for balance in a sharp turn or a hard stop.
      const balance = Math.min(.8, Math.abs(weight.bank) * 1.3 + Math.max(0, -weight.surge) * 1.6);
      if (armL.current) armL.current.rotation.x += balance * (weight.bank < 0 ? 1 : .5) * -1;
      if (armR.current) armR.current.rotation.x -= balance * (weight.bank > 0 ? 1 : .5) * -1;
      if (ready) {
        // Keepers fill the goal: arms wide, hands ready.
        spreadShoulder(armL.current, 1, (guard ? 1.15 : .34) + shift * .06, shoulderRest);
        spreadShoulder(armR.current, -1, (guard ? 1.15 : .34) - shift * .06 + call * 1.7, shoulderRest);
      }
      if (legL.current) legL.current.rotation.set(ready ? -.13 : 0, 0, ready ? .2 + shift * .08 : swing + (gait === 2 ? .24 : 0));
      if (legR.current) legR.current.rotation.set(ready ? .13 : 0, 0, ready ? .2 - shift * .08 : -swing + (gait === 2 ? .24 : 0));
      const reach = ready ? (wait === 2 ? .62 : .3) : 0;
      // The charger's arms stream out behind; everyone else drives them against the legs.
      const drive = [1.35, .3, 1.15, .16][gait], trail = gait === 3 ? -.95 * run : 0;
      if (armL.current) armL.current.rotation.z = reach + trail - swing * drive;
      if (armR.current) armR.current.rotation.z = reach + trail + swing * drive;
      // Shoulders turn against the hips on every stride.
      twist = moving ? swing * (.12 + run * .16) : shift * .1;
    }

    if (upper.current) upper.current.rotation.y = twist;
    if (!celebrating || cheer.current.mood !== mood) { cheer.current.from = t; cheer.current.mood = mood; }
    if (!celebrating || moving) { celebrateTurn.current = 0; cheer.current.lifting = false; }
    if (elbowL.current) elbowL.current.rotation.x = 0;
    if (elbowR.current) elbowR.current.rotation.x = 0;
    if (celebrating) {
      // Keep the normal legs/root movement; open shoulders and a lifted chin
      // carry the cheer at match distance without moving the player or ball.
      if (upper.current) upper.current.rotation.z += celebration.upperZ;
      if (head.current) head.current.rotation.z += celebration.headZ;
      if (armL.current) armL.current.rotation.z *= .35;
      if (armR.current) armR.current.rotation.z *= .35;
      bend(elbowL, elbowR, .15, .15);
      if (!moving && rig.current) {
        // Everyone celebrates in their own way; the scorer always gets a big one.
        const dance = routine.current;
        const wide = limb === "wing" || limb === "flipper", offbeat = isScorer ? 0 : id * .37;
        writeCelebrationRoutine(lifting ? "lift" : routineFor(id, isScorer, wide), t - cheer.current.from + offbeat, wide, dance);
        rig.current.position.y = dance.hop * .8 - dance.kneel * (hipHeight - knee) * b.scale * .8;
        const flat = 1 + dance.squash * .06, tall = 1 - dance.squash * .11;
        rig.current.scale.set(b.scale * flat, b.scale * tall, b.scale * flat);
        if (isScorer && !lifting && goalStage.on) frameScorer((hipHeight + headY) * b.scale);
        // Turn to whichever camera has the shot, so the joy is on show.
        const lens = Math.PI / 2 - goalStage.yaw, towards = Math.atan2(goalStage.z - pose.z, goalStage.x - pose.x) - lens;
        // Team-mates turn part of the way in to the scorer, so the group shares the moment.
        const inward = isScorer || lifting || goalStage.final || !goalStage.on ? 0 : THREE.MathUtils.clamp(Math.atan2(Math.sin(towards), Math.cos(towards)), -.55, .55);
        const toCamera = (posed ? 0 : pose.facing - lens - inward) + dance.turn;
        // The trophy shot opens on a cut, so the champion is facing it from the first frame.
        const gap = toCamera - celebrateTurn.current;
        celebrateTurn.current += Math.atan2(Math.sin(gap), Math.cos(gap)) * (preview || motionPreview || lifting && !cheer.current.lifting ? 1 : 1 - Math.exp(-7 * dt));
        cheer.current.lifting = lifting;
        rig.current.rotation.y = celebrateTurn.current;
        rig.current.rotation.x = dance.bank;
        if (dance.flip || dance.slide) {
          // Tumble about the belly button rather than the soles, high enough for ears and beaks to clear the grass, and slide in along the way the body points.
          // Only a belly slide lies down; the second half of a somersault needs its full height or the head lands first.
          const middle = (hipHeight + headY) * b.scale * .5, over = middle * Math.sin(dance.flip) - dance.slide * b.scale, yaw = rig.current.rotation.y;
          const lying = dance.flip < 0 ? -Math.sin(dance.flip) : 0, clear = (middle + b.scale * .5) * (1 - Math.cos(dance.flip)) * (1 - lying) + (b.tx * chest[0] * .5 * b.scale - middle * Math.cos(dance.flip)) * lying;
          rig.current.rotation.z = dance.flip;
          rig.current.position.set(over * Math.cos(yaw), rig.current.position.y + clear, -over * Math.sin(yaw));
        }
        if (upper.current) { upper.current.rotation.z = dance.lean - physique.lean; upper.current.rotation.y = dance.twist; }
        // A cheer lifts the chin, but past a point the lens sees nostrils instead of a smile.
        if (head.current) { head.current.rotation.z = dance.flip ? dance.chin * .6 : Math.min(dance.chin * .6, .24 - dance.lean); head.current.rotation.y -= dance.twist * .5; }
        spreadShoulder(armL.current, 1, dance.outL, shoulderRest);
        spreadShoulder(armR.current, -1, dance.outR, shoulderRest);
        if (armL.current) armL.current.rotation.z = dance.swingL;
        if (armR.current) armR.current.rotation.z = dance.swingR;
        // Round chests need the bent arm held further out or the fist goes through the shirt.
        const room = Math.max(0, chest[0] + chest[2] - 1.1) * 3;
        if (dance.elbowL > 1 && armL.current) armL.current.rotation.z += room;
        bend(elbowL, elbowR, dance.elbowL * (dance.elbowL > 1 ? 1 - Math.min(.45, room) : 1), dance.elbowR);
        if (elbowL.current) elbowL.current.rotation.x = -dance.foldL;
        if (elbowR.current) elbowR.current.rotation.x = dance.foldR;
        bend(kneeL, kneeR, dance.kneeL, dance.kneeR);
        if (legL.current) legL.current.rotation.z = dance.legL;
        if (legR.current) legR.current.rotation.z = dance.legR;
        if (legL.current) legL.current.rotation.x = -dance.stance;
        if (legR.current) legR.current.rotation.x = dance.stance;
        if (prize.current && elbowR.current) {
          // Follows the raised paw but stays upright, the way a cup is carried.
          elbowR.current.updateWorldMatrix(true, false);
          rig.current.worldToLocal(elbowR.current.localToWorld(prize.current.position.set(.05, -.47, 0)));
          prize.current.rotation.x = -.05 - dance.bank;
          prize.current.rotation.y = Math.sin(t * 1.3) * .5;
        }
      }
    } else if (mood < 0 && !acting && !moving) {
      // Beaten side: some drop to their knees, the rest hang their heads.
      if (head.current) head.current.rotation.z -= .3;
      if (upper.current) upper.current.rotation.z = -.2 - physique.lean;
      if (armL.current) armL.current.rotation.z = .12;
      if (armR.current) armR.current.rotation.z = .12;
      bend(elbowL, elbowR, .05, .05);
      if (id % 3 === 0 && rig.current) {
        rig.current.position.y = -(hipHeight - knee) * b.scale * .8;
        bend(kneeL, kneeR, -1.5, -1.5);
      }
    }

    if (gasp > 0 && verdict.current.side !== 0) {
      const beaten = verdict.current.side < 0, wings = limb === "wing" || limb === "flipper", pump = Math.sin(t * 13 + id) * .16;
      if (beaten) {
        // Both hands to the head, chest up, stopped dead: that was going in.
        const out = wings ? 1.7 : 2.3, fold = wings ? .5 : 1.5;
        if (armL.current) armL.current.rotation.z *= 1 - gasp;
        if (armR.current) armR.current.rotation.z *= 1 - gasp;
        spreadShoulder(armL.current, 1, THREE.MathUtils.lerp(.4, out, gasp), shoulderRest);
        spreadShoulder(armR.current, -1, THREE.MathUtils.lerp(.4, out, gasp), shoulderRest);
        bend(elbowL, elbowR, .1, .1);
        if (elbowL.current) elbowL.current.rotation.x = fold * gasp;
        if (elbowR.current) elbowR.current.rotation.x = -fold * gasp;
        if (upper.current) upper.current.rotation.z = THREE.MathUtils.lerp(upper.current.rotation.z, .1 - physique.lean, gasp);
        if (rig.current) rig.current.rotation.z *= 1 - gasp * .8;
        if (head.current) head.current.rotation.z = THREE.MathUtils.lerp(head.current.rotation.z, .16, gasp);
      } else {
        // One fist punched at the sky for the keeper.
        spreadShoulder(armR.current, -1, THREE.MathUtils.lerp(.4, 2.55, gasp), shoulderRest);
        if (armR.current) armR.current.rotation.z = THREE.MathUtils.lerp(armR.current.rotation.z, pump, gasp);
        if (elbowR.current) elbowR.current.rotation.z = THREE.MathUtils.lerp(elbowR.current.rotation.z, .3 + pump, gasp);
        if (upper.current) upper.current.rotation.z = THREE.MathUtils.lerp(upper.current.rotation.z, -physique.lean, gasp * .7);
      }
    }

    // Picture poses: hands on hips, a wave, folded arms, or an easy stance.
    if (posed) {
      // Arms only fold across a slim chest; broad animals put their hands on their hips instead.
      const broad = chest[0] * physique.depth > 1.2, stance = celebrating ? -1 : id % 4 === 2 && broad ? 0 : id % 4, sway = Math.sin(t * 1.4 + id);
      const shoulders = [broad ? .86 : .62, .18, .12, .3][stance] ?? 0, forearms = [broad ? 1.4 : 1.75, 0, 1.25, .1][stance] ?? 0;
      if (stance >= 0) {
        spreadShoulder(armL.current, 1, shoulders, shoulderRest);
        spreadShoulder(armR.current, -1, stance === 1 ? 2.3 + sway * .12 : shoulders, shoulderRest);
        const forward = stance === 2 ? .85 : 0;
        if (armL.current) armL.current.rotation.z = forward;
        if (armR.current) armR.current.rotation.z = forward;
        bend(elbowL, elbowR, stance === 2 ? .85 : .2, stance === 1 ? .3 + sway * .3 : stance === 2 ? .85 : .2);
        if (legL.current) legL.current.rotation.x = -.09;
        if (legR.current) legR.current.rotation.x = .09;
        if (upper.current) upper.current.rotation.x = sway * .02 + (id % 2 ? .045 : -.045);
      }
      if (elbowL.current) elbowL.current.rotation.x = forearms;
      if (elbowR.current) elbowR.current.rotation.x = stance === 1 ? 0 : -forearms;
      if (head.current) head.current.rotation.x = (id % 2 ? -.09 : .09) + sway * .025;
    }

    // Contact poses win over locomotion/jockeying, but never over down/red/slide.
    // Both the hero asset and procedural mesh bind these same pivots. Priority -1
    // finishes them before either batch copies world matrices at priority 0.
    if (acting) {
      const weight = action.weight;
      if (rig.current) {
        rig.current.position.y *= 1 - weight;
        rig.current.rotation.y *= 1 - weight;
        rig.current.scale.x = THREE.MathUtils.lerp(rig.current.scale.x, b.scale, weight);
        rig.current.scale.y = THREE.MathUtils.lerp(rig.current.scale.y, b.scale, weight);
        rig.current.scale.z = THREE.MathUtils.lerp(rig.current.scale.z, b.scale, weight);
      }
      if (upper.current) upper.current.rotation.z = THREE.MathUtils.lerp(upper.current.rotation.z, action.upperZ, weight);
      if (head.current) {
        head.current.rotation.z += action.headZ;
      }
      if (legL.current) legL.current.rotation.z = THREE.MathUtils.lerp(legL.current.rotation.z, action.legLZ, weight);
      if (legR.current) legR.current.rotation.z = THREE.MathUtils.lerp(legR.current.rotation.z, action.legRZ, weight);
      const big = contactKind === "kick" && Math.abs(strike.atMs - contactAt) < 60 ? strike.power : 0;
      if (contactKind === "kick" && age > -20) {
        // Follow-through: the hip opens, the chest leans away, both arms fly out and the standing foot leaves the grass.
        // A tap-in barely stirs the body; a full-blooded shot throws all of it.
        if (rig.current) { rig.current.rotation.z = THREE.MathUtils.lerp(rig.current.rotation.z, .16 + big * .24, weight); rig.current.rotation.x += big * .2 * weight; rig.current.position.y += (.14 + big * .42) * weight; }
        if (upper.current) upper.current.rotation.y = THREE.MathUtils.lerp(upper.current.rotation.y, .45 + big * .4, weight);
        if (legL.current) legL.current.rotation.z += .34 * weight;
        if (legR.current) legR.current.rotation.z -= .3 * weight;
        spreadShoulder(armL.current, 1, THREE.MathUtils.lerp(.3, 1.1 + big * .5, weight), shoulderRest);
        spreadShoulder(armR.current, -1, THREE.MathUtils.lerp(.3, 1.3 + big * .5, weight), shoulderRest);
      }
      const windup = action.legLZ < 0;
      if (kneeL.current) kneeL.current.rotation.z = THREE.MathUtils.lerp(kneeL.current.rotation.z, windup ? -1.25 : -.04, weight);
      if (kneeR.current) kneeR.current.rotation.z = THREE.MathUtils.lerp(kneeR.current.rotation.z, -.3 - big * .75, weight);
      // Long wings/fins need less shoulder swing than paws to keep their face clear.
      const armScale = limb === "wing" || limb === "flipper" ? .75 : 1;
      if (armL.current) armL.current.rotation.z = THREE.MathUtils.lerp(armL.current.rotation.z, action.armLZ * armScale, weight);
      if (armR.current) armR.current.rotation.z = THREE.MathUtils.lerp(armR.current.rotation.z, action.armRZ * armScale, weight);
    }
    // Still pictures ask for an exact pose, not the way there.
    return preview || motionPreview || posed ? null : celebrating && !moving ? mood > 0 ? "cheer" : "emote" : mood < 0 ? "beaten" : contesting ? "jockey" : moving ? "run" : "stand";
  };
  useFrame((state, dt) => {
    const blending = blend.current ??= createPoseBlend();
    blending.begin();
    const kind = animate(state, dt);
    blending.finish(kind, dt, [rig.current, upper.current, head.current, legL.current, legR.current, armL.current, armR.current, kneeL.current, kneeR.current, elbowL.current, elbowR.current]);
  }, -1);

  const proceduralContract = `${anatomy ? `family:${anatomy.kind}` : `plush:${plush.family}:${plush.headShape}:${plush.muzzle}:${plush.features.join(",")}:${plush.tailShape ?? "authored"}`}`
    + `:${def.build}:${physique.kind}:${physique.neck}:${pattern}:${fluffy}:${skullLobes ? 1 : 0}:${plushEarTopology(def)}:${def.face}:${def.tail}:${def.pattern}:${identityTopology(identityDetails)}:${coatMarkingTopology(def)}:${birdFaceTopology(def)}:${temperament.button}:${temperament.shape}`;
  const procedural = <Coat.Provider value={coatInfo}><BatchedProcedural contract={proceduralContract}>
        {/* legs: bare thigh, pulled-up sock with a contrast band, chunky boot */}
        {([1, -1] as const).map((side, i) => (
          <group key={i} ref={i === 0 ? legL : legR} position={[0, hipHeight, side * (b.tz * 0.25 * torso[0][1])]}>
            <group scale={[Math.min(physique.leg, 1.14), 1, Math.min(physique.leg, 1.14)]}><Body geometry={thighGeometry(hipHeight)} color={legColor} of="coat" /></group>
            <group position={[torso[0][2], 0, 0]} scale={[torso[0][0], 1, torso[0][1]]}><Body geometry={shortLegGeometry(b.tx, b.tz)} color={kit.shorts} /></group>
            <group ref={i === 0 ? kneeL : kneeR} position={[0, -knee, 0]}>
              <group position={[0, knee, 0]}>
                <group scale={[physique.leg, 1, physique.leg]}>
                  <Body geometry={sockGeometry(hipHeight)} color={kit.sock} />
                  <Body geometry={sockBandGeometry(hipHeight)} color={kit.accent} />
                </group>
                <group position={[0, -hipHeight, 0]} scale={physique.foot}>
                  <Body geometry={BOOT} color={bootColor(num)} of="boot" />
                  <Body geometry={BOOT_SOLE} color="#f5f5f0" of="boot" />
                </group>
              </group>
            </group>
          </group>
        ))}

        <group ref={upper} position={[0, hipHeight, 0]}>
          <group position={[torso[0][2], 0, 0]} scale={[torso[0][0], 1, torso[0][1]]}><Body geometry={shortsGeometry(b.tx, b.tz)} color={kit.shorts} /></group>
          <group scale={[1, trunk, 1]}>
          <Body geometry={jerseyGeometry(b.tx, b.tz, torso)} color={kit.jersey} />
          {pattern !== "plain" && <Body geometry={patternGeometry(b.tx, b.tz, pattern, torso)} color={kit.accent} />}
          <Body geometry={hemGeometry(b.tx, b.tz, torso)} color={kit.accent} />
          {/* kit accent collar */}
          <mesh position={[0, 1.045, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[b.tx * .58, b.tz * .54, 1]} geometry={genericCollarGeometry} material={toyMaterial(kit.accent, CLOTH)} dispose={null} />
          {identityDetails.body && <group position={[torso[1][2], 0, 0]} scale={[torso[1][0], 1, torso[1][1]]}><SpeciesDetail kind={identityDetails.body} /></group>}
          {/* jersey number on the back */}
          {num != null && numberTexture(num) && (
            <mesh ref={plate} position={[bodyDetailNumberX(identityDetails.body, chest[2] - (b.tx * chest[0] * (anatomy?.kind === "penguin" ? .56 : .55) + .022), torso[1][0], torso[1][2]), .6, 0]} rotation={[0, -Math.PI / 2, 0]}>
              <planeGeometry args={[0.55, 0.55]} />
              <meshBasicMaterial map={numberTexture(num)!} transparent depthWrite={false} />
            </mesh>
          )}

          {shirtCrest(kit) && (
            <mesh ref={badge} name="shirt-crest" position={[badgeX, .74, b.tz * chest[1] * .2]} rotation={[0, Math.PI / 2 - .3, 0]}>
              <planeGeometry args={[.21, .21]} />
              <meshBasicMaterial map={shirtCrest(kit)!} transparent depthWrite={false} />
            </mesh>
          )}
          {posed && num != null && numberTexture(num) && (
            <mesh position={[badgeX, .72, b.tz * chest[1] * -.2]} rotation={[0, Math.PI / 2 + .3, 0]}>
              <planeGeometry args={[.25, .25]} />
              <meshBasicMaterial map={numberTexture(num)!} transparent depthWrite={false} />
            </mesh>
          )}
          </group>
          {bareNeck && <Body geometry={neckGeometry(1.02 * trunk, headY - .22)} color={def.fur} of="coat" />}

          {/* arms: sleeve, cuff and one smooth forearm that swells into a mitten or wing */}
          {([1, -1] as const).map((side, i) => (
            <group key={i} ref={i === 0 ? armL : armR} position={[torso[3][2], .95 * trunk, side * b.tz * .43 * (torso[3][1] * .8 + .2)]} rotation={[side * -.30, 0, 0]} scale={[physique.arm[0], physique.arm[1], physique.arm[0]]}>
              <Body geometry={SLEEVE} color={kit.jersey} />
              <Body geometry={CUFF} color={kit.accent} />
              <group ref={i === 0 ? elbowL : elbowR} position={[0, -.36, 0]}><group position={[0, .36, 0]}>
              <Body geometry={limb === "paw" ? FOREARM : WING} color={anatomy?.kind === "fox" ? foxGlove(def) : coat.forearmColor ?? def.fur} of="coat" />
              {limb === "paw" && <Body geometry={pawGeometry(physique.hand)} color={anatomy?.kind === "fox" ? foxGlove(def) : coat.forearmColor ?? def.fur} of="coat" />}
              {!anatomy && limb === "paw" && <CoatForearmMarking def={def} />}
              </group></group>
            </group>
          ))}

          <group ref={tail}>{identityDetails.tail ? <SpeciesDetail kind={identityDetails.tail} /> : anatomy ? <SpeciesTail anatomy={anatomy} def={def} /> : <PlushTail def={def} profile={plush} />}</group>

          {/* head — rounded for a softer, cuter silhouette */}
          <group ref={head} name="athlete-head" position={[0.06, headY, 0]} scale={headScale}>
            {anatomy ? <>
              <SoftShape size={anatomy.headScale} color={def.fur} />
              <group ref={ears}><SpeciesEars anatomy={anatomy} def={def} /></group>
              <SpeciesFace anatomy={anatomy} def={def} />
            </> : <>
              <mesh geometry={plushHeadGeometry(plush.headShape)} material={toyMaterial(def.fur, covering)} dispose={null} castShadow />
              {skullLobes && <Body geometry={skullLobes} color={skull.pale ? def.accent : def.fur} of="coat" />}
              {fluffy && <Body geometry={HEAD_TUFTS} color={def.fur} of="coat" />}
              {/* Apes and monkeys wear their ears at eye level, not on the crown. */}
              <group position={plush.family === "primate" ? [-.06, -.27, 0] : [0, 0, 0]} scale={plush.family === "primate" ? [1, 1, 1.24] : [1, 1, 1]}><group ref={ears}><PlushEars def={def} headShape={plush.headShape} /></group></group>
              <CoatHeadMarkings def={def} headShape={plush.headShape} />
              {birdFace && birdFace.kind !== "generic" ? <BirdFace def={def} /> : <group position={snoutOffset(snout)} scale={[...snout]}><PlushFace def={def} profile={plush} /></group>}
              <PlushHeadFeatures def={def} profile={plush} />
            </>}
            {identityDetails.head && <SpeciesDetail kind={identityDetails.head} />}
            {/* expressive eyes: white + dark pupil + a bright catchlight sparkle (group blinks) */}
            <group ref={eyes} position={[0, eyeY, 0]}>
              {([1, -1] as const).map((side, i) => (
                <group key={i} position={[anatomy?.eyeX ?? plushEyeX, 0, side * eyeSpacing]} rotation={[temperament.shape === "almond" ? side * -ALMOND_TILT : 0, anatomy ? 0 : plushHeadSurfaceYaw(plush.headShape, eyeY, side * eyeSpacing), 0, "YXZ"]} scale={[plush.eyeScale?.[0] ?? 1, (plush.eyeScale?.[1] ?? 1) * temperament.eye[1], (plush.eyeScale?.[2] ?? 1) * temperament.eye[0]]}>
                  <group ref={value => { eyeballs.current[i] = value; }}>
                    {[1, -1].map((half, row) => <group key={half} scale={[.37, 1.22, 1.01]}>
                      <group ref={value => { lids.current[row * 2 + i] = value; }}>
                        <mesh geometry={half > 0 ? EYELID : LOWER_LID} material={toyMaterial(coat.browColor ?? def.fur, covering)} dispose={null} />
                        {half > 0 && temperament.shape === "lashes" && <mesh geometry={LASHES[i]} material={LASH} dispose={null} />}
                      </group>
                    </group>)}
                    {!temperament.button && <mesh scale={[.30, 1.10, .90]} geometry={EYE} material={EYE_WHITE} dispose={null} />}
                    <group ref={(value) => { pupils.current[i] = value; }}>
                      <mesh position={[.013, -.004, side * -.010]} scale={temperament.button ? [.31, 1.12, .94] : [.31, 1.0, .80]} geometry={EYE} material={toyGloss(identityDetails.eyes?.[i] ?? temperament.iris)} dispose={null} />
                      <mesh position={[.0145, -.046, side * -.010]} scale={temperament.button ? [.31, .74, .70] : [.31, .62, .58]} geometry={EYE} material={toyGloss(eyeGlow(identityDetails.eyes?.[i] ?? temperament.iris))} dispose={null} />
                      <mesh position={[.026, -.004, side * -.012]} scale={temperament.button ? [.29, .98, .82] : [.27, ...temperament.pupil]} geometry={EYE} material={toyGloss("#17141b")} dispose={null} />
                      {temperament.shape === "starry" ? <mesh position={[.070, .040, side * -.012 + .018]} geometry={STAR} material={SPARKLE} dispose={null} />
                        : <mesh position={[.049, .050, side * -.012 + .026]} scale={temperament.shape === "sparkle" ? [.20, .38, .34] : [.18, .30, .27]} geometry={EYE} material={SPARKLE} dispose={null} />}
                      <mesh position={[.047, -.058, side * -.012 - .024]} scale={[.10, .15, .14]} geometry={EYE} material={SPARKLE} dispose={null} />
                      {temperament.shape === "sparkle" && <mesh position={[.052, -.030, side * -.012 + .046]} scale={[.07, .10, .10]} geometry={EYE} material={SPARKLE} dispose={null} />}
                    </group>
                  </group>
                  <mesh ref={value => { happyEyes.current[i] = value; }} position={[.035, -.045, 0]} scale={.001} geometry={HAPPY_EYE} material={toyGloss(smileColor)} dispose={null} />
                </group>
              ))}
            </group>
            {[-1, 1].map((side, i) => <group key={side} position={[initialBrowX, initialBrowY, side * eyeSpacing]} rotation={[0, anatomy ? 0 : plushHeadSurfaceYaw(plush.headShape, eyeY, side * eyeSpacing), 0]} ref={(value) => { brows.current[i] = value; }}>
              <SoftShape size={[.062, .034 * temperament.browWeight, browHalfSpan]} color={anatomy?.kind === "capybara" ? "#5a3a26" : anatomy?.kind === "elephant" ? "#565e66" : browShade(coat.browColor ?? def.fur)} />
            </group>)}

          </group>


        </group>
  </BatchedProcedural></Coat.Provider>;

  return (
    <group ref={root}>
      {/* Level above the head of whoever lies flat, whatever the body does. */}
      <group ref={stars} visible={false} position={[-(hipHeight + headY) * b.scale * .55, 2.3, 0]} scale={1.35}><DizzyStars /></group>
      <group ref={rig} scale={b.scale}>
        {model === "hero" && anatomy?.kind === "capybara" ? (
          <AnimalAssetBoundary fallback={<>{procedural}{onModelStatus && <AnimalModelNotice id={id} status="fallback" report={onModelStatus} />}</>}>
            <Suspense fallback={<>{procedural}{onModelStatus && <AnimalModelNotice id={id} status="loading" report={onModelStatus} />}</>}>
              <AnimalAsset url="/models/animals/capybara-hero.glb" kit={kit} pose={poseRefs} numberMap={num == null ? null : numberTexture(num)} onReady={onModelStatus ? heroReady : undefined} />
            </Suspense>
          </AnimalAssetBoundary>
        ) : <>{procedural}{onModelStatus && <AnimalModelNotice id={id} status="procedural" report={onModelStatus} />}</>}
        {hoist && <group ref={prize} scale={1.05}><Prize /></group>}
        <group position={[0, hipHeight, 0]}>
          {chat && (
            <group position={[0.06, headY + .85 + quillRise, 0]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.26, 0.07, 8, 16]} />
                <meshStandardMaterial color="#ffd23a" emissive="#7a5a00" emissiveIntensity={0.4} />
              </mesh>
              {[-1, 0, 1].map((i) => (
                <mesh key={i} position={[i * 0.2, 0.16, 0]}>
                  <coneGeometry args={[0.08, 0.22, 4]} />
                  <meshStandardMaterial color="#ffd23a" />
                </mesh>
              ))}
            </group>
          )}

          {labels && emote && mood === 0 ? (
            <Html position={[0.06, headY + 1.2, 0]} center occlude={false} style={{ pointerEvents: "none" }}>
              <div className="fluffa-emote"><Icon name={EMOTE_ICONS[emote] ?? "happy"} size={24} /></div>
            </Html>
          ) : null}

          {labels && matchPhase <= 2 && (isMe || name) && (
            <Html position={[0.06, headY + (def.ear === "antlers" || def.ear === "horns" ? 1.8 : def.ear === "tall" ? 1.45 : .98 + quillRise), 0]} center occlude={false} zIndexRange={[8, 0]} style={{ pointerEvents: "none" }}>
              {isMe ? <div className="fluffa-you"><i /></div>
                : <div className="fluffa-tag" style={{ ["--team" as string]: kit.jersey, ["--ink" as string]: inkOn(kit.jersey) }}><Icon name="person" size={15} />{name}</div>}
            </Html>
          )}

          {labels && (red || yellow > 0) && (
            <Html position={[0.55, 3.0, 0]} center occlude={false} style={{ pointerEvents: "none" }}>
              <div
                style={{
                  width: 11,
                  height: 15,
                  borderRadius: 2,
                  background: red ? "#e0322e" : "#f4c20a",
                  boxShadow: "0 1px 3px rgba(0,0,0,.55)",
                }}
              />
            </Html>
          )}
        </group>
      </group>
    </group>
  );
});
