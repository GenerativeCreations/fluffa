import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { projectToPlushHeadFront } from "./plushHeadGeometry";
import type { BodyDetail, HeadDetail } from "./speciesIdentity";

type Point = [number, number, number];
type Detail = HeadDetail | BodyDetail | "streamers";

/** A smooth horn, antler or bill: a tube along the points that narrows to a blunt tip. */
export function taperedTube(points: readonly Point[], radius: number, rings = 10, sides = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  const tube = new THREE.TubeGeometry(curve, rings, radius, sides, false), p = tube.getAttribute("position");
  for (let ring = 0; ring <= rings; ring++) {
    const center = curve.getPointAt(ring / rings), taper = 1 - ring / rings * .94;
    for (let side = 0; side <= sides; side++) {
      const index = ring * (sides + 1) + side;
      p.setXYZ(index, center.x + (p.getX(index) - center.x) * taper, center.y + (p.getY(index) - center.y) * taper, center.z + (p.getZ(index) - center.z) * taper);
    }
  }
  tube.deleteAttribute("uv"); tube.computeVertexNormals();
  return tube;
}

/** Length, root and tip colour of each spiny animal's quills. */
const QUILLS = {
  "hedgehog-quills": [.30, "#4d3d2c", "#f0e2c6"],
  "long-quills": [.46, "#2a221b", "#f4ead2"],
  "echidna-quills": [.30, "#33261b", "#e9b64e"],
} as const;

/** One vertex-colored mesh per animated attachment; no kit-colored surfaces are baked in. */
export function buildSpeciesIdentityGeometry(detail: Detail): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, color: string, position: Point = [0, 0, 0], scale: Point = [1, 1, 1], rotation: Point = [0, 0, 0]) => {
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    if (piece !== geometry) geometry.dispose();
    piece.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
    piece.deleteAttribute("uv");
    const tint = new THREE.Color(color), colors = new Float32Array(piece.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) { colors[i] = tint.r; colors[i + 1] = tint.g; colors[i + 2] = tint.b; }
    piece.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    pieces.push(piece);
  };
  const sphere = (at: Point, scale: Point, color: string, rotation: Point = [0, 0, 0]) => add(new THREE.SphereGeometry(1, 10, 8), color, at, scale, rotation);
  const curvedTaper = (points: Point[], radius: number, color: string) => add(taperedTube(points, radius), color);
  /** A tapering spine whose colour runs from a dark root to a pale tip. */
  const quill = (seat: THREE.Vector3, out: THREE.Vector3, length: number, root: string, tip: string) => {
    const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out));
    add(new THREE.ConeGeometry(.058, length, 6, 2, true), root, seat.clone().addScaledVector(out, length * .5 - .03).toArray(), [1, 1, 1], [turn.x, turn.y, turn.z]);
    const piece = pieces.at(-1)!, at = piece.getAttribute("position"), colors = piece.getAttribute("color"), dark = new THREE.Color(root), pale = new THREE.Color(tip), point = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
      const along = point.fromBufferAttribute(at, i).sub(seat).dot(out) / length, tint = dark.clone().lerp(pale, THREE.MathUtils.smoothstep(along, .25, .8));
      colors.setXYZ(i, tint.r, tint.g, tint.b);
    }
  };
  switch (detail) {
    case "ivory-tusks":
      for (const sign of [-1, 1]) curvedTaper([[.45, -.25, sign * .30], [.71, -.40, sign * .40], [1.03, -.29, sign * .44], [1.13, -.03, sign * .44]], .105, "#f5e8ca");
      break;
    case "gold-trim":
      // Ceremonial forehead trim belongs to this species; national shirts remain interchangeable.
      add(new THREE.TorusGeometry(.39, .035, 5, 14, Math.PI), "#d4af37", [.34, .12, 0], [1, 1, 1], [0, Math.PI / 2, 0]);
      sphere([.48, .34, 0], [.04, .09, .06], "#e8c869");
      break;
    case "eagle-crest":
      for (let i = 0; i < 3; i++) sphere([-.13 - i * .14, .41 + i * .045, 0], [.15, .26 - i * .03, .14], "#f5f0de", [0, 0, -.55 - i * .15]);
      break;
    case "young-antlers":
      // A first pair with one fork each, so nobody mistakes a deer for a donkey.
      for (const sign of [-1, 1]) {
        curvedTaper([[-.04, .36, sign * .15], [-.08, .62, sign * .21], [-.13, .80, sign * .31], [-.10, .98, sign * .38]], .115, "#a8825a");
        curvedTaper([[-.07, .58, sign * .20], [.05, .72, sign * .23], [.09, .86, sign * .22]], .085, "#b8946a");
      }
      break;
    case "tern-cap":
      // The black cap comes down to the eyes, like a bathing cap.
      sphere([-.03, .20, 0], [.425, .285, .405], "#1b1a20", [0, 0, -.16]);
      break;
    case "tero-crest":
      sphere([.02, .34, 0], [.24, .10, .13], "#1f1f24", [0, 0, -.2]);
      for (const [sign, rise] of [[-1, .50], [1, .60]] as const) curvedTaper([[-.10, .38, sign * .03], [-.34, rise, sign * .06], [-.66, rise + .10, sign * .09]], .05, "#1f1f24");
      break;
    case "owl-discs":
      for (const sign of [-1, 1]) {
        add(projectToPlushHeadFront(new THREE.SphereGeometry(1, 14, 10).scale(.030, .315, .235).translate(.414, .06, sign * .205), .42, "raptor"), "#5d4630");
        add(projectToPlushHeadFront(new THREE.SphereGeometry(1, 14, 10).scale(.042, .265, .195).translate(.414, .06, sign * .200), .42, "raptor"), "#f1e4c8");
      }
      break;
    case "condor-ruff":
      // Two rows of overlapping feathers, like a fur collar on an old film star.
      for (let i = 0; i < 36; i++) {
        const turn = (i % 18 + (i < 18 ? 0 : .5)) / 18 * Math.PI * 2, low = i < 18;
        sphere([Math.cos(turn) * (low ? .35 : .30) - .03, low ? -.45 : -.37, Math.sin(turn) * (low ? .36 : .31)], [.055, .12, .075], i % 3 ? "#f6f1e6" : "#e2dac9", [0, -turn, .55]);
      }
      for (let i = 0; i < 3; i++) sphere([.30 - i * .13, .42 + (i === 1 ? .05 : 0), 0], [.10, .11, .05], "#a8655c");
      break;
    case "goose-chinstrap":
      for (const sign of [-1, 1]) add(projectToPlushHeadFront(new THREE.SphereGeometry(1, 12, 9).scale(.045, .17, .115).translate(.414, -.17, sign * .29), .42, "avian"), "#f7f4ec");
      break;
    case "robin-face":
      add(projectToPlushHeadFront(new THREE.SphereGeometry(1, 16, 12).scale(.026, .26, .30).translate(.414, -.10, 0), .42, "avian"), "#e2662c");
      break;
    case "crane-cap":
      sphere([.10, .37, 0], [.25, .12, .23], "#cf2b2b", [0, 0, -.35]);
      break;
    case "scale-cap":
      // Overlapping plates from the brow over to the nape, each row tucked under the one in front like roof tiles.
      for (let row = 0; row < 6; row++) {
        const back = 1.08 + row * .37, across = row % 2 ? [-1.5, -.5, .5, 1.5] : [-1, 0, 1];
        for (const side of across) {
          const lean = side * (row === 0 ? .44 : .5), out = new THREE.Vector3(Math.cos(back) * Math.cos(lean), Math.sin(back) * Math.cos(lean), Math.sin(lean));
          const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), out));
          add(new THREE.SphereGeometry(1, 8, 6), (row + Math.round(side + 1.5)) % 2 ? "#c0a573" : "#86683a", [out.x * .47 - .02, out.y * .53, out.z * .47], [.06, .17, .15], [turn.x, turn.y, turn.z]);
        }
      }
      break;
    case "dark-mane":
      for (let i = 0; i < 7; i++) {
        const turn = .95 + i * .33;
        sphere([Math.cos(turn) * .42 - .06, Math.sin(turn) * .50 + .03, 0], [.13, .19 - i * .008, .08], i % 2 ? "#2c2522" : "#3a302b", [0, 0, turn - Math.PI / 2]);
      }
      break;
    case "barrel":
      add(new THREE.TorusGeometry(.35, .035, 5, 14), "#6b4730", [.02, 1.10, 0], [1, 1.36, 1], [Math.PI / 2, 0, 0]);
      add(new THREE.CylinderGeometry(.15, .15, .42, 10), "#ad7b43", [.52, .97, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
      for (const sign of [-1, 1]) add(new THREE.TorusGeometry(.155, .022, 5, 10), "#594c3f", [.52, .97, sign * .135]);
      break;
    case "shell":
      // A domed back with a pale rim and raised plates; the number sits on its outer face.
      sphere([-.40, .60, 0], [.40, .60, .58], "#5b5a3c");
      add(new THREE.TorusGeometry(1, .085, 7, 28), "#d9c48d", [-.40, .60, 0], [.60, .62, .60], [0, Math.PI / 2, 0]);
      for (const [y, z, size] of [[.60, 0, 1], [.94, 0, .84], [.26, 0, .84], [.79, .30, .84], [.79, -.30, .84], [.41, .30, .84], [.41, -.30, .84]] as const) {
        const ny = (y - .60) / .60, nz = z / .58, nx = Math.sqrt(1 - ny * ny - nz * nz);
        const out = new THREE.Vector3(-nx / .40, ny / .60, nz / .58).normalize(), turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out));
        add(new THREE.CylinderGeometry(.115 * size, .175 * size, .075, 6), size === 1 ? "#b59a5c" : "#9c8650", [-.40 - nx * .40, y, z], [1, 1, 1], [turn.x, turn.y, turn.z]);
      }
      break;
    case "rhino-horn":
      add(new THREE.ConeGeometry(.105, .44, 8), "#d3c7ad", [.66, .26, 0], [1, 1, 1], [0, 0, -.2]);
      add(new THREE.ConeGeometry(.075, .20, 8), "#c4b89f", [.39, .34, 0]);
      break;
    case "hump":
      sphere([-.38, 1.04, 0], [.30, .47, .42], "#c8a86a");
      break;
    case "hedgehog-quills":
    case "long-quills":
    case "echidna-quills": {
      // A coat of quills from the brow over to the nape, longest at the crown, each row filling the gaps of the last.
      const [length, root, tip] = QUILLS[detail];
      for (let row = 0; row < 8; row++) {
        const back = 1.02 + row * .31, count = row % 2 ? 7 : 6, reach = length * (row === 0 ? .62 : row > 6 ? .8 : 1);
        for (let i = 0; i < count; i++) {
          const lean = (i - (count - 1) / 2) / 3.1 * 1.18;
          const out = new THREE.Vector3(Math.cos(back) * Math.cos(lean), Math.sin(back) * Math.cos(lean), Math.sin(lean));
          const seat = out.clone().multiply(new THREE.Vector3(.40, .39, .42));
          quill(seat, out.add(new THREE.Vector3(-.55, row > 4 ? -.85 : row > 2 ? -.15 : .1, 0)).normalize(), reach, root, tip);
        }
      }
      break;
    }
    case "quills":
    case "short-quills":
    case "echidna-spines": {
      // Over the shoulders and down both flanks, leaving the shirt number clear in the middle.
      const [length, root, tip] = QUILLS[detail === "quills" ? "long-quills" : detail === "short-quills" ? "hedgehog-quills" : "echidna-quills"];
      for (const side of [-1, 1]) for (let row = 0; row < 6; row++) for (let i = 0; i < 3; i++) {
        const z = side * (.33 + i * .085), y = .18 + row * .145 + i % 2 * .07;
        quill(new THREE.Vector3(-.37 + i * .08, y, z), new THREE.Vector3(-.8, .55, side * (.45 + i * .3)).normalize(), length, root, tip);
      }
      for (let i = 0; i < 6; i++) quill(new THREE.Vector3(-.28, .96, (i - 2.5) * .15), new THREE.Vector3(-.8, .7, (i - 2.5) * .22).normalize(), length, root, tip);
      break;
    }
    case "scales":
      sphere([-.37, .63, 0], [.38, .61, .54], "#856d45");
      for (let row = 0; row < 3; row++) for (const side of [-1, 0, 1]) {
        add(new THREE.SphereGeometry(1, 8, 5), (row + side) % 2 ? "#ac9160" : "#6a5026", [-.69 + Math.abs(side) * .10, .29 + row * .29, side * .29], [.085, .20, .20]);
      }
      break;
    case "streamers":
      for (const sign of [-1, 1]) {
        curvedTaper([[-.25, .18, sign * .12], [-.65, .04, sign * .17], [-1.11, -.16, sign * .22], [-1.55, -.24, sign * .30]], .065, "#143e36");
        sphere([-1.32, -.22, sign * .27], [.30, .065, .095], "#205648", [0, 0, .13]);
      }
      break;
    default: throw new RangeError(`Unknown animal identity detail: ${detail}`);
  }
  const geometry = mergeGeometries(pieces, false)!;
  pieces.forEach(piece => piece.dispose());
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}
