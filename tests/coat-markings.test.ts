import { expect, test } from "bun:test";
import * as THREE from "../client/node_modules/three/build/three.module.js";
import { PLUSH_HEAD_GEOMETRY, plushHeadDistance } from "../client/src/scene/plushHeadGeometry";
import { ANIMALS } from "../client/src/state/countries";
import { coatMarkingTopology, resolveCoatMarkings } from "../client/src/scene/CoatMarkings";
import {
  buildCoatForearmGeometry,
  buildCoatHeadGeometry,
  type CoatForearmStyle,
  type CoatHeadStyle,
} from "../client/src/scene/coatMarkingsGeometry";

function triangles(geometry: ReturnType<typeof buildCoatHeadGeometry>) {
  return geometry.index ? geometry.index.count / 3 : geometry.getAttribute("position").count / 3;
}

function expectPatchTrianglesOutsideHead(geometry: THREE.BufferGeometry, outwardAxis: "x" | "y", label: string) {
  const positions = geometry.getAttribute("position");
  const index = geometry.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const edgeAB = new THREE.Vector3(), edgeAC = new THREE.Vector3(), normal = new THREE.Vector3();
  const headMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const head = new THREE.Mesh(PLUSH_HEAD_GEOMETRY, headMaterial);
  head.updateMatrixWorld(true);
  const weights = [
    [1, 0, 0], [0, 1, 0], [0, 0, 1],
    [.5, .5, 0], [0, .5, .5], [.5, 0, .5],
    [1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6],
  ] as const;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(positions, index.getX(i));
    b.fromBufferAttribute(positions, index.getX(i + 1));
    c.fromBufferAttribute(positions, index.getX(i + 2));
    normal.crossVectors(edgeAB.subVectors(b, a), edgeAC.subVectors(c, a));
    expect(normal[outwardAxis], `${label}: outward triangle ${i / 3}`).toBeGreaterThan(0);
    for (const [wa, wb, wc] of weights) {
      const x = a.x * wa + b.x * wb + c.x * wc;
      const y = a.y * wa + b.y * wb + c.y * wc;
      const z = a.z * wa + b.z * wb + c.z * wc;
      expect(plushHeadDistance(x, y, z), `${label}: triangle ${i / 3} interior`).toBeGreaterThan(.001);
      expect(plushHeadDistance(x, y, z), `${label}: triangle ${i / 3} surface gap`).toBeLessThan(.02);
    }
    const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const origin = outwardAxis === "x"
      ? new THREE.Vector3(1, center.y, center.z)
      : new THREE.Vector3(center.x, 1, center.z);
    const direction = outwardAxis === "x" ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(0, -1, 0);
    const headHit = new THREE.Raycaster(origin, direction).intersectObject(head, false)[0];
    expect(headHit, `${label}: actual head below triangle ${i / 3}`).toBeDefined();
    expect(center[outwardAxis] - headHit.point[outwardAxis], `${label}: actual clearance ${i / 3}`).toBeGreaterThan(.002);
  }
  headMaterial.dispose();
}

test("coat markings move registry patterns onto exposed head and forearm profiles", () => {
  expect(resolveCoatMarkings(ANIMALS.iberianlynx)).toEqual({ head: "spots", forearm: "spots", color: ANIMALS.iberianlynx.patternColor });
  expect(resolveCoatMarkings(ANIMALS.bengaltiger)).toEqual({ head: "stripes", forearm: "stripes", color: ANIMALS.bengaltiger.patternColor });
  expect(resolveCoatMarkings(ANIMALS.springbok)).toEqual({ head: "patch", forearm: "patch", color: ANIMALS.springbok.patternColor });
  expect(resolveCoatMarkings(ANIMALS.panda).head).toBe("panda-mask");
  expect(resolveCoatMarkings(ANIMALS.tanuki).head).toBe("tanuki-mask");
  expect(resolveCoatMarkings(ANIMALS.badger)).toEqual({ head: "badger-mask", color: ANIMALS.badger.patternColor, browColor: ANIMALS.badger.patternColor, forearmColor: ANIMALS.badger.patternColor });
  expect(resolveCoatMarkings(ANIMALS.honeybadger)).toEqual({ head: "honey-badger-mantle", color: ANIMALS.honeybadger.patternColor });
  expect(resolveCoatMarkings(ANIMALS.spectacledbear)).toEqual({ head: "spectacles", color: ANIMALS.spectacledbear.accent });
  expect(resolveCoatMarkings(ANIMALS.capybara)).toEqual({ color: "#ffffff" });
});

test("coat topology changes only for geometry, while color stays per appearance", () => {
  const lynx = ANIMALS.iberianlynx;
  expect(coatMarkingTopology(lynx)).toBe("spots:spots");
  expect(coatMarkingTopology({ ...lynx, patternColor: "#abcdef", fur: "#123456" })).toBe("spots:spots");
  expect(resolveCoatMarkings({ ...lynx, patternColor: "#abcdef" }).color).toBe("#abcdef");
  expect(coatMarkingTopology(ANIMALS.panda)).toBe("panda-mask:patch");
  expect(coatMarkingTopology(ANIMALS.badger)).toBe("badger-mask:none");
  expect(coatMarkingTopology(ANIMALS.honeybadger)).toBe("honey-badger-mantle:none");
  expect(coatMarkingTopology(ANIMALS.capybara)).toBe("none:none");
});

test("shared coat geometry is finite, flush to the existing parts and bounded", () => {
  const heads: CoatHeadStyle[] = ["spots", "stripes", "patch", "panda-mask", "spectacles", "tanuki-mask", "badger-mask", "honey-badger-mantle"];
  for (const style of heads) {
    const geometry = buildCoatHeadGeometry(style);
    const positions = geometry.getAttribute("position");
    expect(Array.from(positions.array).every(Number.isFinite), style).toBe(true);
    expect(triangles(geometry), style).toBeLessThanOrEqual(800);
    expect(geometry.boundingBox!.min.x, style).toBeGreaterThan(-.4);
    expect(geometry.boundingBox!.max.x, style).toBeLessThan(.46);
    expect(geometry.boundingBox!.min.y, style).toBeGreaterThan(-.42);
    expect(geometry.boundingBox!.max.y, style).toBeLessThan(.51);
    geometry.dispose();
  }
  const forearms: CoatForearmStyle[] = ["spots", "stripes", "patch"];
  for (const style of forearms) {
    const geometry = buildCoatForearmGeometry(style);
    expect(Array.from(geometry.getAttribute("position").array).every(Number.isFinite), style).toBe(true);
    expect(triangles(geometry), style).toBeLessThanOrEqual(250);
    expect(geometry.boundingBox!.min.y, style).toBeGreaterThan(-.78);
    expect(geometry.boundingBox!.max.y, style).toBeLessThan(-.40);
    geometry.dispose();
  }
});

test("Badger gets paired longitudinal face bands with a pale center opening", () => {
  const geometry = buildCoatHeadGeometry("badger-mask");
  const positions = geometry.getAttribute("position");
  expect(triangles(geometry)).toBeLessThanOrEqual(550);
  expectPatchTrianglesOutsideHead(geometry, "x", "Badger mask");

  for (const side of [-1, 1]) {
    const sideVertices: THREE.Vector3[] = [];
    for (let i = 0; i < positions.count; i++) {
      const vertex = new THREE.Vector3(positions.getX(i), positions.getY(i), positions.getZ(i));
      if (vertex.z * side > .07) sideVertices.push(vertex);
      expect(plushHeadDistance(vertex.x, vertex.y, vertex.z)).toBeGreaterThan(.001);
      expect(plushHeadDistance(vertex.x, vertex.y, vertex.z)).toBeLessThan(.02);
    }
    const band = new THREE.Box3().setFromPoints(sideVertices);
    expect(band.max.y - band.min.y, `longitudinal band ${side}`).toBeGreaterThan(.5);
    expect(band.max.z - band.min.z, `narrow band ${side}`).toBeLessThan(.25);
  }

  const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.updateMatrixWorld(true);
  for (const side of [-1, 1]) {
    const eye = new THREE.Raycaster(new THREE.Vector3(2, .14, side * .2), new THREE.Vector3(-1, 0, 0));
    const cheek = new THREE.Raycaster(new THREE.Vector3(2, -.10, side * .15), new THREE.Vector3(-1, 0, 0));
    const profile = new THREE.Raycaster(new THREE.Vector3(.42, .12, side * 2), new THREE.Vector3(0, 0, -side));
    expect(eye.intersectObject(mesh).length, `eye band ${side}`).toBeGreaterThan(0);
    expect(cheek.intersectObject(mesh).length, `cheek band ${side}`).toBeGreaterThan(0);
    expect(profile.intersectObject(mesh).length, `profile band ${side}`).toBeGreaterThan(0);
  }
  const center = new THREE.Raycaster(new THREE.Vector3(2, .14, 0), new THREE.Vector3(-1, 0, 0));
  expect(center.intersectObject(mesh).length, "pale center blaze").toBe(0);
  const rear = new THREE.Raycaster(new THREE.Vector3(-2, .14, .2), new THREE.Vector3(1, 0, 0));
  expect(rear.intersectObject(mesh).length, "no back-facing mask fragments").toBe(0);
  geometry.dispose();
  material.dispose();
});

test("registered badgers use high-contrast natural palettes without inventing a skunk", () => {
  const contrast = (a: string, b: string) => Math.abs(new THREE.Color(a).getHSL({ h: 0, s: 0, l: 0 }).l
    - new THREE.Color(b).getHSL({ h: 0, s: 0, l: 0 }).l);
  expect(contrast(ANIMALS.badger.fur, ANIMALS.badger.patternColor)).toBeGreaterThan(.7);
  expect(contrast(ANIMALS.badger.accent, ANIMALS.badger.patternColor)).toBeGreaterThan(.7);
  expect(contrast(ANIMALS.honeybadger.fur, ANIMALS.honeybadger.patternColor)).toBeGreaterThan(.7);
  expect(contrast(ANIMALS.honeybadger.accent, ANIMALS.honeybadger.patternColor)).toBeGreaterThan(.7);
  expect(Object.keys(ANIMALS).filter(key => /skunk/i.test(key))).toEqual([]);
  expect(Object.values(ANIMALS).filter(def => /skunk/i.test(def.name))).toEqual([]);
});

test("Honey Badger mantle spans the rounded crown and stays readable front and profile", () => {
  const geometry = buildCoatHeadGeometry("honey-badger-mantle");
  const positions = geometry.getAttribute("position");
  expect(triangles(geometry)).toBeLessThanOrEqual(450);
  expectPatchTrianglesOutsideHead(geometry, "y", "Honey Badger mantle");
  for (let i = 0; i < positions.count; i++) {
    expect(plushHeadDistance(positions.getX(i), positions.getY(i), positions.getZ(i))).toBeGreaterThan(.001);
    expect(plushHeadDistance(positions.getX(i), positions.getY(i), positions.getZ(i))).toBeLessThan(.02);
  }
  expect(geometry.boundingBox!.min.x).toBeLessThan(-.38);
  expect(geometry.boundingBox!.max.x).toBeGreaterThan(.35);
  expect(geometry.boundingBox!.min.z).toBeLessThan(-.37);
  expect(geometry.boundingBox!.max.z).toBeGreaterThan(.37);

  const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.updateMatrixWorld(true);
  const top = new THREE.Raycaster(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, -1, 0));
  const front = new THREE.Raycaster(new THREE.Vector3(2, .34, 0), new THREE.Vector3(-1, 0, 0));
  const profile = new THREE.Raycaster(new THREE.Vector3(0, .34, 2), new THREE.Vector3(0, 0, -1));
  const rear = new THREE.Raycaster(new THREE.Vector3(-2, .34, 0), new THREE.Vector3(1, 0, 0));
  expect(top.intersectObject(mesh).length, "crown mantle").toBeGreaterThan(0);
  expect(front.intersectObject(mesh).length, "forehead mantle").toBeGreaterThan(0);
  expect(profile.intersectObject(mesh).length, "profile mantle").toBeGreaterThan(0);
  expect(rear.intersectObject(mesh).length, "nape mantle").toBeGreaterThan(0);
  geometry.dispose();
  material.dispose();
});


test("patterned coats remain attached and face outward in both side views", () => {
  for (const style of ["spots", "stripes"] as const) {
    const geometry = buildCoatHeadGeometry(style);
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      expect(Math.abs(plushHeadDistance(positions.getX(i), positions.getY(i), positions.getZ(i))), style).toBeLessThan(.04);
    }
    const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.updateMatrixWorld();
    for (const side of [-1, 1]) {
      // Sample the center of an authored cheek marking from outside. FrontSide
      // raycasting also catches inverted winding on the reflected cheek.
      const x = style === "spots" ? -.16 * .9 : 0;
      const ray = new THREE.Raycaster(new THREE.Vector3(x, .25, side * 2), new THREE.Vector3(0, 0, -side));
      const hits = ray.intersectObject(mesh);
      expect(hits.length, `${style} cheek ${side}`).toBeGreaterThan(0);
      expect(hits[0].point.z * side, style).toBeGreaterThan(.30);
    }
    geometry.dispose();
    material.dispose();
  }
});
