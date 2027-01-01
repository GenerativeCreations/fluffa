import * as THREE from "three";
import { GeometryBatch, TAU } from "./geometry";

export const NATIONAL_LANDMARK_KINDS = ["obelisk", "eiffel", "gate", "sagrada", "belem", "atomium", "ntower", "dubrovnik", "lamano", "andes", "cntower", "kasbah", "algiers", "hagia", "parthenon", "wawel", "longhouses", "moher", "milford", "wat", "borobudur", "torch"] as const;
export type NationalLandmarkKind = typeof NATIONAL_LANDMARK_KINDS[number];
type Point = [number, number, number];

/** Deliberately simplified postcard silhouettes, grounded at y=0, merged into one submission. */
export function buildNationalLandmark(kind: NationalLandmarkKind, night = false) {
  const b = new GeometryBatch();
  const ivory = "#ded9bd", stone = "#a9b3a2", dark = "#6c807c", red = "#b47d61", gold = "#d3b66f";
  const box = (p: Point, s: Point, c = ivory) => b.box(p, s, c);
  const cylinder = (p: Point, bottom: number, top: number, height: number, c = ivory, sides = 8) => b.add(new THREE.CylinderGeometry(top, bottom, height, sides), c, p);
  const cone = (p: Point, r: number, h: number, c = ivory, sides = 8) => b.add(new THREE.ConeGeometry(r, h, sides), c, p);
  const dome = (p: Point, r: number, h: number, c = ivory) => b.add(new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2), c, p, [r, h, r]);
  const beam = (a: Point, z: Point, width: number, c = dark) => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...z), direction = end.clone().sub(start);
    const geometry = new THREE.CylinderGeometry(width, width, direction.length(), 4);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    b.add(geometry, c, start.add(end).multiplyScalar(.5).toArray() as Point);
  };
  const peak = (x: number, z: number, radius: number, height: number, c = stone) => cone([x, height / 2, z], radius, height, c, 5);
  const battlements = (x: number, z: number, width: number, y: number, c = ivory) => {
    for (let i = 0; i < 5; i++) box([x - width / 2 + (i + .5) * width / 5, y, z], [width / 8, 3, 3], c);
  };
  const minaret = (x: number, z: number, height: number) => {
    cylinder([x, height / 2, z], 2.7, 1.8, height, ivory);
    cylinder([x, height * .72, z], 3.7, 3.7, 2, ivory);
    cone([x, height + 5, z], 3, 10, dark);
  };
  switch (kind) {
    case "obelisk":
      box([0, 2, 0], [34, 4, 24], stone);
      cylinder([0, 39, 0], 7, 4.4, 74, ivory, 4);
      cone([0, 81, 0], 4.4, 10, ivory, 4);
      box([0, 10, 5], [2.2, 7, .3], dark);
      break;
    case "eiffel":
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        beam([x * 26, 0, z * 26], [x * 12, 34, z * 12], 2.1);
        beam([x * 12, 34, z * 12], [x * 5, 67, z * 5], 1.5);
        beam([x * 5, 67, z * 5], [0, 98, 0], 1);
        beam([x * 26, 0, z * 26], [-x * 12, 34, z * 12], .6);
        beam([x * 12, 34, z * 12], [-x * 5, 67, z * 5], .5);
      }
      box([0, 34, 0], [32, 3, 32], dark);
      box([0, 67, 0], [16, 2, 16], dark);
      cylinder([0, 102, 0], .65, .25, 10, dark);
      break;
    case "gate":
      box([0, 1, 0], [88, 2, 28], stone);
      for (const x of [-32, -19, -6, 6, 19, 32]) for (const z of [-7, 7]) cylinder([x, 14, z], 2.5, 2.5, 26);
      box([0, 29, 0], [80, 6, 24]);
      box([0, 34, 0], [54, 4, 18]);
      // Quadriga silhouette: four horses and central chariot above the broad colonnade.
      for (const x of [-7.5, -2.5, 2.5, 7.5]) {
        box([x, 40, 1], [3, 5, 10], dark); box([x, 44, 5], [2.5, 7, 3], dark);
        for (const z of [-2, 4]) box([x, 37, z], [1.8, 4, 2], dark);
      }
      box([0, 40, -8], [12, 6, 5], dark);
      break;
    case "sagrada":
      box([0, 10, 0], [48, 20, 32]);
      for (const x of [-20, -8, 8, 20]) for (const z of [-12, 12]) {
        const h = 40 + (Math.abs(x) === 8 ? 14 : 0);
        cylinder([x, h / 2, z], 4.5, 1.8, h);
        dome([x, h, z], 2.4, 4, gold);
        for (let y = 20; y < h - 5; y += 9) box([x, y, z + 2.8], [1.2, 5, .2], dark);
      }
      cone([0, 46, 0], 10, 52, ivory, 8);
      box([0, 76, 0], [2.5, 12, 2.5]); box([0, 77, 0], [10, 2.5, 2.5]);
      break;
    case "belem":
      box([0, 3, 0], [58, 6, 38], stone);
      box([0, 11, 0], [50, 16, 32]);
      box([-9, 27, -5], [23, 42, 22]);
      battlements(-9, 7, 24, 49);
      battlements(0, 16, 50, 20);
      for (const x of [-24, 24]) for (const z of [-15, 15]) {
        cylinder([x, 16, z], 3.5, 3.5, 12); dome([x, 22, z], 4.5, 4);
      }
      for (const y of [20, 30, 40]) for (const x of [-15, -3]) box([x, y, 6.1], [3, 5, .2], dark);
      break;
    case "atomium": {
      const nodes: Point[] = [[0, 37, 0]];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) nodes.push([x * 22, 37 + y * 22, z * 22]);
      for (let i = 1; i < nodes.length; i++) {
        beam(nodes[0], nodes[i], 1.3, stone);
        for (let j = i + 1; j < nodes.length; j++) if (nodes[i].filter((v, axis) => v !== nodes[j][axis]).length === 1) beam(nodes[i], nodes[j], 1.3, stone);
      }
      for (const p of nodes) b.add(new THREE.SphereGeometry(7, 8, 5), "#c6d1cd", p);
      for (const x of [-22, 22]) beam([x, 0, 22], [x, 15, 22], 1.8, stone);
      break;
    }
    case "ntower":
    case "cntower": {
      const cn = kind === "cntower";
      cylinder([0, 32, 0], cn ? 7 : 5, 3, 64, stone, cn ? 3 : 8);
      cylinder([0, 63, 0], cn ? 14 : 11, cn ? 11 : 11, cn ? 9 : 15, ivory);
      cylinder([0, 65, 0], cn ? 14.2 : 11.2, cn ? 14.2 : 11.2, 3, night ? "#e7a7c3" : "#7a949d");
      cylinder([0, 81, 0], 2, .6, 30, ivory);
      if (cn) cylinder([0, 50, 0], 5, 8, 8, stone);
      else { box([0, 1, 0], [42, 2, 26], stone); cylinder([0, 74, 0], 4, 4, 2, gold); }
      break;
    }
    case "dubrovnik":
      // Honey-coloured sea walls on a rocky foot, with the old town's roofs packed inside and out.
      box([0, 5, 0], [92, 10, 40], "#b3a684");
      box([0, 14, 15], [92, 18, 5], "#dccb9e"); box([0, 22, 17.6], [92, 1.2, .8], "#b9a578");
      for (let i = 0; i < 16; i++) box([-43 + i * 5.7, 24.6, 15], [3.1, 3.2, 3.4], "#e4d5ab");
      for (let i = 0; i < 9; i++) box([-34 + i * 8.5, 16, 17.6], [.9, 3.4, .5], "#6f6248");
      for (const x of [-42, 42]) {
        cylinder([x, 21, 10], 11.4, 10, 32, "#d6c597", 16); cylinder([x, 38, 10], 11, 11.6, 3, "#e4d5ab", 16);
        for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; box([x + Math.cos(a) * 10.4, 41, 10 + Math.sin(a) * 10.4], [2.6, 3, 2.6], "#e4d5ab"); }
        for (const side of [-4, 4]) box([x + side, 27, 19.6], [1.1, 4.4, .8], "#6f6248");
      }
      for (let i = 0; i < 7; i++) { const h = 13 + (i * 5) % 7; box([-33 + i * 11, 10 + h / 2, -5], [9.4, h, 13], i % 2 ? "#efe3c4" : "#e6cfa4"); b.add(new THREE.ConeGeometry(1, 1, 4), i % 3 ? "#c9623f" : "#b9543a", [-33 + i * 11, 13 + h, -5], [8.4, 6, 11], [0, Math.PI / 4, 0]); }
      // A bell tower over the roofs.
      box([8, 32, -4], [6.4, 30, 6.4], "#eadcb6"); box([8, 42, -.7], [2.4, 4.4, .4], "#6f6248"); dome([8, 47, -4], 3.6, 4.6, "#7d9a8c");
      // Harbour houses and cypresses at the foot, the part a match camera sees most.
      for (let i = 0; i < 13; i++) {
        const x = -60 + i * 10, z = 27 + (i * 7) % 9, h = 6 + (i * 5) % 5;
        box([x, h / 2, z], [8.2, h, 8], ["#f0dfba", "#e8c79b", "#f3e9d2", "#dfb596"][i % 4]);
        b.add(new THREE.ConeGeometry(1, 1, 4), i % 3 ? "#cb6a45" : "#b85a3e", [x, h + 1.7, z], [7.2, 3.6, 7], [0, Math.PI / 4, 0]);
        for (const side of [-2, 2]) box([x + side, h * .58, z + 4.05], [1.3, 1.9, .2], i % 2 ? "#5f7f78" : "#6d6a58");
        if (i % 2) { cone([x + 5, 6.5, z + 3], 1.7, 13, "#4d6f45", 7); cone([x - 5.4, 5, z + 4.6], 1.5, 10, "#5a7d4b", 7); }
      }
      break;
    case "lamano":
      // Five separated fingers emerge from the sand; this is a sculpture, not a full standing hand.
      for (let i = 0; i < 5; i++) {
        const h = [20, 34, 41, 37, 29][i], x = -24 + i * 12;
        cylinder([x, h / 2, 0], 4.4, 3.3, h, ivory);
        dome([x, h, 0], 3.3, 4, ivory);
      }
      break;
    case "andes":
      peak(-50, -10, 40, 62); peak(0, 0, 45, 88, "#7f9586"); peak(48, -18, 40, 71, "#97a797");
      cone([0, 81, 0], 8.2, 14, ivory, 5);
      break;
    case "kasbah":
      for (let row = 0; row < 3; row++) {
        box([0, 3 + row * 6, -row * 12], [90 - row * 20, 6, 38], "#a78467");
        for (const x of [-1, 1]) {
          const px = x * (36 - row * 10), y = row * 6;
          box([px, y + 18, -row * 12], [13, 30, 13], red);
          battlements(px, -row * 12 + 6, 13, y + 34, red);
        }
      }
      box([0, 14, 13], [54, 22, 6], red); battlements(0, 13, 54, 27, red);
      box([0, 12, 16.1], [9, 15, .2], "#755f50");
      break;
    case "algiers":
      for (let row = 0; row < 4; row++) {
        box([0, 3 + row * 5, -row * 12], [85 - row * 9, 6, 28], stone);
        for (let i = 0; i < 5 - row; i++) {
          const x = (i - (4 - row) / 2) * 17;
          box([x, row * 5 + 12, -row * 12], [15, 18, 14], i % 2 ? ivory : "#e4e0d0");
          box([x, row * 5 + 22, -row * 12], [15.5, 2, 14.5], ivory);
          box([x, row * 5 + 12, -row * 12 + 7.1], [2, 5, .2], dark);
        }
      }
      box([28, 25, -7], [8, 50, 8]); dome([-21, 23, 0], 10, 7);
      break;
    case "hagia":
      box([0, 12, 0], [52, 24, 42], "#b6a595");
      cylinder([0, 28, 0], 20, 20, 8, stone); dome([0, 32, 0], 22, 17, dark);
      for (const x of [-27, 27]) { box([x, 11, 0], [16, 22, 28], "#b6a595"); dome([x, 22, 0], 14, 10, dark); }
      for (const x of [-39, 39]) for (const z of [-27, 27]) minaret(x, z, 49 + (z < 0 ? 5 : 0));
      break;
    case "parthenon":
      box([0, 4, 0], [82, 8, 50], stone); box([0, 9, 0], [72, 2, 40]);
      for (let i = 0; i < 8; i++) for (const z of [-16, 16]) cylinder([-30 + i * 60 / 7, 21, z], 2, 1.8, 22);
      for (const x of [-30, 30]) for (const z of [-6, 6]) cylinder([x, 21, z], 2, 1.8, 22);
      box([0, 33, 0], [72, 4, 40]);
      b.add(new THREE.CylinderGeometry(1, 1, 1, 3, 1, false, Math.PI / 2), ivory, [0, 38, 0], [9, 72, 24], [0, 0, Math.PI / 2]);
      break;
    case "wawel":
      box([0, 12, 0], [75, 24, 34], "#c3aa8e");
      for (const x of [-31, 31]) { box([x, 25, 0], [15, 50, 18], red); cone([x, 57, 0], 13, 18, "#668675", 4); }
      box([0, 27, 0], [43, 7, 35], red);
      box([7, 34, -8], [12, 34, 13]); dome([7, 51, -8], 9, 13, gold); cone([7, 67, -8], 2, 7, gold);
      break;
    case "longhouses":
      peak(-62, -22, 34, 64); peak(65, -33, 40, 79, "#8ba093");
      for (const x of [-24, 17]) {
        box([x, 7, 8], [24, 14, 42], "#866f5b");
        for (const side of [-1, 1]) b.box([x + side * 8, 20, 8], [21, 2, 47], "#777c66", [0, 0, -side * Math.PI / 4]);
      }
      break;
    case "moher":
      for (let i = 0; i < 6; i++) {
        const h = 32 + i * 5, x = -65 + i * 26;
        box([x, h / 2, -i * 7], [28, h, 30], i % 2 ? "#889384" : "#727f76");
        box([x, h + 1, -i * 7], [28, 2, 30], "#819b72");
      }
      cylinder([-8, 50, -21], 4, 4, 12, stone);
      break;
    case "milford":
      peak(-60, -10, 46, 88, "#6a8677"); peak(62, -25, 50, 106, "#83988a");
      peak(-98, -45, 36, 66, "#9ba99a");
      // Open center retains the distant water channel between the sheer green walls.
      break;
    case "wat":
      box([0, 2, 0], [82, 4, 52], ivory);
      for (let tier = 0; tier < 3; tier++) {
        box([0, 10 + tier * 9, 0], [50 - tier * 12, 12, 30 - tier * 6], ivory);
        for (const side of [-1, 1]) b.box([side * (14 - tier * 3), 18 + tier * 9, 0], [35 - tier * 7, 2, 38 - tier * 6], tier % 2 ? gold : red, [0, 0, -side * .5]);
      }
      for (const x of [-32, 32]) { cylinder([x, 14, -10], 9, 4, 28, gold); cone([x, 39, -10], 5, 28, gold); }
      cone([0, 52, 0], 5, 25, gold);
      break;
    case "borobudur":
      for (let tier = 0; tier < 5; tier++) box([0, 2 + tier * 4, 0], [86 - tier * 10, 4, 86 - tier * 10], tier % 2 ? stone : dark);
      for (let tier = 0; tier < 3; tier++) {
        const r = 24 - tier * 7, y = 22 + tier * 5;
        cylinder([0, y, 0], r + 4, r + 4, 5, stone, 12);
        for (let i = 0; i < 8; i++) {
          const x = Math.cos(i * TAU / 8) * r, z = Math.sin(i * TAU / 8) * r;
          b.add(new THREE.SphereGeometry(1, 6, 3, 0, TAU, 0, Math.PI / 2), dark, [x, y + 2.5, z], [3, 4, 3]); cone([x, y + 7, z], 1.4, 3, dark, 6);
        }
      }
      dome([0, 34.5, 0], 9, 11, dark); cone([0, 49.5, 0], 2.5, 8, dark);
      break;
    case "torch":
      cylinder([0, 22, 0], 9, 5, 44, stone, 10);
      cylinder([0, 56, 0], 5, 13, 24, stone, 10);
      cylinder([0, 74, 0], 13, 8, 12, ivory, 10);
      cylinder([0, 67, 0], 13.2, 13.2, 2, night ? "#f0cb8e" : gold, 10);
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; beam([Math.cos(a) * 8, 80, Math.sin(a) * 8], [Math.cos(a) * 10, 92, Math.sin(a) * 10], .8, gold); }
      box([0, 1, 0], [40, 2, 28], stone);
      break;
    default: { const never: never = kind; throw new Error(`Unknown national landmark: ${never}`); }
  }
  return b.finish();
}
