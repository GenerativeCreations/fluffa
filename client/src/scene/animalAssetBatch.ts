import * as THREE from "three";
import type { Kit } from "@/state/countries";
import type { AnimalAssetInstance } from "./animalAssetInstance";

const DEFAULT_SHARD_SIZE = 32;
const HIDDEN_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const matrixScratch = new THREE.Matrix4();
const inverseScratch = new THREE.Matrix4();
const colorScratch = new THREE.Color();

declare global {
  interface Window {
    __fluffaAnimalBatchMetrics?: ReturnType<typeof animalBatchMetrics>;
  }
}

interface BatchPart {
  source: THREE.Mesh;
  material: THREE.Material;
}

interface BatchShard {
  group: THREE.Group;
  meshes: THREE.InstancedMesh[];
  active: boolean[];
}

export interface AnimalAssetBatchRegistration {
  readonly batch: AnimalAssetBatch;
  readonly instance: AnimalAssetInstance;
  readonly shard: number;
  readonly slot: number;
  active: boolean;
}

const debugBatches = new Set<AnimalAssetBatch>();

function animalBatchMetrics() {
  const batches = [...debugBatches].map(batch => batch.getStats());
  return {
    batches: batches.length,
    activeInstances: batches.reduce((sum, batch) => sum + batch.activeInstances, 0),
    submittedMeshes: batches.reduce((sum, batch) => sum + batch.submittedMeshes, 0),
    detail: batches,
  };
}

function publishDebugMetrics() {
  if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") window.__fluffaAnimalBatchMetrics = animalBatchMetrics();
}

function singleMaterial(mesh: THREE.Mesh) {
  if (Array.isArray(mesh.material)) throw new Error(`Animal asset ${mesh.name} uses unsupported material groups`);
  return mesh.material;
}

function colorFor(material: THREE.Material, kit: Kit) {
  const kitColors: Record<string, string> = {
    KitJersey: kit.jersey,
    KitAccent: kit.accent,
    KitShorts: kit.shorts,
    KitSocks: kit.sock,
  };
  const configured = kitColors[material.name];
  if (configured) return colorScratch.set(configured);
  if ("color" in material && material.color instanceof THREE.Color) return colorScratch.copy(material.color);
  return colorScratch.set(0xffffff);
}

/**
 * Rigid hero parts keep their private animated hierarchy, while rendering is
 * submitted through shared InstancedMeshes. One source mesh therefore costs one
 * draw per shard rather than one draw per player.
 */
export class AnimalAssetBatch {
  readonly group = new THREE.Group();
  readonly partCount: number;
  private readonly parts: BatchPart[];
  private readonly shards: BatchShard[] = [];
  private registrations = 0;
  private disposed = false;

  constructor(
    private readonly target: THREE.Object3D,
    source: THREE.Group,
    private readonly shardSize = DEFAULT_SHARD_SIZE,
    private readonly onEmpty?: () => void,
  ) {
    if (!Number.isInteger(shardSize) || shardSize < 1) throw new Error("Animal batch shard size must be positive");
    this.group.name = `AnimalAssetBatch:${source.name || "hero"}`;
    this.group.matrixAutoUpdate = false;
    this.parts = [];
    source.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      this.parts.push({ source: object, material: singleMaterial(object) });
    });
    if (!this.parts.length) throw new Error("Animal asset has no renderable meshes");
    this.partCount = this.parts.length;
    target.add(this.group);
    debugBatches.add(this);
    publishDebugMetrics();
  }

  private createShard() {
    const group = new THREE.Group();
    group.name = `shard-${this.shards.length}`;
    const meshes = this.parts.map(({ source, material }) => {
      const batchMaterial = material.clone();
      if ("color" in batchMaterial && batchMaterial.color instanceof THREE.Color) batchMaterial.color.set(0xffffff);
      const mesh = new THREE.InstancedMesh(source.geometry, batchMaterial, this.shardSize);
      mesh.name = `batched-${source.name}`;
      mesh.castShadow = true;
      mesh.receiveShadow = source.receiveShadow;
      mesh.frustumCulled = false;
      mesh.count = 0;
      group.add(mesh);
      return mesh;
    });
    const shard = { group, meshes, active: Array<boolean>(this.shardSize).fill(false) };
    this.group.add(group);
    this.shards.push(shard);
    return shard;
  }

  register(instance: AnimalAssetInstance, kit: Kit): AnimalAssetBatchRegistration {
    if (this.disposed) throw new Error("Cannot register with a disposed animal batch");
    if (instance.renderMeshByName.size !== this.parts.length || this.parts.some(part => instance.renderMeshByName.get(part.source.name)?.geometry !== part.source.geometry)) {
      throw new Error("Animal instance does not match its render batch");
    }
    let shardIndex = this.shards.findIndex(shard => shard.active.some(active => !active));
    const shard = shardIndex < 0 ? this.createShard() : this.shards[shardIndex];
    if (shardIndex < 0) shardIndex = this.shards.length - 1;
    const slot = shard.active.findIndex(active => !active);
    shard.active[slot] = true;
    for (const mesh of shard.meshes) mesh.count = Math.max(mesh.count, slot + 1);
    const registration = { batch: this, instance, shard: shardIndex, slot, active: true };
    this.registrations++;
    this.setAppearance(registration, kit);
    this.sync(registration);
    publishDebugMetrics();
    return registration;
  }

  setAppearance(registration: AnimalAssetBatchRegistration, kit: Kit) {
    if (!registration.active || registration.batch !== this) return;
    const shard = this.shards[registration.shard];
    this.parts.forEach(({ material }, index) => {
      const mesh = shard.meshes[index];
      mesh.setColorAt(registration.slot, colorFor(material, kit));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }

  sync(registration: AnimalAssetBatchRegistration) {
    if (!registration.active || registration.batch !== this) return;
    const shard = this.shards[registration.shard];
    this.group.updateWorldMatrix(true, false);
    inverseScratch.copy(this.group.matrixWorld).invert();
    registration.instance.scene.updateWorldMatrix(true, true);
    this.parts.forEach(({ source }, index) => {
      const sourceMesh = registration.instance.renderMeshByName.get(source.name)!;
      matrixScratch.multiplyMatrices(inverseScratch, sourceMesh.matrixWorld);
      const mesh = shard.meshes[index];
      mesh.setMatrixAt(registration.slot, matrixScratch);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  unregister(registration: AnimalAssetBatchRegistration) {
    if (!registration.active || registration.batch !== this) return;
    registration.active = false;
    const shard = this.shards[registration.shard];
    shard.active[registration.slot] = false;
    for (const mesh of shard.meshes) {
      mesh.setMatrixAt(registration.slot, HIDDEN_MATRIX);
      mesh.instanceMatrix.needsUpdate = true;
      let count = mesh.count;
      while (count > 0 && !shard.active[count - 1]) count--;
      mesh.count = count;
    }
    this.registrations--;
    publishDebugMetrics();
    if (this.registrations === 0) this.onEmpty?.();
  }

  getStats() {
    return {
      activeInstances: this.registrations,
      partsPerShard: this.partCount,
      shards: this.shards.length,
      submittedMeshes: this.partCount * this.shards.filter(shard => shard.active.some(Boolean)).length,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    debugBatches.delete(this);
    publishDebugMetrics();
    this.group.removeFromParent();
    for (const shard of this.shards) {
      for (const mesh of shard.meshes) {
        mesh.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
    this.shards.length = 0;
  }
}

// Scene ownership survives Next Fast Refresh module replacement. A module-local
// cache can orphan raw Three objects when React preserves mounted effects during
// module replacement in development.
const BATCH_CACHE = Symbol.for("fluffa.animalAssetBatches");
type BatchTarget = THREE.Object3D & { [BATCH_CACHE]?: WeakMap<THREE.Group, AnimalAssetBatch> };

/** Reuse one batch per Canvas scene and cached GLTF source. */
export function getAnimalAssetBatch(target: THREE.Object3D, source: THREE.Group) {
  const owner = target as BatchTarget;
  let bySource = owner[BATCH_CACHE];
  if (!bySource) {
    bySource = new WeakMap();
    owner[BATCH_CACHE] = bySource;
  }
  let batch = bySource.get(source);
  if (!batch) {
    batch = new AnimalAssetBatch(target, source, DEFAULT_SHARD_SIZE, () => {
      queueMicrotask(() => {
        if (batch?.getStats().activeInstances !== 0 || bySource?.get(source) !== batch) return;
        batch.dispose();
        bySource.delete(source);
      });
    });
    bySource.set(source, batch);
  } else {
    // A batch created by the previous Fast Refresh module remains valid and is
    // adopted by the current module's development metrics.
    debugBatches.add(batch);
    publishDebugMetrics();
  }
  return batch;
}
