import { describe, expect, test } from "bun:test";
import * as THREE from "../client/node_modules/three/build/three.module.js";
import { ANIMALS } from "../client/src/state/countries";
import { resolveAnimalAnatomy } from "../client/src/scene/animalAnatomy";
import { birdFaceMaskSurfaceOffsets } from "../client/src/scene/BirdFace";
import { buildCoatHeadGeometry, type CoatHeadStyle } from "../client/src/scene/coatMarkingsGeometry";
import {
  plushCrownGeometry,
  plushCrownLayout,
  plushEarTopology,
  plushEarGeometry,
} from "../client/src/scene/PlushEars";
import {
  plushFaceTransitionLayout,
  plushFishHeadFinLayout,
  plushFishMouthLayout,
  plushHookedBillTipLayout,
  plushReptileNostrilLayout,
} from "../client/src/scene/PlushSpecies";
import {
  headSurfaceX,
  PLUSH_HEAD_GEOMETRY,
  PLUSH_HEAD_RADIUS,
  PLUSH_HEAD_SIZE,
  plushBrowX,
  plushBrowY,
  plushBrowHalfSpan,
  plushHeadDistance,
  plushHeadDistanceForShape,
  plushHeadGeometry,
  plushHeadSurfaceX,
  plushHeadSurfaceY,
  plushHeadSurfaceYaw,
  plushHeadSurfaceZ,
  type PlushHeadShape,
} from "../client/src/scene/plushHeadGeometry";
import { resolvePlushProfile } from "../client/src/scene/plushProfiles";

const CORE = PLUSH_HEAD_SIZE.map(size => size / 2 - PLUSH_HEAD_RADIUS);

function insideHead(x: number, y: number, z: number, tolerance = 1e-6) {
  const dx = Math.max(Math.abs(x) - CORE[0], 0);
  const dy = Math.max(Math.abs(y) - CORE[1], 0);
  const dz = Math.max(Math.abs(z) - CORE[2], 0);
  return Math.hypot(dx, dy, dz) <= PLUSH_HEAD_RADIUS + tolerance;
}

function verticesInside(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    if (insideHead(position.getX(i), position.getY(i), position.getZ(i))) count++;
  }
  return count;
}

function distance(a: readonly number[], b: readonly number[]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe("generic plush head", () => {
  test("keeps the authored face plane and exact outer bounds while rounding the corners", () => {
    const box = PLUSH_HEAD_GEOMETRY.boundingBox!;
    for (const [actual, expected] of box.min.toArray().map((value, i) => [value, [-.42, -.4, -.44][i]])) {
      expect(actual).toBeCloseTo(expected, 6);
    }
    for (const [actual, expected] of box.max.toArray().map((value, i) => [value, [.42, .4, .44][i]])) {
      expect(actual).toBeCloseTo(expected, 6);
    }
    // Eyes stay on a near-flat face, while cheeks and crown curve away with no box corners.
    expect(headSurfaceX(.14, .2)).toBeGreaterThan(.38);
    expect(headSurfaceX(.14, -.2)).toBeGreaterThan(.38);
    expect(headSurfaceX(.3, .3)).toBeLessThan(.25);
    expect(headSurfaceX(.33, .33)).toBeNaN();
  });

  test("analytic surface agrees with rays against the actual rounded geometry", () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(PLUSH_HEAD_GEOMETRY, material);
    mesh.updateMatrixWorld(true);
    for (const [y, z] of [[0, 0], [.14, .2], [.3, .3], [.34, .24]]) {
      const hit = new THREE.Raycaster(
        new THREE.Vector3(1, y, z),
        new THREE.Vector3(-1, 0, 0),
      ).intersectObject(mesh, false)[0];
      expect(hit, `ray y=${y} z=${z}`).toBeDefined();
      expect(Math.abs(hit.point.x - headSurfaceX(y, z)), `ray y=${y} z=${z}`).toBeLessThan(.012);
    }
    material.dispose();
  });
});

describe("family plush heads", () => {
  const shapes: PlushHeadShape[] = ["avian", "raptor", "wader", "reptile", "crocodilian", "turtle", "fish", "seal", "whale"];

  test("use cached non-box volumes with distinct silhouette proportions", () => {
    const boxes = new Map(shapes.map(shape => [shape, plushHeadGeometry(shape).boundingBox!]));
    for (const shape of shapes) {
      const geometry = plushHeadGeometry(shape);
      expect(plushHeadGeometry(shape), `${shape}: cached`).toBe(geometry);
      expect(geometry, `${shape}: not generic cube`).not.toBe(PLUSH_HEAD_GEOMETRY);
      expect(geometry.getAttribute("position").count, `${shape}: bounded mesh`).toBeLessThan(500);
    }
    const extent = (shape: PlushHeadShape, axis: "x" | "y" | "z") => boxes.get(shape)!.max[axis] - boxes.get(shape)!.min[axis];
    expect(extent("avian", "y")).toBeGreaterThan(extent("fish", "y") + .18);
    expect(extent("crocodilian", "z")).toBeGreaterThan(extent("wader", "z") + .12);
    expect(extent("whale", "x")).toBeGreaterThan(extent("seal", "x") + .04);
    expect(extent("seal", "y")).toBeGreaterThan(extent("reptile", "y") + .08);
  });

  test("analytic family surfaces agree with rays against the rendered meshes", () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const shape of shapes) {
      const mesh = new THREE.Mesh(plushHeadGeometry(shape), material);
      mesh.updateMatrixWorld(true);
      for (const [y, z] of [[0, 0], [.10, .12], [-.12, -.16]] as const) {
        const surface = plushHeadSurfaceX(shape, y, z);
        expect(surface, `${shape}: finite surface`).not.toBeNaN();
        const hit = new THREE.Raycaster(new THREE.Vector3(1, y, z), new THREE.Vector3(-1, 0, 0)).intersectObject(mesh, false)[0];
        expect(hit, `${shape}: ray y=${y} z=${z}`).toBeDefined();
        expect(Math.abs(hit.point.x - surface), `${shape}: analytic ray agreement`).toBeLessThan(.016);
      }
      const profileSurface = plushHeadSurfaceZ(shape, 0, .05);
      const profileHit = new THREE.Raycaster(new THREE.Vector3(0, .05, 1), new THREE.Vector3(0, 0, -1)).intersectObject(mesh, false)[0];
      expect(profileHit, `${shape}: profile ray`).toBeDefined();
      expect(Math.abs(profileHit.point.z - profileSurface), `${shape}: profile analytic agreement`).toBeLessThan(.016);
    }
    material.dispose();
  });

  test("duplicated sphere seams and poles share finite analytic unit normals", () => {
    for (const shape of shapes) {
      const geometry = plushHeadGeometry(shape);
      const positions = geometry.getAttribute("position");
      const normals = geometry.getAttribute("normal");
      const coincident = new Map<string, number[]>();
      for (let i = 0; i < positions.count; i++) {
        const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
        expect(Number.isFinite(length), `${shape}:${i}: finite normal`).toBe(true);
        expect(length, `${shape}:${i}: unit normal`).toBeCloseTo(1, 5);
        const key = [positions.getX(i), positions.getY(i), positions.getZ(i)].map(value => value.toFixed(5)).join(":");
        const group = coincident.get(key) ?? [];
        group.push(i); coincident.set(key, group);
      }
      const duplicated = [...coincident.values()].filter(group => group.length > 1);
      expect(duplicated.length, `${shape}: seam/pole groups`).toBeGreaterThanOrEqual(3);
      for (const group of duplicated) {
        const first = new THREE.Vector3(normals.getX(group[0]), normals.getY(group[0]), normals.getZ(group[0]));
        for (const index of group.slice(1)) {
          const other = new THREE.Vector3(normals.getX(index), normals.getY(index), normals.getZ(index));
          expect(first.dot(other), `${shape}: coincident normal`).toBeGreaterThan(.99999);
        }
      }
    }
  });

  test("every requested registry family selects a shaped head with seated eyes and brows", () => {
    const targetFamilies = new Set([
      "otter", "monotreme", "reptile", "sea-turtle", "tortoise", "cetacean", "pinniped", "fish",
      "toucan", "penguin", "parrot", "ratite", "wader", "bird", "hummingbird", "hornbill", "specialist-bird",
    ]);
    const targets = Object.values(ANIMALS).filter(def => targetFamilies.has(resolvePlushProfile(def).family));
    expect(targets).toHaveLength(74);
    for (const def of targets) {
      const profile = resolvePlushProfile(def);
      expect(profile.headShape, def.name).not.toBe("rounded");
      if (resolveAnimalAnatomy(def)) continue;
      const y = profile.eyeY ?? .14;
      const z = profile.eyeSpacing ?? .2;
      const eyeX = profile.eyeX ?? plushHeadSurfaceX(profile.headShape, y, z);
      expect(Math.abs(plushHeadDistanceForShape(profile.headShape, eyeX, y, z)), `${def.name}: eye surface`).toBeLessThan(1e-8);
      const browY = plushBrowY(y, true, false, profile.headShape, z);
      const browX = plushBrowX(browY, z, false, profile.headShape, y);
      const yaw = plushHeadSurfaceYaw(profile.headShape, y, z);
      const rayRadius = 1 / Math.hypot(Math.cos(yaw) / (.135 * .54), Math.sin(yaw) / (.135 * .82));
      const eyeShellX = eyeX + rayRadius * Math.sqrt(1 - ((browY - y) / (.135 * .91)) ** 2);
      expect(browX - eyeShellX, `${def.name}: brow eye-shell lift`).toBeCloseTo(.006, 8);
      const span = plushBrowHalfSpan(profile.headShape);
      for (const end of [-1, 1]) {
        const sample = span * .75;
        const endX = browX + end * Math.sin(yaw) * sample;
        const endZ = z + end * Math.cos(yaw) * sample;
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        const localRadius = .045 * Math.sqrt(1 - .75 ** 2);
        const rearX = endX - cos * localRadius;
        const rearZ = endZ + sin * localRadius;
        const dx = rearX - eyeX, dz = rearZ - z;
        const localX = cos * dx - sin * dz;
        const localZ = sin * dx + cos * dz;
        const eyeVolume = (localX / (.135 * .54)) ** 2 + ((browY - y) / (.135 * .91)) ** 2 + (localZ / (.135 * .82)) ** 2;
        const headDistance = plushHeadDistanceForShape(profile.headShape, rearX, browY, rearZ);
        expect(eyeVolume < 1 || headDistance < 0, `${def.name}: brow rear overlaps eye or head`).toBe(true);
      }
      const eyeYaw = plushHeadSurfaceYaw(profile.headShape, y, z);
      const eyeSpan = .135 * .82;
      for (const end of [-1, 1]) {
        const endX = eyeX + end * Math.sin(eyeYaw) * eyeSpan;
        const endZ = z + end * Math.cos(eyeYaw) * eyeSpan;
        expect(Math.abs(plushHeadDistanceForShape(profile.headShape, endX, y, endZ)), `${def.name}: eye edge`).toBeLessThan(.04);
      }
    }
  });

  test("bill, reptile, fish and dolphin transition volumes cross the cranium seam", () => {
    for (const key of ["robin", "macaw", "heron", "alligator", "koi", "dolphin"] as const) {
      const def = ANIMALS[key];
      const profile = resolvePlushProfile(def);
      const bridge = plushFaceTransitionLayout(def, profile)!;
      expect(bridge, key).toBeDefined();
      const rear = bridge.at[0] - bridge.size[0];
      const front = bridge.at[0] + bridge.size[0];
      expect(plushHeadDistanceForShape(profile.headShape, rear, bridge.at[1], bridge.at[2]), `${key}: bridge enters head`).toBeLessThan(-.015);
      expect(plushHeadDistanceForShape(profile.headShape, front, bridge.at[1], bridge.at[2]), `${key}: bridge emerges`).toBeGreaterThan(.015);
    }
  });

  test("hooked bird tip continues forward and sweeps down from its buried base", () => {
    const tip = plushHookedBillTipLayout();
    const axisX = -Math.sin(tip.rotate[2]);
    const axisY = Math.cos(tip.rotate[2]);
    expect(axisX).toBeGreaterThan(.8);
    expect(axisY).toBeLessThan(-.45);
    const halfLength = tip.size[1] / 2;
    const base = [tip.at[0] - axisX * halfLength, tip.at[1] - axisY * halfLength];
    const apex = [tip.at[0] + axisX * halfLength, tip.at[1] + axisY * halfLength];
    expect(Math.hypot(base[0] - .72, base[1] + .055), "base overlaps yellow bill").toBeLessThan(.06);
    expect(apex[0], "hook reaches forward").toBeGreaterThan(.90);
    expect(apex[1], "hook curves down").toBeLessThan(-.19);
  });

  test("fish mouth cavity is recessed behind its lip and the crown fin is a sail seated behind the brow", () => {
    const mouth = plushFishMouthLayout();
    const profile = resolvePlushProfile(ANIMALS.koi);
    const muzzle = plushFaceTransitionLayout(ANIMALS.koi, profile)!;
    const muzzleFront = muzzle.at[0] + muzzle.size[0];
    const lipFront = mouth.lipAt[0] + mouth.lipSize[2] * .24;
    const cavityFront = mouth.cavityAt[0] + mouth.cavitySize[0];
    expect(cavityFront, "dark cavity clears the fur muzzle").toBeGreaterThan(muzzleFront + .005);
    expect(cavityFront).toBeLessThan(lipFront - .015);
    const fin = plushFishHeadFinLayout(profile);
    expect(fin.at[0]).toBeLessThan(-.15);
    expect(fin.size[0]).toBeGreaterThan(fin.size[1] * 1.5);
    expect(fin.size[2]).toBeLessThanOrEqual(.07);
    const crown = plushHeadSurfaceY(profile.headShape, fin.at[0], 0);
    expect(fin.at[1] - fin.size[1]).toBeLessThan(crown + .005);
  });

  test("reptile nostrils follow and overlap each authored upper-jaw ellipsoid", () => {
    for (const key of ["alligator", "iguana", "monitor", "komododragon", "tuatara", "gecko"] as const) {
      const def = ANIMALS[key];
      const profile = resolvePlushProfile(def);
      const nostrils = plushReptileNostrilLayout(def, profile);
      expect(nostrils, key).toHaveLength(2);
      for (const nostril of nostrils) {
        const surface = nostril.at.map((value, axis) => value - nostril.normal[axis] * .006) as [number, number, number];
        const normalized = surface.map((value, axis) => (value - nostril.jawAt[axis]) / nostril.jawSize[axis]);
        expect(Math.abs(normalized[0] ** 2 + normalized[1] ** 2 + normalized[2] ** 2 - 1), `${key}: center sits on upper jaw`).toBeLessThan(1e-10);
        const back = nostril.at.map((value, axis) => value - nostril.normal[axis] * .02) as [number, number, number];
        const backNormalized = back.map((value, axis) => (value - nostril.jawAt[axis]) / nostril.jawSize[axis]);
        expect(backNormalized[0] ** 2 + backNormalized[1] ** 2 + backNormalized[2] ** 2, `${key}: nostril overlaps jaw`).toBeLessThan(1);
      }
      expect(Math.sign(nostrils[0].at[2])).toBe(-1);
      expect(Math.sign(nostrils[1].at[2])).toBe(1);
    }
  });
});

describe("rounded-head surface attachments", () => {
  test("closed coat-head overlays straddle the nearest rounded surface without floating", () => {
    const styles: CoatHeadStyle[] = ["spots", "stripes", "patch", "panda-mask", "spectacles", "tanuki-mask"];
    for (const style of styles) {
      const geometry = buildCoatHeadGeometry(style);
      const position = geometry.getAttribute("position");
      const offsets: number[] = [];
      for (let i = 0; i < position.count; i++) {
        offsets.push(plushHeadDistance(position.getX(i), position.getY(i), position.getZ(i)));
      }
      expect(offsets.length, style).toBeGreaterThan(0);
      expect(Math.min(...offsets), style).toBeLessThan(-.004);
      expect(Math.max(...offsets), style).toBeGreaterThan(.004);
      expect(Math.min(...offsets), style).toBeGreaterThan(-.04);
      expect(Math.max(...offsets), style).toBeLessThan(.04);
      geometry.dispose();
    }
  });

  test("open Badger patches sit entirely outside the rounded head", () => {
    for (const style of ["badger-mask", "honey-badger-mantle"] as const) {
      const geometry = buildCoatHeadGeometry(style);
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        const offset = plushHeadDistance(position.getX(i), position.getY(i), position.getZ(i));
        expect(offset, style).toBeGreaterThan(.001);
        expect(offset, style).toBeLessThan(.02);
      }
      geometry.dispose();
    }
  });

  test("bird masks use their selected curved-surface contract while bills remain separate", () => {
    for (const kind of ["generic", "raptor", "puffin", "pelican"] as const) {
      const offsets = birdFaceMaskSurfaceOffsets(kind)!;
      expect(offsets.min, kind).toBeLessThan(-.004);
      expect(offsets.max, kind).toBeGreaterThan(.004);
      expect(offsets.min, kind).toBeGreaterThan(-.04);
      expect(offsets.max, kind).toBeLessThan(.04);
    }
    expect(birdFaceMaskSurfaceOffsets("kiwi")).toBeUndefined();
  });

  test("patterned requested families reproject onto their selected head instead of the old cube", () => {
    const cases = [
      ["spots", "crocodilian"], ["stripes", "reptile"], ["patch", "fish"],
      ["spots", "seal"], ["patch", "whale"], ["spots", "avian"],
    ] as const;
    for (const [style, shape] of cases) {
      const geometry = buildCoatHeadGeometry(style, shape);
      const positions = geometry.getAttribute("position");
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < positions.count; i++) {
        const offset = plushHeadDistanceForShape(shape, positions.getX(i), positions.getY(i), positions.getZ(i));
        min = Math.min(min, offset); max = Math.max(max, offset);
        expect(Math.abs(offset), `${style}:${shape}: attached`).toBeLessThan(.04);
      }
      expect(min, `${style}:${shape}: enters fur`).toBeLessThan(0);
      expect(max, `${style}:${shape}: remains visible`).toBeGreaterThan(0);
      geometry.dispose();
    }
  });
});

describe("plush ears and crowns", () => {
  test("ordinary authored ears are cached rounded geometry seated into the actual head", () => {
    for (const key of ["hare", "fox", "bulldog", "bear", "boar"] as const) {
      const geometry = plushEarGeometry(ANIMALS[key])!;
      expect(plushEarGeometry(ANIMALS[key]), key).toBe(geometry);
      expect(verticesInside(geometry), key).toBeGreaterThan(40);
      const box = geometry.boundingBox!;
      expect(box.min.x, key).toBeGreaterThan(-.25);
      expect(box.max.x, key).toBeLessThan(.12);
      expect(box.min.y, key).toBeGreaterThan(-.2);
      expect(box.max.y, key).toBeLessThan(1);
      expect(Math.max(Math.abs(box.min.z), Math.abs(box.max.z)), key).toBeLessThan(.7);
    }
    expect(plushEarGeometry(ANIMALS.toucan)).toBeNull();
  });

  test("bird and marine ears move with the selected ovoid head and retain real overlap", () => {
    for (const key of ["owl", "athenaowl", "otter"] as const) {
      const profile = resolvePlushProfile(ANIMALS[key]);
      const geometry = plushEarGeometry(ANIMALS[key], profile.headShape)!;
      const position = geometry.getAttribute("position");
      let inside = 0;
      for (let i = 0; i < position.count; i++) {
        if (plushHeadDistanceForShape(profile.headShape, position.getX(i), position.getY(i), position.getZ(i)) <= 0) inside++;
      }
      expect(inside, `${key}: actual shaped-head contact`).toBeGreaterThan(200);
    }
  });

  test("floppy lobes hang below the head sides while retaining broad head contact", () => {
    for (const [key, def] of Object.entries(ANIMALS).filter(([, animal]) => animal.ear === "floppy")) {
      const geometry = plushEarGeometry(def)!;
      const box = geometry.boundingBox!;
      expect(verticesInside(geometry), `${key}: head contact`).toBeGreaterThan(500);
      expect(box.min.y, `${key}: hanging lower edge`).toBeLessThan(-.12);
      expect(box.max.y, `${key}: no upright tip`).toBeLessThan(.42);
      expect(Math.max(Math.abs(box.min.z), Math.abs(box.max.z)), `${key}: side lobe`).toBeGreaterThan(.62);
    }
  });

  test("Panda owns a black round-ear topology and geometry cache entry", () => {
    const panda = plushEarGeometry(ANIMALS.panda)!;
    const bear = plushEarGeometry(ANIMALS.bear)!;
    expect(plushEarTopology(ANIMALS.panda)).toBe("panda-round");
    expect(plushEarTopology(ANIMALS.bear)).toBe("round");
    expect(panda).not.toBe(bear);
    const color = panda.getAttribute("color");
    for (let i = 0; i < color.count; i++) {
      expect(Math.max(color.getX(i), color.getY(i), color.getZ(i))).toBeLessThan(.011);
    }
  });

  test("stable animal identities select visibly distinct crown centerlines with intersecting branches", () => {
    const expected = {
      moose: "moose-palmate",
      reindeer: "reindeer-branched",
      stag: "stag-branched",
      axolotl: "axolotl-gills",
      oryx: "oryx-straight",
      ibex: "ibex-curved",
      antelope: "antelope-tall",
      gazelle: "gazelle-lyre",
      mouflon: "mouflon-curved",
      muskox: "wide-horns",
      waterbuffalo: "wide-horns",
      bull: "swept-horns",
      bison: "swept-horns",
    } as const;
    for (const [key, style] of Object.entries(expected)) {
      const layout = plushCrownLayout(ANIMALS[key])!;
      expect(layout.style, key).toBe(style);
      expect(plushEarTopology(ANIMALS[key]), key).toBe(style);
      for (const side of layout.sides) {
        expect(side.root, key).toEqual(side.main[0]);
        expect(Math.sign(side.root[2]) * (side.main.at(-1)![2] - side.root[2]), key).toBeGreaterThan(.2);
        if (ANIMALS[key].ear === "horns") {
          const xTravel = Math.abs(side.main.at(-1)![0] - side.root[0]);
          const zTravel = Math.abs(side.main.at(-1)![2] - side.root[2]);
          expect(zTravel, key).toBeGreaterThan(xTravel);
        }
        for (const branch of side.branches) {
          // An antler branches off its own stem; each gill grows from inside the head.
          if (style === "axolotl-gills") expect(plushHeadDistance(...branch[0]), key).toBeLessThan(0);
          else expect(side.main.some(point => distance(point, branch[0]) < 1e-12), key).toBe(true);
        }
      }
    }
  });

  test("actual crown meshes contact the rounded head and stay inside a plush visual budget", () => {
    for (const key of ["moose", "reindeer", "stag", "axolotl", "oryx", "ibex", "antelope", "gazelle", "mouflon", "muskox", "waterbuffalo", "bull", "bison"] as const) {
      const geometry = plushCrownGeometry(ANIMALS[key])!;
      expect(plushCrownGeometry(ANIMALS[key]), key).toBe(geometry);
      expect(verticesInside(geometry), `${key}: head contact`).toBeGreaterThan(20);
      expect(geometry.getAttribute("position").count, key).toBeLessThan(10_500);
      const box = geometry.boundingBox!;
      expect(box.min.x, key).toBeGreaterThan(-.45);
      // Only the forward brow tines of a stag or reindeer reach out over the face.
      expect(box.max.x, key).toBeLessThan(key === "stag" || key === "reindeer" ? .31 : .15);
      expect(box.min.y, key).toBeGreaterThan(key === "axolotl" ? -.15 : .08);
      expect(box.max.y, key).toBeLessThan(1.25);
      expect(Math.max(Math.abs(box.min.z), Math.abs(box.max.z)), key).toBeLessThan(key === "moose" ? 1.15 : 1.05);
    }
  });

  test("failed atlas crowns have solid tubes and authored silhouettes in the actual meshes", () => {
    for (const key of ["ibex", "antelope", "gazelle", "bull", "bison"] as const) {
      const geometry = plushCrownGeometry(ANIMALS[key])!;
      const position = geometry.getAttribute("position");
      const sample = plushCrownLayout(ANIMALS[key])!.sides[1].main[1];
      const xs: number[] = [];
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(position.getY(i) - sample[1]) < .035 && Math.abs(position.getZ(i) - sample[2]) < .13) {
          xs.push(position.getX(i));
        }
      }
      expect(xs.length, `${key}: sampled tube`).toBeGreaterThan(40);
      expect(Math.max(...xs) - Math.min(...xs), `${key}: visible thickness`).toBeGreaterThan(.13);
    }

    const stag = plushCrownGeometry(ANIMALS.stag)!;
    const stagBox = stag.boundingBox!;
    expect(stagBox.max.y - stagBox.min.y).toBeGreaterThan(.7);
    expect(stagBox.max.z - stagBox.min.z).toBeGreaterThan(1.2);

    const moose = plushCrownGeometry(ANIMALS.moose)!;
    const moosePosition = moose.getAttribute("position");
    for (const side of [-1, 1] as const) {
      for (const [y, z] of [[.98, .62], [1.1, .76], [1.15, .87], [1.08, .96]] as const) {
        let nearest = Infinity;
        for (let i = 0; i < moosePosition.count; i++) {
          nearest = Math.min(nearest, Math.hypot(moosePosition.getY(i) - y, moosePosition.getZ(i) - side * z));
        }
        expect(nearest, `moose palm finger y=${y} z=${side * z}`).toBeLessThan(.06);
      }
    }

    const axolotl = plushCrownGeometry(ANIMALS.axolotl)!;
    const axolotlBox = axolotl.boundingBox!;
    expect(axolotlBox.max.z - axolotlBox.min.z).toBeGreaterThan(1.5);
    expect(axolotlBox.max.y - axolotlBox.min.y).toBeGreaterThan(.45);
  });
});


test("both owl identities have low seated feather tufts distinct from tall rabbit ears", () => {
  const owl = plushEarGeometry(ANIMALS.owl)!;
  const athenaOwl = plushEarGeometry(ANIMALS.athenaowl)!;
  const hare = plushEarGeometry({ ...ANIMALS.athenaowl, name: "Hare" })!;
  expect(plushEarTopology(ANIMALS.owl)).toBe("owl-tufts");
  expect(plushEarTopology(ANIMALS.athenaowl)).toBe("owl-tufts");
  expect(owl).not.toBe(hare);
  expect(athenaOwl).not.toBe(hare);
  expect(owl.boundingBox!.max.y).toBeLessThan(.70);
  expect(athenaOwl.boundingBox!.max.y).toBeLessThan(.70);
  expect(hare.boundingBox!.max.y - owl.boundingBox!.max.y).toBeGreaterThan(.25);
  expect(verticesInside(owl)).toBeGreaterThan(40);
  expect(verticesInside(athenaOwl)).toBeGreaterThan(40);
});

test("avian comb and head-tuft identities do not retain duplicate mammal ears", () => {
  for (const key of ["rooster", "roadrunner"] as const) {
    expect(plushEarTopology(ANIMALS[key]), key).toBe("avian-feature-only");
    expect(plushEarGeometry(ANIMALS[key]), key).toBeNull();
  }
});


test("Sea Lion leaves natural ears to its side flaps instead of adding a second pair", () => {
  expect(plushEarTopology(ANIMALS.sealion)).toBe("sea-lion-flaps");
  expect(plushEarGeometry(ANIMALS.sealion)).toBeNull();
});
