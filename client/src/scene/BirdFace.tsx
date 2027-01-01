import * as THREE from "three";
import type {} from "@react-three/fiber";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { AnimalDef } from "../state/countries";
import { BeakCheer } from "./BeakCheer";
import { resolveBirdFaceProfile, type BirdFaceKind } from "./birdFaceProfile";
import { plushHeadDistanceForShape, plushHeadSurfaceX, projectToPlushHeadFront, type PlushHeadShape } from "./plushHeadGeometry";
import { resolvePlushProfile } from "./plushProfiles";

type Point = [number, number, number];
type BirdPart = "bill" | "tip" | "mask" | "pouch";

function transformed(geometry: THREE.BufferGeometry, position: Point, scale: Point = [1, 1, 1], rotation: Point = [0, 0, 0]) {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  ));
  geometry.deleteAttribute("uv");
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function merged(pieces: THREE.BufferGeometry[]) {
  const result = mergeGeometries(pieces, false);
  pieces.forEach(piece => piece.dispose());
  if (!result) throw new Error("Bird face geometry could not be merged");
  result.computeBoundingBox(); result.computeBoundingSphere();
  return result;
}

function faceMask(size: Point, y: number, shape: PlushHeadShape) {
  const pieces = [-1, 1].map(side => {
    const piece = transformed(new THREE.SphereGeometry(1, 8, 6), [.414, y, side * .205], size);
    return projectToPlushHeadFront(piece, .42, shape);
  });
  return merged(pieces);
}

function geometry(kind: BirdFaceKind, part: BirdPart, shape: PlushHeadShape): THREE.BufferGeometry | undefined {
  if (part === "mask") {
    if (kind === "kiwi") return undefined;
    if (kind === "puffin") return faceMask([.028, .23, .18], .08, shape);
    if (kind === "raptor") return faceMask([.026, .15, .15], .11, shape);
    return faceMask([.024, .10, .115], .09, shape);
  }
  if (part === "pouch") {
    return kind === "pelican" ? transformed(new THREE.SphereGeometry(1, 14, 9), [.56, -.22, 0], [.27, .19, .24]) : undefined;
  }
  if (part === "bill") {
    const base = kind === "kiwi" ? transformed(new THREE.SphereGeometry(1, 14, 9), [.355, -.06, 0], [.12, .085, .095])
      : kind === "pelican" ? transformed(new THREE.SphereGeometry(1, 14, 9), [.385, -.065, 0], [.12, .105, .18])
        : kind === "puffin" ? transformed(new THREE.SphereGeometry(1, 14, 9), [.39, -.04, 0], [.13, .16, .18])
          : kind === "raptor" ? transformed(new THREE.SphereGeometry(1, 14, 9), [.39, -.045, 0], [.12, .14, .17])
            : transformed(new THREE.SphereGeometry(1, 14, 9), [.385, -.04, 0], [.11, .14, .17]);
    const bill = kind === "kiwi" ? transformed(new THREE.ConeGeometry(.075, .76, 12), [.68, -.06, 0], [1, 1, 1], [0, 0, -Math.PI / 2])
      : kind === "pelican" ? transformed(new THREE.SphereGeometry(1, 16, 9), [.62, -.06, 0], [.36, .06, .15])
        : kind === "puffin" ? transformed(new THREE.ConeGeometry(.2, .48, 16), [.57, -.04, 0], [1, 1, .72], [0, 0, -Math.PI / 2])
          : kind === "raptor" ? transformed(new THREE.ConeGeometry(.145, .36, 16), [.52, -.05, 0], [1, 1, 1], [0, 0, -Math.PI / 2])
            : transformed(new THREE.ConeGeometry(.16, .42, 16), [.50, -.04, 0], [1, 1, 1], [0, 0, -Math.PI / 2]);
    return merged([base, bill]);
  }
  if (part === "tip") {
    if (kind === "kiwi") return transformed(new THREE.SphereGeometry(1, 6, 5), [1.055, -.06, 0], [.045, .052, .052]);
    if (kind === "puffin") return transformed(new THREE.ConeGeometry(.11, .19, 14), [.81, -.04, 0], [1, 1, .72], [0, 0, -Math.PI / 2]);
    if (kind === "raptor") return transformed(new THREE.ConeGeometry(.075, .15, 12), [.70, -.105, 0], [1, 1, 1], [0, 0, -2.02]);
    if (kind === "generic") return transformed(new THREE.ConeGeometry(.085, .14, 14), [.71, -.04, 0], [1, 1, 1], [0, 0, -Math.PI / 2]);
  }
}

const geometries = new Map<string, THREE.BufferGeometry>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

function sharedGeometry(kind: BirdFaceKind, part: BirdPart, shape: PlushHeadShape) {
  const key = `${kind}:${part}:${shape}`;
  if (geometries.has(key)) return geometries.get(key);
  const value = geometry(kind, part, shape);
  if (value) geometries.set(key, value);
  return value;
}

function material(color: string) {
  let value = materials.get(color);
  if (!value) {
    value = new THREE.MeshStandardMaterial({ color, roughness: .7, metalness: 0 });
    materials.set(color, value);
  }
  return value;
}

/** Test/QA hook for the immutable shared geometry budget. */
export function birdFaceGeometryStats(kind: BirdFaceKind, shape: PlushHeadShape = kind === "raptor" ? "raptor" : "avian") {
  return (["bill", "tip", "mask", "pouch"] as const).flatMap(part => {
    const value = sharedGeometry(kind, part, shape);
    if (!value) return [];
    const triangles = value.index ? value.index.count / 3 : value.getAttribute("position").count / 3;
    return [{ part, triangles, vertices: value.getAttribute("position").count, box: value.boundingBox!.clone() }];
  });
}

/** Test/QA hook proving broad masks remain embedded across the rounded face. */
export function birdFaceMaskSurfaceOffsets(kind: BirdFaceKind, shape: PlushHeadShape = kind === "raptor" ? "raptor" : "avian") {
  const value = sharedGeometry(kind, "mask", shape);
  if (!value) return undefined;
  const position = value.getAttribute("position");
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < position.count; i++) {
    const surface = plushHeadSurfaceX(shape, position.getY(i), position.getZ(i));
    const offset = position.getX(i) - surface;
    min = Math.min(min, offset);
    max = Math.max(max, offset);
  }
  return { min, max };
}

/** Number and depth of bill-base vertices inside the selected cranium. */
export function birdBillHeadOverlap(kind: BirdFaceKind, shape: PlushHeadShape = kind === "raptor" ? "raptor" : kind === "kiwi" ? "wader" : "avian") {
  const value = sharedGeometry(kind, "bill", shape)!;
  const position = value.getAttribute("position");
  let count = 0;
  let deepest = 0;
  for (let i = 0; i < position.count; i++) {
    const depth = plushHeadDistanceForShape(shape, position.getX(i), position.getY(i), position.getZ(i));
    if (depth < 0) count++;
    deepest = Math.min(deepest, depth);
  }
  return { count, deepest };
}

/** Place inside the existing generic head, before its eyes, so blink and gaze remain unchanged. */
export function BirdFace({ def }: { def: AnimalDef }) {
  const profile = resolveBirdFaceProfile(def);
  if (!profile) return null;
  const headShape = resolvePlushProfile(def).headShape;
  const parts: Array<[BirdPart, string | undefined]> = [
    ["mask", profile.maskColor],
    ["bill", profile.billColor],
    ["pouch", profile.pouchColor],
    ["tip", profile.tipColor],
  ];
  // Owls tuck a small beak between their face discs, which stand in for the usual eye patch.
  const owl = def.name === "Owl" || def.name === "Athena's Owl";
  return <group name={`bird-face-${profile.kind}`} position={owl ? [.17, -.05, 0] : [0, 0, 0]} scale={owl ? [.66, .62, .56] : [1, 1, 1]}>
    {parts.map(([part, color]) => {
      if (!color || (owl && part === "mask")) return null;
      const geometry = sharedGeometry(profile.kind, part, headShape);
      return geometry ? <mesh key={part} name={`bird-${part}`} geometry={geometry} material={material(color)} dispose={null} castShadow={part !== "mask"} /> : null;
    })}
    {profile.billColor && <BeakCheer color={profile.billColor} at={[.42, -.1, 0]} length={profile.kind === "kiwi" ? .5 : profile.kind === "pelican" ? .48 : profile.kind === "raptor" ? .24 : .32} width={profile.kind === "kiwi" ? .06 : profile.kind === "pelican" ? .14 : .12} />}
  </group>;
}
