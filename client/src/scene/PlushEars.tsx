import { useContext } from "react";
import * as THREE from "three";
import { Coat } from "./coat";
import { PELT } from "./toyShading";
import type {} from "@react-three/fiber";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { AnimalDef, Ear } from "../state/countries";
import { headSurfaceY, plushHeadAuthoringScale, plushHeadCenter, type PlushHeadShape } from "./plushHeadGeometry";

type Point = [number, number, number];

export type PlushCrownStyle =
  | "moose-palmate"
  | "reindeer-branched"
  | "stag-branched"
  | "axolotl-gills"
  | "oryx-straight"
  | "ibex-curved"
  | "antelope-tall"
  | "gazelle-lyre"
  | "mouflon-curved"
  | "wide-horns"
  | "swept-horns";

export interface PlushCrownSideLayout {
  root: Point;
  main: Point[];
  branches: Point[][];
}

export interface PlushCrownLayout {
  style: PlushCrownStyle;
  sides: [PlushCrownSideLayout, PlushCrownSideLayout];
}

const SPHERE = new THREE.SphereGeometry(1, 12, 10);
const TIP_SPHERE = new THREE.SphereGeometry(1, 6, 4);

function taperedSphere(topRatio: number, across = 12, rings = 10) {
  const geometry = new THREE.SphereGeometry(1, across, rings);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = THREE.MathUtils.clamp((position.getY(i) + 1) / 2, 0, 1);
    const taper = THREE.MathUtils.lerp(1, topRatio, y * y);
    position.setX(i, position.getX(i) * taper);
    position.setZ(i, position.getZ(i) * taper);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const LEAF = taperedSphere(.48);
/** A light leaf for gills, which need dozens of them. */
const FROND = taperedSphere(.3, 5, 4);
const ROUNDED_POINT = taperedSphere(.16);
const VERTEX_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0 });
const FURRY_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: PELT, metalness: 0 });
const geometryCache = new Map<string, THREE.BufferGeometry>();
const crownCache = new Map<string, THREE.BufferGeometry>();
const crownEarCache = new Map<string, THREE.BufferGeometry>();

function merge(pieces: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(pieces, false);
  pieces.forEach(piece => piece.dispose());
  if (!geometry) throw new Error("Plush ear geometry could not be merged");
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function addPiece(
  pieces: THREE.BufferGeometry[],
  source: THREE.BufferGeometry,
  color: string,
  position: Point = [0, 0, 0],
  scale: Point = [1, 1, 1],
  rotation: Point = [0, 0, 0],
) {
  let piece = source.clone();
  if (piece.index) {
    const nonIndexed = piece.toNonIndexed();
    piece.dispose();
    piece = nonIndexed;
  }
  piece.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  ));
  piece.deleteAttribute("uv");
  const tint = new THREE.Color(color);
  const colors = new Float32Array(piece.getAttribute("position").count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = tint.r;
    colors[i + 1] = tint.g;
    colors[i + 2] = tint.b;
  }
  piece.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  pieces.push(piece);
}

function addTaperedTube(
  pieces: THREE.BufferGeometry[],
  points: Point[],
  radius: number,
  color: string,
  tipRatio = .12,
) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), false, "centripetal");
  const segments = Math.max(8, (points.length - 1) * 5);
  const radialSegments = 7;
  const tube = new THREE.TubeGeometry(curve, segments, radius, radialSegments, false);
  const position = tube.getAttribute("position");
  for (let ring = 0; ring <= segments; ring++) {
    const center = curve.getPointAt(ring / segments);
    const taper = THREE.MathUtils.lerp(1, tipRatio, ring / segments);
    for (let radial = 0; radial <= radialSegments; radial++) {
      const index = ring * (radialSegments + 1) + radial;
      position.setXYZ(
        index,
        center.x + (position.getX(index) - center.x) * taper,
        center.y + (position.getY(index) - center.y) * taper,
        center.z + (position.getZ(index) - center.z) * taper,
      );
    }
  }
  tube.computeVertexNormals();
  addPiece(pieces, tube, color);
  tube.dispose();
  const tipRadius = radius * tipRatio * 1.18;
  addPiece(pieces, TIP_SPHERE, color, points.at(-1)!, [tipRadius, tipRadius, tipRadius]);
}

function mirror(points: Point[], side: -1 | 1): Point[] {
  return points.map(([x, y, z]) => [x, y, side * z]);
}

function crownStyle(def: AnimalDef): PlushCrownStyle | null {
  if (def.ear === "antlers") {
    if (def.name === "Moose") return "moose-palmate";
    if (def.name === "Reindeer") return "reindeer-branched";
    if (def.name === "Axolotl") return "axolotl-gills";
    return "stag-branched";
  }
  if (def.ear !== "horns") return null;
  if (def.name === "Oryx") return "oryx-straight";
  if (def.name === "Ibex" || def.name === "Chamois") return "ibex-curved";
  if (def.name === "Antelope") return "antelope-tall";
  if (def.name === "Gazelle") return "gazelle-lyre";
  if (def.name === "Mouflon") return "mouflon-curved";
  if (def.name === "Musk Ox" || def.name === "Water Buffalo") return "wide-horns";
  return "swept-horns";
}

const OWL_TUFT_NAMES = new Set(["Owl", "Athena's Owl"]);
/** Deer ears are broad leaves held out to the side, below the antlers. */
const SIDE_EAR_NAMES = new Set(["Deer", "Sika Deer", "Huemul"]);
const TUFTED_NAMES = new Set(["Squirrel"]);
/** Horses prick up short ears; only donkeys and onagers carry the long ones. */
const HORSE_NAMES = new Set(["Mustang", "Pony", "Zebra"]);
const AVIAN_FEATURE_ONLY_NAMES = new Set(["Rooster", "Roadrunner"]);

/** Procedural batching key: species-authored crowns must not share one `ear` bucket. */
export function plushEarTopology(def: AnimalDef) {
  if (def.name === "Sea Lion") return "sea-lion-flaps";
  if (def.name === "Panda" && def.ear === "round") return "panda-round";
  if (OWL_TUFT_NAMES.has(def.name) && def.ear === "tall") return "owl-tufts";
  if (SIDE_EAR_NAMES.has(def.name) && def.ear === "tall") return "side-leaves";
  if (HORSE_NAMES.has(def.name) && def.ear === "tall") return "horse-leaves";
  if (TUFTED_NAMES.has(def.name) && def.ear === "tall") return "tufted";
  if (def.name === "Koala") return "koala-fluff";
  if (AVIAN_FEATURE_ONLY_NAMES.has(def.name)) return "avian-feature-only";
  return crownStyle(def) ?? def.ear;
}

/** Authored centerlines; antler branches start on the main stem, gill stalks on the head itself. */
export function plushCrownLayout(def: AnimalDef): PlushCrownLayout | null {
  const style = crownStyle(def);
  if (!style) return null;
  const rootY = headSurfaceY(-.08, .32) - .035;
  let main: Point[];
  let branches: Point[][] = [];
  switch (style) {
    case "moose-palmate":
      // Stems run out sideways into one broad hand each, fingers along its upper edge.
      main = [[-.08, rootY, .30], [-.10, .48, .42], [-.11, .54, .56], [-.12, .62, .72]];
      break;
    case "reindeer-branched":
      main = [[-.08, rootY, .28], [-.18, .58, .42], [-.22, .84, .52], [-.10, 1.12, .58]];
      branches = [
        [main[0], [.10, .50, .25], [.24, .62, .22]],
        [main[1], [-.10, .68, .58], [-.02, .80, .66]],
        [main[2], [-.30, .98, .58], [-.34, 1.12, .60]],
      ];
      break;
    case "stag-branched":
      main = [[-.08, rootY, .28], [-.14, .58, .44], [-.18, .82, .56], [-.16, 1.06, .58]];
      branches = [
        [main[0], [.08, .54, .34], [.17, .70, .38]],
        [main[1], [-.06, .74, .58], [.02, .88, .66]],
        [main[2], [-.22, .94, .70], [-.22, 1.06, .78]],
      ];
      break;
    case "axolotl-gills":
      // Three feathery gills fan out behind each cheek; they are not antlers, whatever the ear slot says.
      main = [[-.10, .20, .34], [-.17, .32, .60], [-.22, .44, .84]];
      branches = [
        [[-.08, rootY - .03, .20], [-.16, .54, .40], [-.22, .74, .56]],
        [[-.10, .02, .36], [-.17, .04, .62], [-.22, .05, .86]],
      ];
      break;
    case "oryx-straight":
      main = [[-.08, rootY, .32], [-.10, .58, .42], [-.14, .85, .56], [-.18, 1.15, .72]];
      break;
    case "ibex-curved":
      main = [[-.08, rootY, .32], [-.13, .58, .40], [-.24, .78, .51], [-.34, .76, .65], [-.37, .57, .78], [-.29, .39, .84]];
      break;
    case "antelope-tall":
      main = [[-.08, rootY, .32], [-.10, .57, .40], [-.13, .77, .48], [-.15, .97, .56], [-.14, 1.13, .62]];
      break;
    case "gazelle-lyre":
      main = [[-.08, rootY, .32], [-.10, .57, .42], [-.13, .76, .53], [-.11, .95, .61], [-.04, 1.09, .56]];
      break;
    case "mouflon-curved":
      main = [[-.08, rootY, .32], [-.13, .52, .41], [-.25, .57, .57], [-.32, .43, .70], [-.25, .25, .75], [-.09, .17, .64]];
      break;
    case "wide-horns":
      main = [[-.08, rootY, .32], [-.06, .46, .43], [-.10, .43, .63], [-.08, .29, .80], [-.01, .17, .91]];
      break;
    default:
      main = [[-.08, rootY, .32], [-.05, .50, .43], [.00, .52, .58], [.09, .42, .72]];
      break;
  }
  const side = (sign: -1 | 1): PlushCrownSideLayout => {
    const sideMain = mirror(main, sign);
    const sideBranches = branches.map(branch => mirror(branch, sign));
    return { root: sideMain[0], main: sideMain, branches: sideBranches };
  };
  return { style, sides: [side(-1), side(1)] };
}

function addNaturalCrownEars(pieces: THREE.BufferGeometry[], def: AnimalDef) {
  for (const side of [-1, 1] as const) {
    if (crownStyle(def) === "wide-horns") {
      // Held out below the horn, whose root is as thick as the ear.
      addPiece(pieces, LEAF, def.fur, [-.09, .17, side * .53], [.09, .19, .11], [side * 1.5, 0, -.08]);
      addPiece(pieces, LEAF, def.accent, [-.005, .17, side * .54], [.025, .13, .07], [side * 1.5, 0, -.08]);
      continue;
    }
    addPiece(pieces, LEAF, def.fur, [-.09, .39, side * .38], [.10, .16, .13], [side * .34, 0, -.08]);
    addPiece(pieces, LEAF, def.accent, [.006, .40, side * .395], [.025, .105, .078], [side * .34, 0, -.08]);
  }
}

function crownColor(def: AnimalDef, style: PlushCrownStyle) {
  if (style === "axolotl-gills") return def.fur;
  if (def.ear === "antlers") return "#a98052";
  if (style === "wide-horns") return "#c9bea8";
  return "#b99868";
}

/** Cached, head-local antler/horn geometry used by rendering and contact tests. */
export function plushCrownGeometry(def: AnimalDef): THREE.BufferGeometry | null {
  if (def.ear !== "antlers" && def.ear !== "horns") return null;
  const key = `${def.name}:${def.ear}:${def.accent}`;
  const cached = crownCache.get(key);
  if (cached) return cached;
  const layout = plushCrownLayout(def)!;
  const pieces: THREE.BufferGeometry[] = [];
  const color = crownColor(def, layout.style);
  for (const crownSide of layout.sides) {
    const antler = def.ear === "antlers";
    const mainRadius = layout.style === "axolotl-gills" ? .078
      : layout.style === "moose-palmate" ? .105
        : antler ? .098 : layout.style === "wide-horns" ? .125 : layout.style === "swept-horns" ? .105 : .125;
    const branchRadius = layout.style === "axolotl-gills" ? .058
      : .070;
    addTaperedTube(pieces, crownSide.main, mainRadius, color, antler ? .46 : .22);
    for (const branch of crownSide.branches) addTaperedTube(pieces, branch, branchRadius, color, .44);
    if (layout.style === "moose-palmate") {
      const side = Math.sign(crownSide.root[2]) || 1;
      addPiece(pieces, SPHERE, color, [-.13, .72, side * .81], [.075, .20, .30], [-side * .42, 0, 0]);
      for (const [y, z, height, lean] of [[.84, .60, .17, -.15], [.94, .76, .20, 0], [1.00, .91, .20, .2], [.96, 1.03, .16, .45]]) {
        addPiece(pieces, ROUNDED_POINT, color, [-.13, y, side * z], [.07, height, .085], [side * lean, 0, 0]);
      }
    }
    if (layout.style === "axolotl-gills") {
      for (const stalk of [crownSide.main, ...crownSide.branches]) {
        const from = new THREE.Vector3(...stalk[0]), along = new THREE.Vector3(...stalk.at(-1)!).sub(from), tilt = Math.atan2(along.z, along.y);
        for (const [share, size] of [[.42, .095], [.60, .11], [.78, .105], [.95, .085]]) for (const lean of [-.9, .9]) {
          const at = from.clone().addScaledVector(along, share);
          const reach = new THREE.Vector3(0, Math.cos(tilt + lean), Math.sin(tilt + lean)).multiplyScalar(size * .75);
          addPiece(pieces, FROND, "#e2557f", at.add(reach).toArray(), [.032, size, .036], [tilt + lean, 0, 0]);
        }
      }
    }
  }
  const geometry = merge(pieces);
  crownCache.set(key, geometry);
  return geometry;
}

function naturalCrownEarsGeometry(def: AnimalDef) {
  const key = `${def.name}:${def.fur}:${def.accent}`;
  const cached = crownEarCache.get(key);
  if (cached) return cached;
  const pieces: THREE.BufferGeometry[] = [];
  addNaturalCrownEars(pieces, def);
  const geometry = merge(pieces);
  crownEarCache.set(key, geometry);
  return geometry;
}

function addRegularEar(
  pieces: THREE.BufferGeometry[],
  ear: Exclude<Ear, "none" | "antlers" | "horns">,
  def: AnimalDef,
  side: -1 | 1,
  headShape: PlushHeadShape,
) {
  const scale = plushHeadAuthoringScale(headShape);
  const center = plushHeadCenter(headShape);
  const seat = ([x, y, z]: Point): Point => [center[0] + x * scale[0], center[1] + y * scale[1], center[2] + z * scale[2]];
  switch (ear) {
    case "tall":
      if (OWL_TUFT_NAMES.has(def.name)) {
        // Feather tufts sweeping up and out from the brow; a second colour inside would make them a fox's ears.
        addPiece(pieces, ROUNDED_POINT, def.fur, seat([.10, .42, side * .33]), [.07, .21, .085], [side * .62, 0, .25]);
        addPiece(pieces, ROUNDED_POINT, def.fur, seat([.02, .42, side * .27]), [.06, .15, .07], [side * .42, 0, .1]);
        break;
      }
      if (SIDE_EAR_NAMES.has(def.name)) {
        addPiece(pieces, LEAF, def.fur, seat([-.10, .40, side * .47]), [.10, .27, .15], [side * 1.02, 0, -.08]);
        addPiece(pieces, LEAF, def.accent, seat([-.005, .40, side * .475]), [.028, .19, .095], [side * 1.02, 0, -.08]);
        break;
      }
      if (HORSE_NAMES.has(def.name)) {
        addPiece(pieces, LEAF, def.fur, seat([-.05, .53, side * .27]), [.11, .23, .13], [side * .14, 0, -.02]);
        addPiece(pieces, LEAF, def.accent, seat([.045, .53, side * .275]), [.028, .155, .078], [side * .14, 0, -.02]);
        break;
      }
      if (TUFTED_NAMES.has(def.name)) {
        // Short ears ending in a wisp of fur, so a squirrel never passes for a rabbit.
        addPiece(pieces, ROUNDED_POINT, def.fur, seat([-.05, .50, side * .28]), [.13, .22, .14], [side * .12, 0, -.05]);
        addPiece(pieces, ROUNDED_POINT, def.accent, seat([.055, .49, side * .285]), [.032, .13, .08], [side * .12, 0, -.05]);
        for (const lean of [-.25, .05, .35]) addPiece(pieces, FROND, "#6b3517", seat([-.05, .76, side * (.30 + lean * .08)]), [.035, .14, .035], [side * (.12 + lean), 0, -.05]);
        break;
      }
      addPiece(pieces, LEAF, def.fur, seat([-.07, .63, side * .30]), [.14, .36, .17], [side * .10, 0, -.08]);
      addPiece(pieces, LEAF, def.accent, seat([.055, .64, side * .305]), [.032, .25, .105], [side * .10, 0, -.08]);
      break;
    case "pointy":
      addPiece(pieces, ROUNDED_POINT, def.fur, seat([-.06, .59, side * .31]), [.16, .32, .18], [side * .09, 0, -.10]);
      addPiece(pieces, ROUNDED_POINT, def.accent, seat([.065, .58, side * .315]), [.035, .21, .105], [side * .09, 0, -.10]);
      break;
    case "floppy":
      // The upper edge leans into the head while the broad lower lobe falls
      // outward and below it; reversing the former tilt prevents upright ears.
      addPiece(pieces, SPHERE, def.fur, seat([-.05, .13, side * .43]), [.12, .30, .18], [-side * .48, 0, -.06]);
      addPiece(pieces, SPHERE, def.accent, seat([.06, .12, side * .44]), [.028, .21, .11], [-side * .48, 0, -.06]);
      break;
    case "round":
      if (def.name === "Koala") {
        // Big soft dishes on the sides of the head, spilling white fluff.
        addPiece(pieces, SPHERE, def.fur, seat([-.07, .30, side * .52]), [.15, .27, .27]);
        addPiece(pieces, SPHERE, "#f4f2ee", seat([.045, .29, side * .53]), [.06, .19, .19]);
        for (const [y, z] of [[.12, .60], [.18, .71], [.09, .47]]) addPiece(pieces, SPHERE, "#f4f2ee", seat([.03, y, side * z]), [.06, .09, .08]);
        break;
      }
      addPiece(pieces, SPHERE, def.name === "Panda" ? def.accent : def.fur, seat([-.07, .43, side * .34]), [.15, .17, .16]);
      addPiece(pieces, SPHERE, def.accent, seat([.065, .43, side * .345]), [.03, .105, .095]);
      break;
    case "small":
      addPiece(pieces, SPHERE, def.fur, seat([-.06, .40, side * .34]), [.12, .13, .13]);
      addPiece(pieces, SPHERE, def.accent, seat([.05, .405, side * .345]), [.025, .074, .072]);
      break;
  }
}

/** Cached, head-local geometry for ordinary authored ear types. */
export function plushEarGeometry(def: AnimalDef, headShape: PlushHeadShape = "rounded"): THREE.BufferGeometry | null {
  if (def.name === "Sea Lion" || AVIAN_FEATURE_ONLY_NAMES.has(def.name) || def.ear === "none" || def.ear === "antlers" || def.ear === "horns") return null;
  const key = `${plushEarTopology(def)}:${def.fur}:${def.accent}:${headShape}`;
  const cached = geometryCache.get(key);
  if (cached) return cached;
  const pieces: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) addRegularEar(pieces, def.ear, def, side, headShape);
  const geometry = merge(pieces);
  geometryCache.set(key, geometry);
  return geometry;
}

/** Rounded natural ears plus species-authored crowns; all resources are module cached. */
export function PlushEars({ def, headShape = "rounded" }: { def: AnimalDef; headShape?: PlushHeadShape }) {
  const earMaterial = useContext(Coat).surface === PELT ? FURRY_MATERIAL : VERTEX_MATERIAL;
  const crown = plushCrownGeometry(def);
  if (crown) return <group name={`plush-ears-${def.name}`}>
    <mesh geometry={crown} material={VERTEX_MATERIAL} dispose={null} castShadow />
    {def.name !== "Axolotl" && <mesh geometry={naturalCrownEarsGeometry(def)} material={earMaterial} dispose={null} castShadow />}
  </group>;
  const ears = plushEarGeometry(def, headShape);
  return ears ? <mesh name={`plush-ears-${def.name}`} geometry={ears} material={earMaterial} dispose={null} castShadow /> : null;
}
