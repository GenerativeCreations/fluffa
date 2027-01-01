import * as THREE from "three";
import type { LandmarkKind } from "../../state/stadiums";
import { GeometryBatch, hash, TAU } from "./geometry";

import { buildNationalLandmark, NATIONAL_LANDMARK_KINDS, type NationalLandmarkKind } from "./nationalLandmarks";

type Point = [number, number, number];
const stone = "#b3b6a5", pale = "#dad7c1", earth = "#748675", roof = "#747d76";
export const LANDMARK_KINDS: readonly LandmarkKind[] = [...NATIONAL_LANDMARK_KINDS, "sugarloaf", "pyramids", "fuji", "operahouse", "colosseum", "bigben", "matterhorn", "tablemountain", "greatwall", "tajmahal", "moai", "machupicchu", "skyline", "volcano", "windmill", "baobab", "dalahorse"];

const isNationalLandmark = (kind: LandmarkKind): kind is NationalLandmarkKind => (NATIONAL_LANDMARK_KINDS as readonly string[]).includes(kind);

/** Local origin is ground level. Placement and fog belong to the shared landscape renderer. */
export function buildLandmark(kind: LandmarkKind, night = false) {
  if (isNationalLandmark(kind)) return buildNationalLandmark(kind, night);
  const b = new GeometryBatch();
  const box = (at: Point, size: Point, color = stone, turn = 0) => b.box(at, size, color, [0, turn, 0]);
  const cone = (at: Point, r: number, h: number, color = earth, sides = 8) => b.add(new THREE.ConeGeometry(r, h, sides), color, at);
  const pillar = (at: Point, r: number, h: number, color = pale, top = r) => b.add(new THREE.CylinderGeometry(top, r, h, 6), color, at);
  const dome = (at: Point, r: number, color = pale, height = r) => b.add(new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2), color, at, [r, height, r]);
  const hill = (at: Point, scale: Point, color = earth) => b.add(new THREE.SphereGeometry(1, 8, 4), color, at, scale);
  switch (kind) {
    case "sugarloaf":
      hill([-16, 12, 0], [25, 48, 25]);
      hill([26, 3, 7], [24, 30, 25], "#8b9c8c");
      break;
    case "pyramids":
      b.add(new THREE.ConeGeometry(36, 38, 4), "#c4af82", [-27, 19, 0], [1, 1, 1], [0, Math.PI / 4, 0]);
      b.add(new THREE.ConeGeometry(26, 28, 4), "#b5a17b", [35, 14, -15], [1, 1, 1], [0, Math.PI / 4, 0]);
      // Low reclining body, forepaws and upright head distinguish the sphinx silhouette.
      box([12, 3, 32], [20, 6, 7], "#c5b18a");
      box([22, 2, 30], [13, 4, 2], "#c5b18a");
      box([22, 2, 34], [13, 4, 2], "#c5b18a");
      box([17, 9, 32], [5, 10, 6], "#c5b18a");
      break;
    case "fuji":
      cone([0, 32, 0], 64, 64, "#879595", 12);
      // Slightly wider than the rock cone at y=42 so every snowy face renders without z-fighting.
      cone([0, 53, 0], 23, 22, "#e5e6dc", 12);
      break;
    case "operahouse":
      box([0, 2, 0], [78, 4, 35], "#b6b7a1");
      for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
        const shell = new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * .75, 0, Math.PI / 2);
        b.add(shell, i % 2 ? pale : "#e5e3cf", [-24 + i * 23, 4, side * 4], [18, 24 + (i === 1 ? 9 : 0), 20], [0, side > 0 ? .4 : Math.PI + .4, -.25]);
      }
      break;
    case "colosseum": {
      const bays = 20;
      for (let i = 0; i < bays; i++) {
        const a = i / bays * TAU;
        for (let tier = 0; tier < 3; tier++) {
          // Repeated open arcade bays; gaps remain empty beneath curved lintels.
          const x = Math.cos(a) * 41, z = Math.sin(a) * 29, y = tier * 9;
          box([x, y + 3.5, z], [2.6, 7, 3], "#c6bca0", -a);
          const next = a + TAU / bays / 2;
          const vertices: number[] = [];
          for (let j = 0; j < 5; j++) {
            const a0 = j * Math.PI / 5, a1 = (j + 1) * Math.PI / 5;
            const point = (a: number, r: number) => [Math.cos(a) * r, Math.sin(a) * r, 0];
            vertices.push(...point(a0, 3.45), ...point(a0, 4.95), ...point(a1, 4.95),
              ...point(a0, 3.45), ...point(a1, 4.95), ...point(a1, 3.45));
          }
          const arch = new THREE.BufferGeometry();
          arch.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
          arch.computeVertexNormals();
          b.add(arch, "#c6bca0", [Math.cos(next) * 41, y + 5.5, Math.sin(next) * 29], [1, 1, 1], [0, Math.PI / 2 - next, 0]);
        }
      }
      // Thin horizontal courses connect the arcades without filling the openings.
      for (let tier = 0; tier < 4; tier++) b.add(new THREE.TorusGeometry(1, .04, 3, 20), "#d1c6a7", [0, tier * 9, 0], [42, 30, 30], [Math.PI / 2, 0, 0]);
      break;
    }
    case "bigben":
      box([0, 25, 0], [13, 50, 13], "#c5b995");
      box([0, 44, 0], [16, 14, 16], "#d5c9a8");
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const at: Point = [Math.sin(a) * 8.05, 45, Math.cos(a) * 8.05];
        b.add(new THREE.CircleGeometry(4.4, 12), "#e9e5cd", at, [1, 1, 1], [0, a, 0]);
        b.box([at[0] + Math.sin(a) * .05, at[1] + 1.2, at[2] + Math.cos(a) * .05], [.5, 3, .2], "#505c5b", [0, a, 0]);
        b.box([at[0] + Math.cos(a) * 1.1, at[1], at[2] - Math.sin(a) * 1.1], [2.8, .5, .3], "#505c5b", [0, a, 0]);
      }
      cone([0, 59, 0], 11, 18, roof, 4);
      pillar([0, 72, 0], .8, 12, roof, .15);
      break;
    case "matterhorn": {
      const mountain = new THREE.BufferGeometry();
      mountain.setAttribute("position", new THREE.Float32BufferAttribute([
        -35, 0, 25, 6, 78, -4, 35, 0, 22,
        35, 0, 22, 6, 78, -4, 27, 0, -25,
        27, 0, -25, 6, 78, -4, -32, 0, -26,
        -32, 0, -26, 6, 78, -4, -35, 0, 25,
      ], 3)); mountain.computeVertexNormals();
      b.add(mountain, "#8a9694");
      cone([5, 69, -3], 10, 20, "#e6e8dd", 4);
      break;
    }
    case "tablemountain":
      box([0, 24, 0], [110, 48, 37], "#829080");
      box([0, 48, 0], [106, 3, 35], "#a1ad98");
      hill([-61, 0, 4], [25, 25, 30], "#8e9c87");
      hill([63, 0, 0], [26, 31, 27], "#8e9c87");
      break;
    case "greatwall":
      for (let i = 0; i < 8; i++) {
        const x = -84 + i * 24, y = 15 + Math.sin(i * 1.2) * 8;
        hill([x, -3, 0], [32, y + 9, 27]);
        box([x, y + 3, 0], [25, 7, 7], "#bbb49b");
        for (const side of [-1, 1]) box([x, y + 7, side * 3], [25, 2, 1], "#d0c6ab");
        if (i % 2 === 0) {
          box([x, y + 8, 0], [11, 15, 11], "#b8ad92");
          cone([x, y + 17, 0], 10, 5, roof, 4);
        }
      }
      break;
    case "tajmahal":
      box([0, 2, 0], [78, 4, 60], pale);
      box([0, 16, 0], [34, 24, 30], "#e0ddca");
      dome([0, 28, 0], 17, "#e8e5d2", 20);
      cone([0, 50, 0], 2, 8, pale, 6);
      for (const x of [-30, 30]) for (const z of [-22, 22]) {
        pillar([x, 22, z], 3, 40, pale, 2.4);
        dome([x, 42, z], 4, pale, 5);
        cone([x, 48, z], 1, 4, pale, 5);
      }
      for (const x of [-19, 19]) { box([x, 14, 0], [12, 20, 20], pale); dome([x, 24, 0], 7); }
      box([0, 12, 15.1], [9, 16, .1], "#8b9791");
      break;
    case "moai":
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 22, h = 25 + i * 5;
        box([x, 3, 0], [17, 6, 12], "#8e9486");
        box([x, h / 2 + 3, 0], [10, h, 10], "#90988b");
        box([x, h * .83, 5.2], [10.8, 2.5, 3], "#7b857c");
        box([x, h * .65, 6.3], [2.8, 7, 3.5], "#a0a697");
        box([x, h * .4, 5.6], [7, 1.2, 1.5], "#707d75");
        for (const sign of [-1, 1]) box([x + sign * 5.7, h * .65, 0], [1.5, 10, 3], "#7e897e");
      }
      break;
    case "machupicchu":
      cone([12, 35, -24], 34, 70, earth, 7);
      for (let i = 0; i < 5; i++) box([-10, 2 + i * 3, 18 - i * 10], [80 - i * 8, 4, 14], i % 2 ? "#a0a486" : "#818e74");
      for (let i = 0; i < 8; i++) {
        const row = i % 3;
        box([-36 + i * 9, 6 + row * 3, 18 - row * 10], [6, 6, 7], "#b2b29a");
      }
      break;
    case "skyline":
      for (let i = 0; i < 9; i++) {
        const h = 20 + hash(i + 20) * 60, x = -64 + i * 16;
        box([x, h / 2, (i % 2) * 8], [12, h, 12], ["#7f8f97", "#98a4a3", "#718592"][i % 3]);
        for (let j = 1; j < 4; j++) box([x, h * j / 4, 6.1 + (i % 2) * 8], [9, 1.2, .1], night ? "#e6c985" : "#bbcbd0");
        if (i % 3 === 0) pillar([x, h + 5, (i % 2) * 8], .5, 10, pale, .1);
      }
      break;
    case "volcano":
      b.add(new THREE.CylinderGeometry(12, 53, 52, 10), "#899286", [0, 26, 0]);
      b.add(new THREE.CircleGeometry(11, 10), "#555f59", [0, 52.05, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
      b.add(new THREE.CircleGeometry(5, 8), "#c98461", [0, 52.1, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
      break;
    case "windmill":
      pillar([0, 16, 0], 10, 32, "#b8b7a1", 6);
      cone([0, 37, 0], 11, 12, "#897f70", 6);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + .45;
        b.box([Math.sin(a) * 12, 29 + Math.cos(a) * 12, 8], [3.5, 25, 1], "#d5cfb4", [0, 0, -a]);
      }
      box([0, 5, 9], [4, 10, 1], "#737c70");
      break;
    case "baobab":
      pillar([0, 16, 0], 9, 32, "#a8987b", 6);
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU;
        const x = Math.cos(a) * 12, z = Math.sin(a) * 12;
        b.box([x / 2, 31, z / 2], [3, 16, 3], "#a8987b", [Math.sin(a) * .8, 0, -Math.cos(a) * .8]);
        hill([x, 39, z], [13, 7, 12], "#83946a");
      }
      break;
    case "dalahorse":
      box([0, 16, 0], [26, 15, 10], "#ba6456");
      b.box([14, 26, 0], [9, 23, 9], "#ba6456", [0, 0, -.4]);
      box([21, 36, 0], [15, 9, 10], "#ba6456");
      for (const x of [-9, 9]) for (const z of [-3, 3]) box([x, 7, z], [4, 14, 3], "#ba6456");
      for (const z of [-3, 3]) cone([17, 42, z], 2.2, 6, "#ba6456", 4);
      b.box([-15, 20, 0], [3, 15, 4], "#ba6456", [0, 0, -.5]);
      for (const z of [-5.1, 5.1]) {
        box([-2, 19, z], [15, 7, .2], "#d8bd75");
        box([-2, 19, z + Math.sign(z) * .12], [9, 3, .2], "#7e9b92");
      }
      break;
    default: {
      const never: never = kind;
      throw new Error(`Unknown landmark: ${never}`);
    }
  }
  return b.finish();
}
