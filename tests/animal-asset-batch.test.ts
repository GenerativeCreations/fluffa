import { beforeAll, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import * as THREE from "../client/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { AnimalAssetBatch, getAnimalAssetBatch } from "../client/src/scene/animalAssetBatch";
import { createAnimalAssetInstance, disposeAnimalAssetInstance } from "../client/src/scene/animalAssetInstance";

let source: THREE.Group;
beforeAll(async () => {
  const bytes = await readFile(new URL("../client/public/models/animals/capybara-hero.glb", import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  source = gltf.scene;
});

const kitA = { jersey: "#ff0000", accent: "#00ff00", shorts: "#0000ff", sock: "#ffffff" };
const kitB = { jersey: "#fefefe", accent: "#101010", shorts: "#ff00ff", sock: "#ffff00" };

function batchMesh(batch: AnimalAssetBatch, sourceName: string, shard = 0) {
  const shardGroup = batch.group.children[shard] as THREE.Group;
  return shardGroup.getObjectByName(`batched-${sourceName}`) as THREE.InstancedMesh;
}

function matrixAt(mesh: THREE.InstancedMesh, slot: number) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(slot, matrix);
  return matrix;
}

function expectMatrixClose(actual: THREE.Matrix4, expected: THREE.Matrix4) {
  actual.elements.forEach((value, index) => expect(value).toBeCloseTo(expected.elements[index], 5));
}

describe("rigid hero render batching", () => {
  test("turns 22 repeated heroes into one submitted mesh per authored part", () => {
    const scene = new THREE.Scene();
    const batch = new AnimalAssetBatch(scene, source);
    const instances = Array.from({ length: 22 }, (_, index) => {
      const instance = createAnimalAssetInstance(source, "batched");
      const root = new THREE.Group();
      root.position.set(index, 0, -index * .5);
      root.add(instance.scene);
      scene.add(root);
      batch.register(instance, index % 2 ? kitA : kitB);
      return instance;
    });
    // Two independent eyebrow meshes add two submissions for the whole shard,
    // preserving the same triangle count and avoiding a per-player draw increase.
    expect(batch.getStats()).toEqual({ activeInstances: 22, partsPerShard: 32, shards: 1, submittedMeshes: 32 });
    expect(batch.group.children).toHaveLength(1);
    expect((batch.group.children[0] as THREE.Group).children).toHaveLength(32);
    expect(instances.every(instance => instance.renderMeshes.every(mesh => !mesh.visible))).toBe(true);
    batch.dispose();
    instances.forEach(disposeAnimalAssetInstance);
  });

  test("copies private joint poses and root transforms into each batch slot", () => {
    const scene = new THREE.Scene();
    const batch = new AnimalAssetBatch(scene, source, 2);
    const first = createAnimalAssetInstance(source, "batched");
    const second = createAnimalAssetInstance(source, "batched");
    const firstRoot = new THREE.Group();
    const secondRoot = new THREE.Group();
    firstRoot.position.set(3, .2, -4);
    firstRoot.rotation.y = .6;
    secondRoot.position.set(-2, .4, 5);
    firstRoot.add(first.scene);
    secondRoot.add(second.scene);
    scene.add(firstRoot, secondRoot);
    const firstRegistration = batch.register(first, kitA);
    const secondRegistration = batch.register(second, kitB);
    first.nodes.armL.rotation.z = .7;
    second.nodes.armL.rotation.z = -.35;
    first.brows[0].rotation.x = .3;
    first.brows[0].position.y = first.brows[0].userData.fluffaBrowNeutralY + .035;
    second.brows[0].rotation.x = -.3;
    batch.sync(firstRegistration);
    batch.sync(secondRegistration);

    for (const [name, firstSourceMesh] of first.renderMeshByName) {
      const secondSourceMesh = second.renderMeshByName.get(name)!;
      firstSourceMesh.updateWorldMatrix(true, false);
      secondSourceMesh.updateWorldMatrix(true, false);
      expectMatrixClose(matrixAt(batchMesh(batch, name), firstRegistration.slot), firstSourceMesh.matrixWorld);
      expectMatrixClose(matrixAt(batchMesh(batch, name), secondRegistration.slot), secondSourceMesh.matrixWorld);
    }
    const armMesh = batchMesh(batch, "Sphere015");
    expect(matrixAt(armMesh, firstRegistration.slot).equals(matrixAt(armMesh, secondRegistration.slot))).toBe(false);

    const color = new THREE.Color();
    batchMesh(batch, "Sphere015_1").getColorAt(firstRegistration.slot, color);
    expect(color.getHexString()).toBe("ff0000");
    batchMesh(batch, "Sphere015_1").getColorAt(secondRegistration.slot, color);
    expect(color.getHexString()).toBe("fefefe");
    batchMesh(batch, "Sphere015").getColorAt(firstRegistration.slot, color);
    expect(color.getHexString()).toBe("a77747");
    batch.dispose();
    disposeAnimalAssetInstance(first);
    disposeAnimalAssetInstance(second);
  });

  test("uses bounded shards and safely reuses or hides released slots", () => {
    const scene = new THREE.Scene();
    const batch = new AnimalAssetBatch(scene, source, 2);
    const instances = Array.from({ length: 3 }, () => createAnimalAssetInstance(source, "batched"));
    instances.forEach(instance => scene.add(instance.scene));
    const registrations = instances.map(instance => batch.register(instance, kitA));
    expect(batch.getStats()).toEqual({ activeInstances: 3, partsPerShard: 32, shards: 2, submittedMeshes: 64 });
    batch.unregister(registrations[1]);
    expect(batchMesh(batch, "Sphere015").count).toBe(1);
    const replacement = createAnimalAssetInstance(source, "batched");
    scene.add(replacement.scene);
    const replacementRegistration = batch.register(replacement, kitB);
    expect(replacementRegistration.shard).toBe(0);
    expect(replacementRegistration.slot).toBe(1);
    expect(batch.getStats().submittedMeshes).toBe(64);
    batch.unregister(registrations[2]);
    expect(batch.getStats().submittedMeshes).toBe(32);
    batch.dispose();
    [...instances, replacement].forEach(disposeAnimalAssetInstance);
  });

  test("disposes only batch-owned GPU state", () => {
    const scene = new THREE.Scene();
    let sharedDisposals = 0;
    source.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.addEventListener("dispose", () => { sharedDisposals++; });
      if (!Array.isArray(object.material)) object.material.addEventListener("dispose", () => { sharedDisposals++; });
    });
    const batch = new AnimalAssetBatch(scene, source);
    const instance = createAnimalAssetInstance(source, "batched");
    scene.add(instance.scene);
    const registration = batch.register(instance, kitA);
    const materials = new Set<THREE.Material>();
    batch.group.traverse(object => {
      if ((object as THREE.InstancedMesh).isInstancedMesh) {
        const material = (object as THREE.InstancedMesh).material;
        if (!Array.isArray(material)) materials.add(material);
      }
    });
    let ownedDisposals = 0;
    materials.forEach(material => material.addEventListener("dispose", () => { ownedDisposals++; }));
    batch.unregister(registration);
    batch.dispose();
    expect(ownedDisposals).toBe(32);
    expect(sharedDisposals).toBe(0);
    disposeAnimalAssetInstance(instance);
  });

  test("scene ownership reuses and releases the shared manager", async () => {
    const scene = new THREE.Scene();
    const first = getAnimalAssetBatch(scene, source);
    expect(getAnimalAssetBatch(scene, source)).toBe(first);
    const instance = createAnimalAssetInstance(source, "batched");
    scene.add(instance.scene);
    const registration = first.register(instance, kitA);
    first.unregister(registration);
    await new Promise(resolve => queueMicrotask(resolve));
    expect(first.group.parent).toBeNull();
    expect(getAnimalAssetBatch(scene, source)).not.toBe(first);
    disposeAnimalAssetInstance(instance);
  });
});
