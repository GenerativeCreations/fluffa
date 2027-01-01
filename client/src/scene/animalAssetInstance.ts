import * as THREE from "three";
import type { Kit } from "@/state/countries";

/** Build a private rigid rig without changing the cached GLTF scene or geometry. */
export function createAnimalAssetInstance(source: THREE.Group, rendering: "individual" | "batched" = "individual") {
  const scene = source.clone(true);
  const node = (name: string) => {
    const found = scene.getObjectByName(name);
    if (!found) throw new Error(`Animal asset is missing ${name}`);
    return found as THREE.Group;
  };
  const nodes = {
    upper: node("Upper"), head: node("Head"), legL: node("LegL"), legR: node("LegR"),
    armL: node("ArmL"), armR: node("ArmR"), tail: node("Tail"),
  };
  // Preserve authored offsets while exposing zero-based animation controls.
  // Blink is the exception: its Y pivot must be at the eyes' common height,
  // otherwise scaling also drags the eye centers down toward the head origin.
  const proxy = (names: string[], centerHeight = false) => {
    const children = names.map(node);
    const parent = children[0].parent;
    if (!parent) throw new Error(`Animal asset ${names[0]} has no parent`);
    for (let i = 0; i < children.length; i++) {
      if (children[i].parent !== parent) throw new Error(`Animal asset ${names[i]} has an unexpected parent`);
    }
    const group = new THREE.Group();
    if (centerHeight) group.position.y = children.reduce((sum, child) => sum + child.position.y, 0) / children.length;
    parent.add(group);
    for (const child of children) {
      group.add(child);
      child.position.y -= group.position.y;
    }
    return group;
  };
  // Validate all named features before allocating private materials/resources.
  const eyes = proxy(["EyeL", "EyeR"], true);
  const ears = proxy(["EarL", "EarR"]);
  const pupils = [proxy(["PupilL"]), proxy(["PupilR"])];
  // Animal's sided expression controls are ordered -Z, +Z. Keep authored
  // eyebrow pivots/curves rather than scaling or rotating the whole head mesh.
  const brows = [node("BrowR"), node("BrowL")];
  for (const brow of brows) {
    if (brow.parent !== nodes.head) throw new Error(`Animal asset ${brow.name} has an unexpected parent`);
    brow.userData.fluffaBrowNeutralY = brow.position.y;
    brow.userData.fluffaBrowNeutralRotationX = brow.rotation.x;
  }

  const materials = new Map<THREE.Material, THREE.Material>();
  const renderMeshes: THREE.Mesh[] = [];
  const renderMeshByName = new Map<string, THREE.Mesh>();
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    renderMeshes.push(object);
    if (renderMeshByName.has(object.name)) throw new Error(`Animal asset has duplicate mesh name ${object.name}`);
    renderMeshByName.set(object.name, object);
    object.castShadow = true;
    if (rendering === "batched") {
      object.visible = false;
      return;
    }
    const clone = (original: THREE.Material) => {
      if (!materials.has(original)) materials.set(original, original.clone());
      return materials.get(original)!;
    };
    object.material = Array.isArray(object.material) ? object.material.map(clone) : clone(object.material);
  });
  const numberMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  const numberGeometry = new THREE.PlaneGeometry(.55, .55);
  const number = new THREE.Mesh(numberGeometry, numberMaterial);
  number.name = "RuntimeJerseyNumber";
  number.position.set(-.49, .6, 0);
  number.rotation.y = -Math.PI / 2;
  number.visible = false;
  nodes.upper.add(number);
  return { scene, nodes, eyes, ears, pupils, brows, materials, renderMeshes, renderMeshByName, number, numberMaterial, numberGeometry };
}

export type AnimalAssetInstance = ReturnType<typeof createAnimalAssetInstance>;

/** Recolor a live player's private materials without replacing its animated rig. */
export function setAnimalAssetAppearance(instance: AnimalAssetInstance, kit: Kit, numberMap: THREE.Texture | null) {
  const colors: Record<string, string> = {
    KitJersey: kit.jersey, KitAccent: kit.accent, KitShorts: kit.shorts, KitSocks: kit.sock,
  };
  for (const material of instance.materials.values()) {
    if (!(material instanceof THREE.MeshStandardMaterial)) continue;
    const color = colors[material.name];
    if (color) material.color.set(color);
  }
  instance.numberMaterial.map = numberMap;
  instance.numberMaterial.needsUpdate = true;
  instance.number.visible = !!numberMap;
}

/** Shared geometry and cached number textures remain owned by their caches. */
export function disposeAnimalAssetInstance(instance: AnimalAssetInstance) {
  for (const material of instance.materials.values()) material.dispose();
  instance.numberGeometry.dispose();
  instance.numberMaterial.dispose();
}
