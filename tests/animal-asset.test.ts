import { beforeAll, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import * as THREE from "../client/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { createAnimalAssetInstance, disposeAnimalAssetInstance, setAnimalAssetAppearance } from "../client/src/scene/animalAssetInstance";

let source: THREE.Group;
beforeAll(async () => {
  const bytes = await readFile(new URL("../client/public/models/animals/capybara-hero.glb", import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  source = gltf.scene;
});

function position(object: THREE.Object3D) {
  object.updateWorldMatrix(true, false);
  return object.getWorldPosition(new THREE.Vector3());
}
function samePoint(actual: THREE.Vector3, expected: THREE.Vector3) {
  expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
}
function colored(instance: ReturnType<typeof createAnimalAssetInstance>, name: string) {
  return [...instance.materials.values()].find(material => material.name === name) as THREE.MeshStandardMaterial;
}

describe("actual Blender hero integration contract", () => {
  test("preserves authored nodes and local forward/up swing axes through cloning/proxies", () => {
    const instance = createAnimalAssetInstance(source);
    for (const name of ["Upper", "Head", "ArmL", "ArmR", "LegL", "LegR", "EyeL", "EyeR", "PupilL", "PupilR", "EarL", "EarR", "BrowL", "BrowR"]) {
      samePoint(position(instance.scene.getObjectByName(name)!), position(source.getObjectByName(name)!));
    }
    const leg = instance.nodes.legL;
    leg.rotation.z = Math.PI / 2;
    leg.updateWorldMatrix(true, false);
    const foot = leg.localToWorld(new THREE.Vector3(0, -0.4, 0));
    samePoint(foot, position(leg).add(new THREE.Vector3(0.4, 0, 0)));
    expect(instance.nodes.head.position.y).toBeCloseTo(1.49, 6);
    expect(instance.nodes.upper.position.y).toBeCloseTo(.72, 6);
    disposeAnimalAssetInstance(instance);
  });

  test("blink scales eye shapes without dragging eye centers down the muzzle", () => {
    const instance = createAnimalAssetInstance(source);
    instance.scene.rotation.y = .63;
    instance.nodes.head.rotation.z = -.16;
    instance.scene.scale.setScalar(.97);
    const eyes = ["EyeL", "EyeR"].map(name => instance.scene.getObjectByName(name)!);
    const baseline = eyes.map(position);
    instance.eyes.scale.y = .1;
    eyes.forEach((eye, i) => samePoint(position(eye), baseline[i]));
    const globalScale = eyes[0].getWorldScale(new THREE.Vector3());
    expect(globalScale.y).toBeCloseTo(.097, 6);
    instance.eyes.scale.y = 1;
    eyes.forEach((eye, i) => samePoint(position(eye), baseline[i]));
    disposeAnimalAssetInstance(instance);
  });

  test("gaze proxies apply offsets while preserving authored pupil placement", () => {
    const instance = createAnimalAssetInstance(source);
    const eye = instance.scene.getObjectByName("EyeL")!;
    const pupil = instance.scene.getObjectByName("PupilL")!;
    const authoredLocal = pupil.position.clone();
    const baseline = position(pupil);
    instance.pupils[0].position.set(0, .018, -.021);
    const expectedOffset = new THREE.Vector3(0, .018, -.021).applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()));
    samePoint(position(pupil), baseline.add(expectedOffset));
    samePoint(pupil.position, authoredLocal);
    disposeAnimalAssetInstance(instance);
  });

  test("authored eyebrows move about their own pivots without changing the head or other instances", () => {
    const first = createAnimalAssetInstance(source);
    const second = createAnimalAssetInstance(source);
    expect(first.brows.map(brow => brow.name)).toEqual(["BrowR", "BrowL"]);
    expect(first.brows[0].position.z).toBeLessThan(0);
    expect(first.brows[1].position.z).toBeGreaterThan(0);
    const head = first.scene.getObjectByName("HeadMesh")!;
    const headBefore = position(head);
    for (let i = 0; i < first.brows.length; i++) {
      const brow = first.brows[i];
      const rest = brow.position.clone();
      expect(brow.parent).toBe(first.nodes.head);
      expect(brow.userData.fluffaBrowNeutralY).toBeCloseTo(rest.y, 7);
      expect(brow.userData.fluffaBrowNeutralRotationX).toBeCloseTo(brow.rotation.x, 7);
      const vertex = brow.children[0] as THREE.Mesh;
      const anchor = position(brow);
      const point = new THREE.Vector3().fromBufferAttribute(vertex.geometry.getAttribute("position"), 0);
      vertex.updateWorldMatrix(true, false);
      const vertexBefore = vertex.localToWorld(point.clone());
      brow.rotation.x += i === 0 ? .3 : -.3;
      samePoint(position(brow), anchor);
      vertex.updateWorldMatrix(true, false);
      expect(vertex.localToWorld(point.clone()).distanceTo(vertexBefore)).toBeGreaterThan(.0001);
      brow.position.y = brow.userData.fluffaBrowNeutralY + .035;
      expect(position(brow).y - anchor.y).toBeCloseTo(.035, 6);
      samePoint(second.brows[i].position, rest);
      samePoint(source.getObjectByName(brow.name)!.position, rest);
    }
    samePoint(position(head), headBefore);
    disposeAnimalAssetInstance(first);
    disposeAnimalAssetInstance(second);
  });

  test("poses and kit changes stay private while source geometry remains shared", () => {
    const first = createAnimalAssetInstance(source);
    const second = createAnimalAssetInstance(source);
    const sourceJersey = [...first.materials.keys()].find(material => material.name === "KitJersey") as THREE.MeshStandardMaterial;
    const sourceColor = sourceJersey.color.clone();
    const naturalFur = colored(first, "Fur").color.clone();
    const kitA = { jersey: "#ff0000", accent: "#00ff00", shorts: "#0000ff", sock: "#ffffff" };
    const kitB = { jersey: "#ffffff", accent: "#000000", shorts: "#ff00ff", sock: "#ffff00" };
    setAnimalAssetAppearance(first, kitA, null);
    setAnimalAssetAppearance(second, kitB, null);
    first.nodes.armL.rotation.z = .7;
    expect(second.nodes.armL.rotation.z).toBeCloseTo(0, 8);
    expect(source.getObjectByName("ArmL")!.rotation.z).toBeCloseTo(0, 8);
    for (const [name, key] of [["KitJersey", "jersey"], ["KitAccent", "accent"], ["KitShorts", "shorts"], ["KitSocks", "sock"]] as const) {
      expect(colored(first, name).color.getHexString()).toBe(kitA[key].slice(1));
      expect(colored(second, name).color.getHexString()).toBe(kitB[key].slice(1));
      expect(colored(first, name)).not.toBe(colored(second, name));
    }
    expect(sourceJersey.color.equals(sourceColor)).toBe(true);
    expect(colored(first, "Fur").color.equals(naturalFur)).toBe(true);
    source.traverse(object => {
      if (object instanceof THREE.Mesh) {
        const clone = first.scene.getObjectByName(object.name) as THREE.Mesh;
        expect(clone.geometry).toBe(object.geometry);
        expect(clone.material).not.toBe(object.material);
      }
    });
    disposeAnimalAssetInstance(first);
    disposeAnimalAssetInstance(second);
  });

  test("rejects missing/misparented required features without changing cached scene", () => {
    const originalEyesParent = source.getObjectByName("EyeR")!.parent;
    for (const name of ["Upper", "Head", "ArmL", "ArmR", "LegL", "LegR", "Tail", "EyeL", "EyeR", "EarL", "EarR", "PupilL", "PupilR", "BrowL", "BrowR"]) {
      const invalid = source.clone(true);
      invalid.getObjectByName(name)!.removeFromParent();
      expect(() => createAnimalAssetInstance(invalid)).toThrow("Animal asset is missing");
      expect(source.getObjectByName(name)).toBeDefined();
    }
    const invalid = source.clone(true);
    invalid.getObjectByName("Upper")!.add(invalid.getObjectByName("EyeR")!);
    expect(() => createAnimalAssetInstance(invalid)).toThrow("EyeR has an unexpected parent");
    expect(source.getObjectByName("EyeR")!.parent).toBe(originalEyesParent);
    const wrongBrowParent = source.clone(true);
    wrongBrowParent.getObjectByName("Upper")!.add(wrongBrowParent.getObjectByName("BrowR")!);
    expect(() => createAnimalAssetInstance(wrongBrowParent)).toThrow("BrowR has an unexpected parent");
  });

  test("number changes preserve its transform and disposal frees only private resources", () => {
    const instance = createAnimalAssetInstance(source);
    const texture = new THREE.Texture();
    const nextTexture = new THREE.Texture();
    const kit = { jersey: "#ff0000", accent: "#00ff00", shorts: "#0000ff", sock: "#ffffff" };
    let sharedDisposals = 0;
    const sharedDispose = () => { sharedDisposals++; };
    const sharedGeometries = new Set<THREE.BufferGeometry>();
    source.traverse(object => { if (object instanceof THREE.Mesh) sharedGeometries.add(object.geometry); });
    sharedGeometries.forEach(geometry => geometry.addEventListener("dispose", sharedDispose));
    instance.materials.forEach((_, original) => original.addEventListener("dispose", sharedDispose));
    texture.addEventListener("dispose", sharedDispose);
    nextTexture.addEventListener("dispose", sharedDispose);
    let privateDisposals = 0;
    instance.materials.forEach(material => material.addEventListener("dispose", () => { privateDisposals++; }));
    instance.numberGeometry.addEventListener("dispose", () => { privateDisposals++; });
    instance.numberMaterial.addEventListener("dispose", () => { privateDisposals++; });
    expect(instance.number.visible).toBe(false);
    setAnimalAssetAppearance(instance, kit, texture);
    expect(instance.number.visible).toBe(true);
    expect(instance.numberMaterial.map).toBe(texture);
    setAnimalAssetAppearance(instance, kit, nextTexture);
    expect(instance.numberMaterial.map).toBe(nextTexture);
    samePoint(instance.number.position, new THREE.Vector3(-.49, .6, 0));
    expect(instance.number.parent).toBe(instance.nodes.upper);
    expect(instance.number.rotation.y).toBe(-Math.PI / 2);
    setAnimalAssetAppearance(instance, kit, null);
    expect(instance.number.visible).toBe(false);
    disposeAnimalAssetInstance(instance);
    expect(privateDisposals).toBe(instance.materials.size + 2);
    expect(sharedDisposals).toBe(0);
    sharedGeometries.forEach(geometry => geometry.removeEventListener("dispose", sharedDispose));
    instance.materials.forEach((_, original) => original.removeEventListener("dispose", sharedDispose));
    texture.removeEventListener("dispose", sharedDispose);
    nextTexture.removeEventListener("dispose", sharedDispose);
    texture.dispose();
    nextTexture.dispose();
  });
});
