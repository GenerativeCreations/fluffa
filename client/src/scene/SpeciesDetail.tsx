import * as THREE from "three";
import { buildSpeciesIdentityGeometry } from "./speciesIdentityGeometry";
import type { BodyDetail, HeadDetail } from "./speciesIdentity";

type Detail = BodyDetail | HeadDetail | "streamers";
// Bounded shared attachments live for the module lifetime, like the base animal primitives.
const geometries = new Map<Detail, THREE.BufferGeometry>();
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });

export function speciesDetailGeometry(kind: Detail): THREE.BufferGeometry {
  let geometry = geometries.get(kind);
  if (!geometry) {
    geometry = buildSpeciesIdentityGeometry(kind);
    geometries.set(kind, geometry);
  }
  return geometry;
}

/** Keep a back number clear of any rear body attachment; the barrel is front-only and quills grow around it. */
export function bodyDetailNumberX(kind: BodyDetail | undefined, originalX: number, girth = 1, forward = 0): number {
  if (!kind || kind === "barrel" || kind === "quills" || kind === "short-quills" || kind === "echidna-spines") return originalX;
  const geometry = speciesDetailGeometry(kind);
  return Math.min(originalX, geometry.boundingBox!.min.x * girth + forward - .035);
}

export function SpeciesDetail({ kind }: { kind: Detail }) {
  const geometry = speciesDetailGeometry(kind);
  return <mesh name={`species-${kind}`} geometry={geometry} material={material} dispose={null} castShadow />;
}
