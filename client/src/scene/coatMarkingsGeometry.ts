import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  headSurfaceX,
  headSurfaceY,
  plushHeadAuthoringScale,
  plushHeadCenter,
  plushHeadSurfaceZ,
  projectToPlushHeadFront,
  type PlushHeadShape,
} from "./plushHeadGeometry";

export type CoatHeadStyle = "spots" | "stripes" | "patch" | "panda-mask" | "spectacles" | "tanuki-mask" | "badger-mask" | "honey-badger-mantle" | "cow-patches" | "red-panda-mask" | "koi-patches";
export type CoatForearmStyle = "spots" | "stripes" | "patch";

type Point = [number, number, number];

function transformed(geometry: THREE.BufferGeometry, position: Point, scale: Point, rotation: Point = [0, 0, 0]) {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  ));
  geometry.deleteAttribute("uv");
  return geometry;
}

function merged(pieces: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(pieces, false);
  pieces.forEach(piece => piece.dispose());
  if (!geometry) throw new Error("Coat marking geometry could not be merged");
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Keep every marking vertex at its authored distance from the old flat face,
 * but measure that distance from the new rounded surface at the vertex's y/z.
 * This bends broad stripes and masks around both head axes instead of merely
 * moving their centers and leaving their outer edges floating.
 */
function projectedToHead(geometry: THREE.BufferGeometry, shape: PlushHeadShape) {
  return projectToPlushHeadFront(geometry, .42, shape);
}

/**
 * Build one open, tessellated ellipse directly on the head surface. Closed
 * flattened solids fold their hidden back faces through the rounded head;
 * this disc has only the outward-facing skin and enough subdivisions that
 * triangle chords remain outside the actual curved volume.
 */
function surfaceEllipse(
  rings: number,
  segments: number,
  point: (radius: number, angle: number) => Point,
  reverseWinding = false,
) {
  const vertices: number[] = [...point(0, 0)];
  for (let ring = 1; ring <= rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      vertices.push(...point(ring / rings, segment / segments * Math.PI * 2));
    }
  }

  const indices: number[] = [];
  const triangle = (a: number, b: number, c: number) => {
    if (reverseWinding) indices.push(a, c, b);
    else indices.push(a, b, c);
  };
  for (let segment = 0; segment < segments; segment++) {
    triangle(0, 1 + segment, 1 + (segment + 1) % segments);
  }
  for (let ring = 2; ring <= rings; ring++) {
    const inner = 1 + (ring - 2) * segments;
    const outer = 1 + (ring - 1) * segments;
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      triangle(inner + segment, outer + segment, outer + next);
      triangle(inner + segment, outer + next, inner + next);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// The rendered RoundedBox is faceted slightly outside the analytic surface at
// some corners. This lift clears that approximation while staying below the
// existing .025-.028 marking thickness used elsewhere.
const PATCH_LIFT = .018;

function badgerBand(side: -1 | 1) {
  const tilt = side * .18;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  return surfaceEllipse(6, 24, (radius, angle) => {
    const localY = Math.cos(angle) * .265 * radius;
    const localZ = Math.sin(angle) * .105 * radius;
    const y = .07 + localY * cos - localZ * sin;
    const z = side * .175 + localY * sin + localZ * cos;
    const x = headSurfaceX(y, z);
    if (!Number.isFinite(x)) throw new RangeError("Badger mask falls outside the plush face");
    return [x + PATCH_LIFT, y, z];
  });
}

function honeyBadgerMantle() {
  return surfaceEllipse(7, 32, (radius, angle) => {
    const x = -.01 + Math.cos(angle) * .38 * radius;
    const z = Math.sin(angle) * .38 * radius;
    const y = headSurfaceY(x, z);
    if (!Number.isFinite(y)) throw new RangeError("Honey Badger mantle falls outside the plush crown");
    return [x, y + PATCH_LIFT, z];
  }, true);
}

/** Carry patterned fur around both exposed cheeks without adding mesh submissions. */
function patternedSides(pieces: THREE.BufferGeometry[], shape: PlushHeadShape) {
  const copies: THREE.BufferGeometry[] = [];
  const scale = plushHeadAuthoringScale(shape);
  const center = plushHeadCenter(shape);
  for (const piece of pieces) {
    for (const side of [-1, 1]) {
      const cheek = piece.clone();
      const position = cheek.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        // The head is slightly narrower along X than Z. Keep the authored pattern
        // inside its rounded cross-section, and preserve its surface thickness.
        const x = center[0] + position.getZ(i) * .9 * scale[0];
        const y = center[1] + position.getY(i) * scale[1];
        const z = side * (plushHeadSurfaceZ(shape, x, y) + (position.getX(i) - .42) * scale[2]);
        if (!Number.isFinite(z)) throw new RangeError("Coat falls outside the plush cheek");
        position.setXYZ(i, x, y, z);
      }
      // Swapping axes reflects one cheek; reverse its triangle winding too.
      if (side === 1) {
        const index = cheek.getIndex()!;
        for (let i = 0; i < index.count; i += 3) {
          const b = index.getX(i + 1);
          index.setX(i + 1, index.getX(i + 2));
          index.setX(i + 2, b);
        }
      }
      position.needsUpdate = true;
      cheek.computeVertexNormals();
      copies.push(cheek);
    }
    copies.push(projectedToHead(piece, shape));
  }
  return merged(copies);
}

/** Geometry is local to the existing generic 0.84 x 0.8 x 0.88 head. */
export function buildCoatHeadGeometry(style: CoatHeadStyle, shape: PlushHeadShape = "rounded"): THREE.BufferGeometry {
  const sphere = (at: Point, scale: Point) => transformed(new THREE.SphereGeometry(1, 8, 6), at, scale);
  switch (style) {
    case "spots":
      return patternedSides([
        sphere([.414, .25, -.16], [.026, .095, .105]),
        sphere([.417, -.05, .27], [.024, .075, .085]),
        sphere([.414, -.25, -.20], [.025, .085, .10]),
      ], shape);
    case "stripes":
      return patternedSides([.25, .02, -.22].map(y =>
        transformed(new THREE.BoxGeometry(1, 1, 1, 1, 1, 8), [.421, y, 0], [.026, .065, .70]),
      ), shape);
    case "patch":
      return merged([projectedToHead(sphere([.414, -.08, 0], [.027, .21, .29]), shape)]);
    case "panda-mask":
      return merged([
        projectedToHead(sphere([.414, .13, .205], [.028, .17, .145]), shape),
        projectedToHead(sphere([.414, .13, -.205], [.028, .17, .145]), shape),
      ]);
    case "spectacles":
      return merged([-.205, .205].map(z => projectedToHead(transformed(
        new THREE.TorusGeometry(.145, .025, 6, 16),
        [.426, .13, z],
        [1, 1, 1],
        [0, Math.PI / 2, 0],
      ), shape)));
    case "tanuki-mask":
      return merged([
        projectedToHead(sphere([.414, .13, .205], [.028, .15, .19]), shape),
        projectedToHead(sphere([.414, .13, -.205], [.028, .15, .19]), shape),
        projectedToHead(sphere([.420, .10, 0], [.024, .075, .15]), shape),
      ]);
    case "cow-patches":
      // One eye, one side of the crown and a saddle on the nape; never the same left and right.
      return merged([
        projectedToHead(sphere([.414, .13, .20], [.028, .185, .175]), shape),
        sphere([.13, .17, .235], [.265, .24, .225]),
        sphere([-.16, .20, -.24], [.27, .24, .24]),
        sphere([-.25, -.02, .22], [.22, .23, .24]),
      ]);
    case "koi-patches":
      // The cap and saddle of a show koi, sunk into the head so only soft-edged blooms show.
      return merged([sphere([.06, .10, .10], [.27, .225, .22]), sphere([-.27, .06, -.17], [.235, .215, .235]), sphere([.20, -.06, -.265], [.14, .115, .095])]);
    case "red-panda-mask":
      // White brows and cheeks, the face every red panda is known by.
      return merged([-1, 1].flatMap(side => [
        projectedToHead(sphere([.418, .265, side * .18], [.026, .05, .09]), shape),
        projectedToHead(sphere([.418, -.09, side * .275], [.028, .12, .095]), shape),
      ]));
    case "badger-mask":
      // Two tall bands follow the brow, eyes and lower cheeks. Their inward
      // edges stop well short of z=0 so the animal's pale fur forms the
      // characteristic center blaze without another material or draw call.
      return merged([badgerBand(-1), badgerBand(1)]);
    case "honey-badger-mantle":
      // The pale dorsal mantle crosses the entire crown and drops toward the
      // forehead and nape, leaving the face, muzzle, forearms and tail dark.
      return merged([honeyBadgerMantle()]);
  }
}

/** Geometry is local to the existing generic fur forearm centered at y=-0.6. */
export function buildCoatForearmGeometry(style: CoatForearmStyle): THREE.BufferGeometry {
  const sphere = (at: Point, scale: Point) => transformed(new THREE.SphereGeometry(1, 8, 6), at, scale);
  switch (style) {
    case "spots":
      return merged([
        sphere([.112, -.52, .045], [.018, .070, .060]),
        sphere([.112, -.67, -.045], [.018, .060, .055]),
      ]);
    case "stripes":
      return merged([-.52, -.67].map(y => transformed(
        new THREE.TorusGeometry(.112, .017, 5, 12),
        [0, y, 0],
        [1, 1, 1],
        [Math.PI / 2, 0, 0],
      )));
    case "patch":
      return merged([sphere([.112, -.61, 0], [.018, .15, .10])]);
  }
}
