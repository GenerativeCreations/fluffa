import { describe, expect, test } from "bun:test";
import * as THREE from "../client/node_modules/three/build/three.module.js";
import {
  ProceduralAnimalBatch,
  getProceduralAnimalBatch,
  type ProceduralAnimalBatchPartRegistration,
} from "../client/src/scene/proceduralAnimalBatch";

const HIDDEN_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function material(color: string, roughness = .84) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
}

function onePart(
  color = "#ffffff",
  options: { geometry?: THREE.BufferGeometry; roughness?: number; castShadow?: boolean } = {},
) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    options.geometry ?? new THREE.BoxGeometry(.7, 1.1, .8, 2, 2, 2),
    material(color, options.roughness),
  );
  mesh.castShadow = options.castShadow ?? true;
  root.add(mesh);
  return { root, mesh };
}

function legacySource(color: string, options: { roughness?: number; mappedNumber?: boolean } = {}) {
  const root = new THREE.Group();
  const joint = new THREE.Group();
  joint.position.set(.4, 1.2, -.3);
  joint.rotation.z = .2;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(.7, 1.1, .8, 2, 2, 2),
    material(color, options.roughness),
  );
  body.castShadow = true;
  joint.add(body);
  root.add(joint);
  if (options.mappedNumber) {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.needsUpdate = true;
    const number = new THREE.Mesh(
      new THREE.PlaneGeometry(.5, .5),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
    );
    number.name = "number";
    root.add(number);
  }
  return { root, joint, body };
}

function matrixAt(part: ProceduralAnimalBatchPartRegistration) {
  const matrix = new THREE.Matrix4();
  part.rendered.getMatrixAt(part.slot, matrix);
  return matrix;
}

function colorAt(part: ProceduralAnimalBatchPartRegistration) {
  const color = new THREE.Color();
  part.rendered.getColorAt(part.slot, color);
  return color.getHexString();
}

function expectMatrixClose(actual: THREE.Matrix4, expected: THREE.Matrix4) {
  actual.elements.forEach((value, index) => expect(value).toBeCloseTo(expected.elements[index], 6));
}

describe("per-rigid-part procedural animal batching candidate", () => {
  test("shares exact parts across varied topologies and gives repeated left/right parts independent slots", () => {
    const scene = new THREE.Scene();
    const first = new THREE.Group();
    const torsoA = new THREE.Mesh(new THREE.BoxGeometry(.7, 1.1, .8, 2, 2, 2), material("#ff0000"));
    const leftJoint = new THREE.Group();
    const rightJoint = new THREE.Group();
    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(.135, 14, 14), material("#ffffff"));
    const rightEye = new THREE.Mesh(new THREE.SphereGeometry(.135, 14, 14), material("#ffffff"));
    leftJoint.position.set(.4, .2, .23);
    rightJoint.position.set(.4, .2, -.23);
    leftJoint.add(leftEye);
    rightJoint.add(rightEye);
    first.add(torsoA, leftJoint, rightJoint);

    const second = new THREE.Group();
    const torsoB = new THREE.Mesh(new THREE.BoxGeometry(.7, 1.1, .8, 2, 2, 2), material("#00ff00"));
    const eyeB = new THREE.Mesh(new THREE.SphereGeometry(.135, 14, 14), material("#eeeeee"));
    const tail = new THREE.Mesh(new THREE.ConeGeometry(.15, .5, 8), material("#0088ff"));
    second.add(torsoB, eyeB, tail);
    first.position.set(2, .3, -1);
    second.position.set(-3, .1, 2);
    scene.add(first, second);

    const batch = getProceduralAnimalBatch(scene, first, 32);
    const firstRegistration = batch.register(first);
    const secondRegistration = batch.register(second);
    expect(batch.getStats()).toMatchObject({
      activeInstances: 2,
      activePartInstances: 6,
      partPools: 3,
      submittedMeshes: 3,
    });

    const [torsoPartA, leftEyePart, rightEyePart] = firstRegistration.parts;
    const [torsoPartB, eyePartB] = secondRegistration.parts;
    expect(torsoPartA.poolId).toBe(torsoPartB.poolId);
    expect(leftEyePart.poolId).toBe(rightEyePart.poolId);
    expect(leftEyePart.poolId).toBe(eyePartB.poolId);
    expect(new Set([leftEyePart.slot, rightEyePart.slot, eyePartB.slot]).size).toBe(3);
    expect(colorAt(torsoPartA)).toBe("ff0000");
    expect(colorAt(torsoPartB)).toBe("00ff00");

    rightJoint.rotation.x = .71;
    batch.sync(firstRegistration);
    rightEye.updateWorldMatrix(true, false);
    leftEye.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(rightEyePart), rightEye.matrixWorld);
    expectMatrixClose(matrixAt(leftEyePart), leftEye.matrixWorld);
    expect(matrixAt(rightEyePart).equals(matrixAt(leftEyePart))).toBe(false);
  });

  test("uses hashes only as buckets and keeps exact material/render contracts separate", () => {
    const scene = new THREE.Scene();
    const batch = new ProceduralAnimalBatch(scene, { bucketHashForTest: () => "forced-collision" });
    const red = onePart("#ff0000", { roughness: .84, castShadow: true });
    const blue = onePart("#0000ff", { roughness: .84, castShadow: true });
    const glossy = onePart("#ffffff", { roughness: .2, castShadow: true });
    const noShadow = onePart("#ffffff", { roughness: .84, castShadow: false });
    const sphere = onePart("#ffffff", { geometry: new THREE.SphereGeometry(.4, 8, 6), roughness: .84, castShadow: true });
    scene.add(red.root, blue.root, glossy.root, noShadow.root, sphere.root);
    const registrations = [red, blue, glossy, noShadow, sphere].map(({ root }) => batch.register(root));

    expect(registrations[0].parts[0].poolId).toBe(registrations[1].parts[0].poolId);
    expect(registrations[2].parts[0].poolId).not.toBe(registrations[0].parts[0].poolId);
    expect(registrations[3].parts[0].poolId).not.toBe(registrations[0].parts[0].poolId);
    expect(registrations[4].parts[0].poolId).not.toBe(registrations[0].parts[0].poolId);
    expect(batch.getStats().partPools).toBe(4);
    expect((registrations[0].parts[0].rendered.material as THREE.MeshStandardMaterial).roughness).toBe(.84);
    expect((registrations[2].parts[0].rendered.material as THREE.MeshStandardMaterial).roughness).toBe(.2);
    expect(registrations[0].parts[0].rendered.castShadow).toBe(true);
    expect(registrations[3].parts[0].rendered.castShadow).toBe(false);
    expect(colorAt(registrations[0].parts[0])).toBe("ff0000");
    expect(colorAt(registrations[1].parts[0])).toBe("0000ff");
  });

  test("leaves mapped numbers and unsupported/custom render paths ordinary and visible", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const supported = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material("#884422"));

    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const number = new THREE.Mesh(new THREE.PlaneGeometry(.5, .5), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
    number.name = "mapped-number";
    const shader = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.ShaderMaterial());
    const grouped = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [material("#fff"), material("#000")]);
    const custom = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material("#fff"));
    custom.onBeforeRender = () => {};
    const dynamicGeometry = new THREE.BoxGeometry(1, 1, 1);
    (dynamicGeometry.getAttribute("position") as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const dynamic = new THREE.Mesh(dynamicGeometry, material("#fff"));
    root.add(supported, number, shader, grouped, custom, dynamic);
    scene.add(root);

    const batch = getProceduralAnimalBatch(scene, root);
    const registration = batch.register(root);
    expect(registration.meshes).toEqual([supported]);
    expect(registration.unsupported).toEqual([number, shader, grouped, custom, dynamic]);
    expect(supported.visible).toBe(false);
    for (const mesh of registration.unsupported) expect(mesh.visible).toBe(true);
    expect(root.getObjectByName("mapped-number")).toBe(number);
    batch.unregister(registration);
    expect(supported.visible).toBe(true);
  });

  test("keeps mesh parents and fallback children ordinary while batching safe leaf children", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const parent = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material("#884422"));
    const supportedChild = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#ffffff"));
    supportedChild.position.set(.8, .2, -.1);
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const fallbackChild = new THREE.Mesh(
      new THREE.PlaneGeometry(.5, .5),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
    );
    parent.add(supportedChild, fallbackChild);
    root.add(parent);
    scene.add(root);
    const batch = new ProceduralAnimalBatch(scene);
    const registration = batch.register(root);

    expect(registration.meshes).toEqual([supportedChild]);
    expect(registration.unsupported).toEqual([parent, fallbackChild]);
    expect(parent.visible).toBe(true);
    expect(fallbackChild.visible).toBe(true);
    expect(supportedChild.visible).toBe(false);
    supportedChild.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(registration.parts[0]), supportedChild.matrixWorld);

    parent.visible = false;
    batch.sync(registration);
    expectMatrixClose(matrixAt(registration.parts[0]), HIDDEN_MATRIX);
    parent.visible = true;
    batch.sync(registration);
    supportedChild.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(registration.parts[0]), supportedChild.matrixWorld);
  });

  test("keeps custom-define, blended, and transmissive materials ordinary", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const customDefines = material("#ffffff") as THREE.MeshStandardMaterial & { defines: Record<string, unknown> };
    customDefines.defines = { ...customDefines.defines, REVIEW_FEATURE: 1 };
    const custom = new THREE.Mesh(new THREE.BoxGeometry(), customDefines);
    const blendedMaterial = material("#ffffff");
    blendedMaterial.blending = THREE.AdditiveBlending;
    const blended = new THREE.Mesh(new THREE.BoxGeometry(), blendedMaterial);
    const transparent = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ color: "#ffffff", opacity: .5, transparent: true }),
    );
    const transmissive = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshPhysicalMaterial({ color: "#ffffff", transmission: .5 }),
    );
    root.add(custom, blended, transparent, transmissive);
    scene.add(root);
    const registration = new ProceduralAnimalBatch(scene).register(root);

    expect(registration.parts).toHaveLength(0);
    expect(registration.unsupported).toEqual([custom, blended, transparent, transmissive]);
    for (const mesh of registration.unsupported) expect(mesh.visible).toBe(true);
  });

  test("preserves nested matrices, ancestor visibility, original mesh visibility, and live colors", () => {
    const scene = new THREE.Scene();
    const outer = new THREE.Group();
    const root = new THREE.Group();
    root.position.set(4, .2, -3);
    root.rotation.y = .37;
    const visibleJoint = new THREE.Group();
    visibleJoint.position.set(.3, 1.1, -.2);
    const hiddenJoint = new THREE.Group();
    hiddenJoint.visible = false;
    const visible = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#123456"));
    const hiddenByAncestor = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#654321"));
    const originallyHidden = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#abcdef"));
    originallyHidden.visible = false;
    visibleJoint.add(visible, originallyHidden);
    hiddenJoint.add(hiddenByAncestor);
    root.add(visibleJoint, hiddenJoint);
    outer.add(root);
    scene.add(outer);
    const batch = getProceduralAnimalBatch(scene, root);
    const registration = batch.register(root);
    const [visiblePart, originallyHiddenPart, hiddenByAncestorPart] = registration.parts;

    visible.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(visiblePart), visible.matrixWorld);
    expectMatrixClose(matrixAt(originallyHiddenPart), HIDDEN_MATRIX);
    expectMatrixClose(matrixAt(hiddenByAncestorPart), HIDDEN_MATRIX);
    hiddenJoint.visible = true;
    batch.sync(registration);
    hiddenByAncestor.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(hiddenByAncestorPart), hiddenByAncestor.matrixWorld);

    outer.visible = false;
    batch.sync(registration);
    expectMatrixClose(matrixAt(visiblePart), HIDDEN_MATRIX);
    outer.visible = true;
    batch.sync(registration);
    visible.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(visiblePart), visible.matrixWorld);

    (visible.material as THREE.MeshStandardMaterial).color.set("#ff33aa");
    batch.setAppearance(registration);
    expect(colorAt(visiblePart)).toBe("ff33aa");
    batch.unregister(registration);
    expect(visible.visible).toBe(true);
    expect(originallyHidden.visible).toBe(false);
  });

  test("keeps an initially mirrored rigid part on the ordinary render path", () => {
    const scene = new THREE.Scene();
    const mirrored = onePart("#ff0000");
    mirrored.root.scale.x = -1;
    scene.add(mirrored.root);
    const batch = getProceduralAnimalBatch(scene, mirrored.root);
    const registration = batch.register(mirrored.root);
    expect(registration.parts).toHaveLength(0);
    expect(registration.unsupported).toEqual([mirrored.mesh]);
    expect(mirrored.mesh.visible).toBe(true);
  });

  test("falls back to the ordinary mesh if a live transform becomes mirrored", () => {
    const scene = new THREE.Scene();
    const changing = onePart("#00ff00");
    scene.add(changing.root);
    const batch = getProceduralAnimalBatch(scene, changing.root);
    const registration = batch.register(changing.root);
    const part = registration.parts[0];
    changing.root.scale.x = -1;
    batch.sync(registration);
    expect(changing.mesh.visible).toBe(true);
    expectMatrixClose(matrixAt(part), HIDDEN_MATRIX);
    changing.root.scale.x = 1;
    batch.sync(registration);
    changing.mesh.updateWorldMatrix(true, false);
    expect(changing.mesh.visible).toBe(false);
    expectMatrixClose(matrixAt(part), changing.mesh.matrixWorld);
  });

  test("bounds shards, reuses independent holes, and collapses inactive draw counts", () => {
    const scene = new THREE.Scene();
    const batch = new ProceduralAnimalBatch(scene, { shardSize: 2 });
    const sources = Array.from({ length: 3 }, (_, index) => onePart(index ? "#ffffff" : "#ff0000"));
    sources.forEach(({ root }) => scene.add(root));
    const registrations = sources.map(({ root }) => batch.register(root));
    expect(batch.getStats()).toMatchObject({ activePartInstances: 3, partPools: 1, shards: 2, submittedMeshes: 2 });
    expect(registrations[2].parts[0]).toMatchObject({ shard: 1, slot: 0 });

    batch.unregister(registrations[1]);
    const replacement = onePart("#00ff00");
    scene.add(replacement.root);
    const replacementRegistration = batch.register(replacement.root);
    expect(replacementRegistration.parts[0]).toMatchObject({ shard: 0, slot: 1 });
    batch.unregister(registrations[2]);
    expect(registrations[2].parts[0].rendered.count).toBe(0);
    expect(batch.getStats()).toMatchObject({ shards: 2, submittedMeshes: 1 });
  });

  test("rolls back every allocated part and source visibility when registration fails", () => {
    const scene = new THREE.Scene();
    let fail = true;
    const batch = new ProceduralAnimalBatch(scene, {
      afterAllocationForTest: count => {
        if (fail && count === 2) throw new Error("injected allocation failure");
      },
    });
    const root = new THREE.Group();
    const first = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material("#fff"));
    const second = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#fff"));
    root.add(first, second);
    scene.add(root);
    expect(() => batch.register(root)).toThrow("injected allocation failure");
    expect(first.visible).toBe(true);
    expect(second.visible).toBe(true);
    expect(batch.getStats()).toMatchObject({ activeInstances: 0, activePartInstances: 0, partPools: 0, submittedMeshes: 0 });

    fail = false;
    const registration = batch.register(root);
    expect(registration.parts.map(part => [part.shard, part.slot])).toEqual([[0, 0], [0, 0]]);
    expect(batch.getStats()).toMatchObject({ activeInstances: 1, activePartInstances: 2, submittedMeshes: 2 });
  });

  test("also rolls back a failure after registration was tentatively activated", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const first = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material("#fff"));
    const second = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 6), material("#fff"));
    root.add(first, second);
    scene.add(root);
    const batch = new ProceduralAnimalBatch(scene, {
      afterAllocationForTest: count => {
        if (count === 2) (second.material as THREE.MeshStandardMaterial).roughness = .1;
      },
    });
    expect(() => batch.register(root)).toThrow("changed its material render contract");
    expect(batch.getStats()).toMatchObject({ activeInstances: 0, activePartInstances: 0, partPools: 0, submittedMeshes: 0 });
    expect(first.visible).toBe(true);
    expect(second.visible).toBe(true);
  });

  test("defers scene disposal across a StrictMode-style remount and disposes owned state once", async () => {
    const scene = new THREE.Scene();
    const first = onePart("#ffffff");
    scene.add(first.root);
    const batch = getProceduralAnimalBatch(scene, first.root);
    const firstRegistration = batch.register(first.root);
    const rendered = firstRegistration.parts[0].rendered;
    const ownedGeometry = rendered.geometry;
    const ownedMaterial = rendered.material as THREE.Material;
    let meshDisposals = 0;
    let geometryDisposals = 0;
    let materialDisposals = 0;
    rendered.addEventListener("dispose", () => { meshDisposals++; });
    ownedGeometry.addEventListener("dispose", () => { geometryDisposals++; });
    ownedMaterial.addEventListener("dispose", () => { materialDisposals++; });

    batch.unregister(firstRegistration);
    const remount = onePart("#00ff00");
    scene.add(remount.root);
    const sameBatch = getProceduralAnimalBatch(scene, remount.root);
    const secondRegistration = sameBatch.register(remount.root);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(sameBatch).toBe(batch);
    expect(secondRegistration.parts[0].rendered).toBe(rendered);
    expect(secondRegistration.parts[0]).toMatchObject({ shard: 0, slot: 0 });
    expect(batch.group.parent).toBe(scene);
    expect(meshDisposals + geometryDisposals + materialDisposals).toBe(0);

    batch.unregister(secondRegistration);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(batch.group.parent).toBeNull();
    expect(meshDisposals).toBe(1);
    expect(geometryDisposals).toBe(1);
    expect(materialDisposals).toBe(1);
    expect(first.mesh.visible).toBe(true);
    expect(remount.mesh.visible).toBe(true);
    expect(getProceduralAnimalBatch(scene, remount.root)).not.toBe(batch);
  });

  test("sync performs no geometry, material-signature, or bucket-hash work", () => {
    const scene = new THREE.Scene();
    let hashCalls = 0;
    const batch = new ProceduralAnimalBatch(scene, {
      bucketHashForTest: canonical => {
        hashCalls++;
        return canonical;
      },
    });
    const source = onePart("#ffffff");
    scene.add(source.root);
    const registration = batch.register(source.root);
    const afterRegistration = hashCalls;
    (source.mesh.material as THREE.Material).toJSON = () => { throw new Error("signature work during sync"); };
    for (let frame = 0; frame < 20; frame++) {
      source.root.position.x = frame * .1;
      batch.sync(registration);
    }
    expect(hashCalls).toBe(afterRegistration);
  });

  test("rejects non-color material changes before partially updating appearance", () => {
    const scene = new THREE.Scene();
    const batch = new ProceduralAnimalBatch(scene);
    const first = onePart("#ff0000");
    const second = onePart("#00ff00");
    const root = new THREE.Group();
    root.add(first.mesh, second.mesh);
    scene.add(root);
    const registration = batch.register(root);
    (first.mesh.material as THREE.MeshStandardMaterial).color.set("#ffffff");
    (second.mesh.material as THREE.MeshStandardMaterial).roughness = .1;
    expect(() => batch.setAppearance(registration)).toThrow("changed its material render contract");
    expect(colorAt(registration.parts[0])).toBe("ff0000");
    expect(colorAt(registration.parts[1])).toBe("00ff00");
  });
});

describe("adapted production procedural batching contract", () => {
  test("submits 22 exact structures once while retaining per-player colors and nested poses", () => {
    const scene = new THREE.Scene();
    const sources = Array.from({ length: 22 }, (_, index) => legacySource(index % 2 ? "#78a9ef" : "#f3d83f"));
    sources.forEach(({ root }, index) => {
      root.position.set(index * .7, 0, -index * .2);
      scene.add(root);
    });
    const batch = getProceduralAnimalBatch(scene, sources[0].root);
    const registrations = sources.map(({ root }) => batch.register(root));
    expect(batch.getStats()).toEqual({
      activeInstances: 22,
      activePartInstances: 22,
      partPools: 1,
      partsPerShard: 1,
      shards: 1,
      submittedMeshes: 1,
      unsupportedMeshes: 0,
    });
    expect(sources.every(({ body }) => !body.visible)).toBe(true);

    sources[1].joint.rotation.z = -.65;
    batch.sync(registrations[1]);
    sources[1].body.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(registrations[1].parts[0]), sources[1].body.matrixWorld);
    expect(colorAt(registrations[0].parts[0])).toBe("f3d83f");
    expect(colorAt(registrations[1].parts[0])).toBe("78a9ef");
    (sources[1].body.material as THREE.MeshStandardMaterial).color.set("#bb33ee");
    batch.setAppearance(registrations[1]);
    expect(colorAt(registrations[1].parts[0])).toBe("bb33ee");
    registrations.forEach(registration => batch.unregister(registration));
  });

  test("keeps mapped number planes separate and material distinctions in part-pool identity", async () => {
    const scene = new THREE.Scene();
    const matte = legacySource("#ffffff", { roughness: .84, mappedNumber: true });
    const glossy = legacySource("#ffffff", { roughness: .2, mappedNumber: true });
    scene.add(matte.root, glossy.root);
    const matteBatch = getProceduralAnimalBatch(scene, matte.root);
    const glossyBatch = getProceduralAnimalBatch(scene, glossy.root);
    expect(glossyBatch).toBe(matteBatch);
    const matteRegistration = matteBatch.register(matte.root);
    const glossyRegistration = glossyBatch.register(glossy.root);
    expect(matteRegistration.parts).toHaveLength(1);
    expect(matteRegistration.parts[0].poolId).not.toBe(glossyRegistration.parts[0].poolId);
    expect(matteBatch.getStats()).toMatchObject({ partPools: 2, unsupportedMeshes: 2 });
    expect(matte.root.getObjectByName("number")!.visible).toBe(true);
    expect(glossy.root.getObjectByName("number")!.visible).toBe(true);
    matteBatch.unregister(matteRegistration);
    glossyBatch.unregister(glossyRegistration);
    await new Promise<void>(resolve => queueMicrotask(resolve));
  });

  test("releasing one animal cannot dispose or disturb a surviving part slot", async () => {
    const scene = new THREE.Scene();
    const first = legacySource("#ff0000");
    const second = legacySource("#00ff00");
    scene.add(first.root, second.root);
    const batch = getProceduralAnimalBatch(scene, first.root);
    const firstRegistration = batch.register(first.root);
    const secondRegistration = batch.register(second.root);
    const rendered = firstRegistration.parts[0].rendered;
    let geometryDisposals = 0;
    let materialDisposals = 0;
    rendered.geometry.addEventListener("dispose", () => { geometryDisposals++; });
    (rendered.material as THREE.Material).addEventListener("dispose", () => { materialDisposals++; });

    batch.unregister(firstRegistration);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(batch.group.parent).toBe(scene);
    expect(geometryDisposals).toBe(0);
    expect(materialDisposals).toBe(0);
    expect(first.body.visible).toBe(true);
    expect(second.body.visible).toBe(false);
    second.root.position.set(8, .5, -2);
    second.joint.rotation.z = .9;
    batch.sync(secondRegistration);
    second.body.updateWorldMatrix(true, false);
    expectMatrixClose(matrixAt(secondRegistration.parts[0]), second.body.matrixWorld);

    batch.unregister(secondRegistration);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(batch.group.parent).toBeNull();
    expect(geometryDisposals).toBe(1);
    expect(materialDisposals).toBe(1);
    expect(second.body.visible).toBe(true);
  });

  test("restores each source mesh's original visibility", async () => {
    const scene = new THREE.Scene();
    const hidden = legacySource("#ffffff");
    hidden.body.visible = false;
    scene.add(hidden.root);
    const batch = getProceduralAnimalBatch(scene, hidden.root);
    const registration = batch.register(hidden.root);
    expect(registration.visibility).toEqual([false]);
    expectMatrixClose(matrixAt(registration.parts[0]), HIDDEN_MATRIX);
    batch.unregister(registration);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(hidden.body.visible).toBe(false);
  });

  test("bounded shards collapse when the last active high slot leaves", () => {
    const scene = new THREE.Scene();
    const sources = Array.from({ length: 3 }, () => legacySource("#ffffff"));
    sources.forEach(({ root }) => scene.add(root));
    const batch = new ProceduralAnimalBatch(scene, [sources[0].body], 2);
    const registrations = sources.map(({ root }) => batch.register(root));
    expect(batch.getStats()).toEqual({
      activeInstances: 3,
      activePartInstances: 3,
      partPools: 1,
      partsPerShard: 1,
      shards: 2,
      submittedMeshes: 2,
      unsupportedMeshes: 0,
    });
    batch.unregister(registrations[2]);
    expect(batch.getStats().submittedMeshes).toBe(1);
    batch.unregister(registrations[1]);
    expect(registrations[0].parts[0].rendered.count).toBe(1);
    batch.dispose();
  });
});
