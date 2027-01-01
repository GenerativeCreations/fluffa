import * as THREE from "three";
import { getQuality } from "../state/quality";
import { layerFur, trimFur, visibleShells } from "./fur";
import { applyToyShading, isFurry } from "./toyShading";

const DEFAULT_SHARD_SIZE = 32;
const HIDDEN_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const geometryHashes = new WeakMap<THREE.BufferGeometry, string>();
const SUPPORTED_MATERIALS = new Set([
  "MeshBasicMaterial",
  "MeshLambertMaterial",
  "MeshMatcapMaterial",
  "MeshPhongMaterial",
  "MeshPhysicalMaterial",
  "MeshStandardMaterial",
  "MeshToonMaterial",
]);

interface PoolSlot {
  readonly shard: number;
  readonly slot: number;
  readonly rendered: THREE.InstancedMesh;
}

export interface ProceduralAnimalBatchPartRegistration extends PoolSlot {
  readonly source: THREE.Mesh;
  readonly poolId: number;
  readonly ownVisibility: boolean;
  readonly materialContract: string;
}

export interface ProceduralAnimalBatchRegistration {
  readonly batch: ProceduralAnimalBatch;
  readonly source: THREE.Group;
  readonly meshes: THREE.Mesh[];
  readonly visibility: boolean[];
  readonly unsupported: THREE.Mesh[];
  readonly parts: ProceduralAnimalBatchPartRegistration[];
  active: boolean;
}

interface BatchDescriptor {
  readonly geometry: THREE.BufferGeometry;
  readonly geometryHash: string;
  readonly material: THREE.Material & { color: THREE.Color };
  readonly materialContract: string;
  readonly renderContract: string;
  readonly bucket: string;
}

interface PoolShard {
  readonly mesh: THREE.InstancedMesh;
  readonly active: boolean[];
  activeCount: number;
}

export interface ProceduralAnimalBatchOptions {
  shardSize?: number;
  onEmpty?: () => void;
  /** Test seam: force hash collisions without weakening exact equality checks. */
  bucketHashForTest?: (canonicalBucket: string) => string;
  /** Test seam: prove partial allocation rollback. */
  afterAllocationForTest?: (allocatedParts: number) => void;
}

const debugBatches = new Set<ProceduralAnimalBatch>();

function publishDebugMetrics() {
  const runtime = globalThis as typeof globalThis & { process?: { env?: { NODE_ENV?: string } } };
  if (runtime.process?.env?.NODE_ENV === "production" || typeof window === "undefined") return;
  const detail = [...debugBatches].map(batch => batch.getStats());
  window.__fluffaProceduralBatchMetrics = {
    batches: detail.length,
    activeInstances: detail.reduce((sum, batch) => sum + batch.activeInstances, 0),
    submittedMeshes: detail.reduce((sum, batch) => sum + batch.submittedMeshes, 0),
    detail,
  };
}

declare global {
  interface Window {
    __fluffaProceduralBatchMetrics?: {
      batches: number;
      activeInstances: number;
      submittedMeshes: number;
      detail: ReturnType<ProceduralAnimalBatch["getStats"]>[];
    };
  }
}

function hashString(value: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index++) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function hashBytes(hash: number, bytes: Uint8Array) {
  for (let index = 0; index < bytes.length; index++) {
    hash = Math.imul(hash ^ bytes[index], 16_777_619);
  }
  return hash >>> 0;
}

function geometryMetadata(geometry: THREE.BufferGeometry) {
  const fields = [geometry.type, `${geometry.drawRange.start}:${geometry.drawRange.count}`];
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attribute = geometry.getAttribute(name) as THREE.BufferAttribute;
    fields.push(`${name}:${attribute.array.constructor.name}:${attribute.itemSize}:${attribute.count}:${attribute.normalized ? 1 : 0}:${attribute.usage}:${attribute.gpuType}`);
  }
  if (geometry.index) {
    const index = geometry.index;
    fields.push(`index:${index.array.constructor.name}:${index.itemSize}:${index.count}:${index.normalized ? 1 : 0}:${index.usage}:${index.gpuType}`);
  } else fields.push("index:none");
  fields.push(`groups:${geometry.groups.map(group => `${group.start}:${group.count}:${group.materialIndex}`).join(",")}`);
  return fields.join("|");
}

/** The hash selects a small candidate bucket. It is never accepted as equality. */
function geometryHash(geometry: THREE.BufferGeometry) {
  const cached = geometryHashes.get(geometry);
  if (cached) return cached;
  let hash = Number.parseInt(hashString(geometryMetadata(geometry)), 16);
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attribute = geometry.getAttribute(name);
    const array = attribute.array as ArrayBufferView;
    hash = hashBytes(hash, new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  if (geometry.index) {
    const array = geometry.index.array as ArrayBufferView;
    hash = hashBytes(hash, new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  const result = (hash >>> 0).toString(16).padStart(8, "0");
  geometryHashes.set(geometry, result);
  return result;
}

function arraysEqual(left: ArrayLike<number>, right: ArrayLike<number>) {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

/** Collision-safe geometry equality after the canonical hash bucket lookup. */
function geometriesEqual(left: THREE.BufferGeometry, right: THREE.BufferGeometry) {
  if (geometryMetadata(left) !== geometryMetadata(right)) return false;
  const names = Object.keys(left.attributes).sort();
  if (names.length !== Object.keys(right.attributes).length) return false;
  for (const name of names) {
    const leftAttribute = left.getAttribute(name);
    const rightAttribute = right.getAttribute(name);
    if (!rightAttribute || !arraysEqual(leftAttribute.array, rightAttribute.array)) return false;
  }
  if (Boolean(left.index) !== Boolean(right.index)) return false;
  return !left.index || arraysEqual(left.index.array, right.index!.array);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function hasTexture(material: THREE.Material) {
  return Object.values(material).some(value => value instanceof THREE.Texture);
}

function hasDefaultDefines(material: THREE.Material) {
  const defines = (material as THREE.Material & { defines?: Record<string, unknown> }).defines;
  const expected = material.type === "MeshStandardMaterial" ? ["STANDARD"]
    : material.type === "MeshPhysicalMaterial" ? ["PHYSICAL", "STANDARD"]
      : material.type === "MeshMatcapMaterial" ? ["MATCAP"]
        : material.type === "MeshToonMaterial" ? ["TOON"]
          : [];
  if (!expected.length) return defines === undefined;
  if (!defines || Object.keys(defines).length !== expected.length) return false;
  return expected.every(key => defines[key] === "");
}

function supportedGeometry(geometry: THREE.BufferGeometry) {
  const morphAttributes = geometry.morphAttributes as Record<string, THREE.BufferAttribute[]>;
  if (Object.keys(morphAttributes).some(name => morphAttributes[name].length > 0)) return false;
  return Object.values(geometry.attributes).every(attribute => {
    if ((attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
    return (attribute as THREE.BufferAttribute).usage === THREE.StaticDrawUsage;
  }) && (!geometry.index || geometry.index.usage === THREE.StaticDrawUsage);
}

function supportedMaterial(material: THREE.Material): material is THREE.Material & { color: THREE.Color } {
  if (!SUPPORTED_MATERIALS.has(material.type) || hasTexture(material)) return false;
  if (!("color" in material) || !(material.color instanceof THREE.Color)) return false;
  // A pool is one render-list item, so it cannot preserve object-level sorting
  // for blended or transmissive meshes. Custom defines are also excluded because
  // built-in material clone() methods restore their own canonical defines.
  if (material.transparent || material.opacity !== 1 || material.blending !== THREE.NormalBlending) return false;
  if ((material as THREE.MeshPhysicalMaterial).transmission > 0 || !hasDefaultDefines(material)) return false;
  if (material.clippingPlanes?.length) return false;
  if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  return material.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey;
}

function singleSupportedMaterial(mesh: THREE.Mesh) {
  if (Array.isArray(mesh.material) || !supportedMaterial(mesh.material)) return undefined;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh
    || (mesh as THREE.InstancedMesh).isInstancedMesh
    || (mesh as THREE.BatchedMesh).isBatchedMesh
    || mesh.morphTargetInfluences) return undefined;
  if (mesh.customDepthMaterial || mesh.customDistanceMaterial) return undefined;
  if (mesh.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow
    || mesh.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow
    || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
    || mesh.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return undefined;
  return mesh.material;
}

function materialContract(material: THREE.Material & { color: THREE.Color }) {
  const serialized = material.toJSON() as unknown as Record<string, unknown>;
  delete serialized.metadata;
  delete serialized.uuid;
  delete serialized.name;
  delete serialized.color;
  serialized.__defines = (material as THREE.Material & { defines?: unknown }).defines;
  return stableJson(serialized);
}

function renderContract(mesh: THREE.Mesh) {
  return stableJson({
    castShadow: mesh.castShadow,
    frustumCulled: mesh.frustumCulled,
    layers: mesh.layers.mask,
    receiveShadow: mesh.receiveShadow,
    renderOrder: mesh.renderOrder,
  });
}

function describe(mesh: THREE.Mesh, bucketHashForTest?: (canonicalBucket: string) => string): BatchDescriptor | undefined {
  const material = singleSupportedMaterial(mesh);
  if (!material || !supportedGeometry(mesh.geometry)) return undefined;
  const geometryDigest = geometryHash(mesh.geometry);
  const materialCanonical = materialContract(material);
  const renderCanonical = renderContract(mesh);
  const canonicalBucket = `${geometryDigest}:${hashString(materialCanonical)}:${hashString(renderCanonical)}`;
  return {
    geometry: mesh.geometry,
    geometryHash: geometryDigest,
    material,
    materialContract: materialCanonical,
    renderContract: renderCanonical,
    bucket: bucketHashForTest?.(canonicalBucket) ?? canonicalBucket,
  };
}

interface RenderState {
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly renderOrder: number;
  readonly layers: number;
}

function captureRenderState(source: THREE.Mesh): RenderState {
  return {
    castShadow: source.castShadow,
    receiveShadow: source.receiveShadow,
    renderOrder: source.renderOrder,
    layers: source.layers.mask,
  };
}

function copyRenderContract(source: RenderState, target: THREE.InstancedMesh) {
  target.castShadow = source.castShadow;
  target.receiveShadow = source.receiveShadow;
  target.renderOrder = source.renderOrder;
  target.layers.mask = source.layers;
  // Per-instance transforms change continuously; disabling aggregate frustum culling
  // avoids stale shared bounds hiding otherwise-visible animals.
  target.frustumCulled = false;
}

class PartPool {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material & { color: THREE.Color };
  readonly materialContract: string;
  readonly renderContract: string;
  readonly geometryHash: string;
  /** What is submitted: the part itself, or the part with its layers of fur. */
  private readonly drawn: THREE.BufferGeometry;
  private readonly furUniform: THREE.IUniform<number>;
  private readonly shards: PoolShard[] = [];
  private readonly knownGeometries = new WeakSet<THREE.BufferGeometry>();
  private readonly renderState: RenderState;
  private disposed = false;

  constructor(
    readonly id: number,
    readonly bucket: string,
    private readonly owner: THREE.Group,
    descriptor: BatchDescriptor,
    source: THREE.Mesh,
    private readonly shardSize: number,
  ) {
    this.geometry = descriptor.geometry.clone();
    this.material = descriptor.material.clone();
    this.material.color.set(0xffffff);
    this.drawn = isFurry(this.material) ? layerFur(this.geometry) : this.geometry;
    this.furUniform = applyToyShading(this.material, this.geometry);
    this.setFur(visibleShells(getQuality()));
    this.geometryHash = descriptor.geometryHash;
    this.materialContract = descriptor.materialContract;
    this.renderContract = descriptor.renderContract;
    this.renderState = captureRenderState(source);
    this.knownGeometries.add(descriptor.geometry);
  }

  setFur(shells: number) {
    if (this.drawn === this.geometry) return;
    trimFur(this.drawn, shells);
    this.furUniform.value = Math.max(1, shells);
  }

  matches(descriptor: BatchDescriptor) {
    if (this.materialContract !== descriptor.materialContract
      || this.renderContract !== descriptor.renderContract) return false;
    if (this.knownGeometries.has(descriptor.geometry)) return true;
    if (!geometriesEqual(this.geometry, descriptor.geometry)) return false;
    this.knownGeometries.add(descriptor.geometry);
    return true;
  }

  private createShard() {
    const mesh = new THREE.InstancedMesh(this.drawn, this.material, this.shardSize);
    mesh.name = `part-pool-${this.id}-shard-${this.shards.length}`;
    mesh.count = 0;
    copyRenderContract(this.renderState, mesh);
    const shard = { mesh, active: Array<boolean>(this.shardSize).fill(false), activeCount: 0 };
    this.shards.push(shard);
    this.owner.add(mesh);
    return shard;
  }

  allocate(): PoolSlot {
    if (this.disposed) throw new Error("Cannot allocate from a disposed part pool");
    let shardIndex = this.shards.findIndex(shard => shard.activeCount < this.shardSize);
    const shard = shardIndex < 0 ? this.createShard() : this.shards[shardIndex];
    if (shardIndex < 0) shardIndex = this.shards.length - 1;
    const slot = shard.active.findIndex(active => !active);
    if (slot < 0) throw new Error("Part pool free-slot invariant failed");
    shard.active[slot] = true;
    shard.activeCount++;
    shard.mesh.count = Math.max(shard.mesh.count, slot + 1);
    return { shard: shardIndex, slot, rendered: shard.mesh };
  }

  setColor(slot: PoolSlot, color: THREE.Color) {
    slot.rendered.setColorAt(slot.slot, color);
    if (slot.rendered.instanceColor) slot.rendered.instanceColor.needsUpdate = true;
  }

  setMatrix(slot: PoolSlot, matrix: THREE.Matrix4) {
    slot.rendered.setMatrixAt(slot.slot, matrix);
    slot.rendered.instanceMatrix.needsUpdate = true;
  }

  release(slot: PoolSlot) {
    const shard = this.shards[slot.shard];
    if (!shard?.active[slot.slot]) return;
    shard.active[slot.slot] = false;
    shard.activeCount--;
    shard.mesh.setMatrixAt(slot.slot, HIDDEN_MATRIX);
    shard.mesh.instanceMatrix.needsUpdate = true;
    while (shard.mesh.count > 0 && !shard.active[shard.mesh.count - 1]) shard.mesh.count--;
  }

  getStats() {
    return {
      activeSlots: this.shards.reduce((sum, shard) => sum + shard.activeCount, 0),
      shards: this.shards.length,
      submittedMeshes: this.shards.filter(shard => shard.activeCount > 0).length,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const shard of this.shards) {
      shard.mesh.removeFromParent();
      shard.mesh.dispose();
    }
    this.shards.length = 0;
    this.geometry.dispose();
    this.drawn.dispose();
    this.material.dispose();
  }
}

function isHierarchyVisible(mesh: THREE.Mesh, ownVisibility: boolean) {
  if (!ownVisibility) return false;
  let node: THREE.Object3D | null = mesh.parent;
  while (node) {
    if (!node.visible) return false;
    node = node.parent;
  }
  return true;
}

/**
 * One scene-local manager pools each exact rigid render part independently. Different
 * animal topologies can therefore share their body, limb, eye and other contracts.
 */
export class ProceduralAnimalBatch {
  readonly group = new THREE.Group();
  private readonly shardSize: number;
  private readonly onEmpty?: () => void;
  private readonly bucketHashForTest?: (canonicalBucket: string) => string;
  private readonly afterAllocationForTest?: (allocatedParts: number) => void;
  private readonly buckets = new Map<string, PartPool[]>();
  private readonly pools = new Map<number, PartPool>();
  private readonly registrations = new Set<ProceduralAnimalBatchRegistration>();
  private readonly registrationBySource = new WeakMap<THREE.Group, ProceduralAnimalBatchRegistration>();
  private readonly matrixScratch = new THREE.Matrix4();
  private readonly inverseScratch = new THREE.Matrix4();
  private readonly colorScratch = new THREE.Color();
  private disposed = false;
  private nextPoolId = 0;
  private shells = -1;

  constructor(
    target: THREE.Object3D,
    optionsOrLegacyMeshes: ProceduralAnimalBatchOptions | THREE.Mesh[] = {},
    legacyShardSize = DEFAULT_SHARD_SIZE,
    legacyOnEmpty?: () => void,
  ) {
    const options = Array.isArray(optionsOrLegacyMeshes)
      ? { shardSize: legacyShardSize, onEmpty: legacyOnEmpty }
      : optionsOrLegacyMeshes;
    this.shardSize = options.shardSize ?? DEFAULT_SHARD_SIZE;
    if (!Number.isInteger(this.shardSize) || this.shardSize < 1) throw new Error("Procedural batch shard size must be positive");
    this.onEmpty = options.onEmpty;
    this.bucketHashForTest = options.bucketHashForTest;
    this.afterAllocationForTest = options.afterAllocationForTest;
    this.group.name = "PerPartProceduralAnimalBatch";
    this.group.matrixAutoUpdate = false;
    target.add(this.group);
    debugBatches.add(this);
    publishDebugMetrics();
  }

  private poolFor(descriptor: BatchDescriptor, source: THREE.Mesh) {
    let candidates = this.buckets.get(descriptor.bucket);
    if (!candidates) {
      candidates = [];
      this.buckets.set(descriptor.bucket, candidates);
    }
    let pool = candidates.find(candidate => candidate.matches(descriptor));
    let created = false;
    if (!pool) {
      pool = new PartPool(this.nextPoolId++, descriptor.bucket, this.group, descriptor, source, this.shardSize);
      candidates.push(pool);
      this.pools.set(pool.id, pool);
      created = true;
    }
    return { pool, created };
  }

  private removePool(pool: PartPool) {
    const candidates = this.buckets.get(pool.bucket);
    if (candidates) {
      const index = candidates.indexOf(pool);
      if (index >= 0) candidates.splice(index, 1);
      if (!candidates.length) this.buckets.delete(pool.bucket);
    }
    this.pools.delete(pool.id);
    pool.dispose();
  }

  register(source: THREE.Group): ProceduralAnimalBatchRegistration {
    if (this.disposed) throw new Error("Cannot register with a disposed procedural batch");
    if (this.registrationBySource.get(source)?.active) throw new Error("Procedural animal source is already registered");
    const shells = visibleShells(getQuality());
    if (shells !== this.shells) {
      this.shells = shells;
      for (const pool of this.pools.values()) pool.setFur(shells);
    }
    this.group.updateWorldMatrix(true, false);
    this.inverseScratch.copy(this.group.matrixWorld).invert();
    source.updateWorldMatrix(true, true);
    const supported: Array<{ mesh: THREE.Mesh; descriptor: BatchDescriptor; visibility: boolean }> = [];
    const unsupported: THREE.Mesh[] = [];
    source.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      // Setting Mesh.visible=false prunes its complete subtree in Three.js. Keep
      // mesh containers ordinary so batching a parent can never hide a child,
      // including children that must remain on the fallback render path.
      if (object.children.length > 0) {
        unsupported.push(object);
        return;
      }
      this.matrixScratch.multiplyMatrices(this.inverseScratch, object.matrixWorld);
      // Three.js does not support a negative scale in an InstancedMesh instance
      // matrix. Mirrored parts keep their ordinary render path.
      if (this.matrixScratch.determinant() < 0) {
        unsupported.push(object);
        return;
      }
      const descriptor = describe(object, this.bucketHashForTest);
      if (descriptor) supported.push({ mesh: object, descriptor, visibility: object.visible });
      else unsupported.push(object);
    });

    const registration: ProceduralAnimalBatchRegistration = {
      batch: this,
      source,
      meshes: supported.map(entry => entry.mesh),
      visibility: supported.map(entry => entry.visibility),
      unsupported,
      parts: [],
      active: true,
    };
    const mutableParts = registration.parts as ProceduralAnimalBatchPartRegistration[];
    const createdPools = new Set<PartPool>();
    try {
      for (const entry of supported) {
        const { pool, created } = this.poolFor(entry.descriptor, entry.mesh);
        if (created) createdPools.add(pool);
        const slot = pool.allocate();
        mutableParts.push({
          ...slot,
          source: entry.mesh,
          poolId: pool.id,
          ownVisibility: entry.visibility,
          materialContract: entry.descriptor.materialContract,
        });
        this.afterAllocationForTest?.(mutableParts.length);
      }
      registration.meshes.forEach(mesh => { mesh.visible = false; });
      this.registrations.add(registration);
      this.registrationBySource.set(source, registration);
      this.setAppearance(registration);
      this.sync(registration);
      publishDebugMetrics();
      return registration;
    } catch (error) {
      registration.meshes.forEach((mesh, index) => { mesh.visible = registration.visibility[index]; });
      for (let index = mutableParts.length - 1; index >= 0; index--) {
        const part = mutableParts[index];
        this.pools.get(part.poolId)?.release(part);
      }
      this.registrations.delete(registration);
      this.registrationBySource.delete(source);
      for (const pool of createdPools) {
        if (pool.getStats().activeSlots === 0) this.removePool(pool);
      }
      registration.active = false;
      if (this.registrations.size === 0) this.onEmpty?.();
      throw error;
    }
  }

  setAppearance(registration: ProceduralAnimalBatchRegistration) {
    if (!registration.active || registration.batch !== this) return;
    // Validate every non-color property before changing any instance color.
    for (const part of registration.parts) {
      const material = singleSupportedMaterial(part.source);
      if (!material || materialContract(material) !== part.materialContract) {
        throw new Error("A registered part changed its material render contract");
      }
    }
    for (const part of registration.parts) {
      const material = part.source.material as THREE.Material & { color: THREE.Color };
      this.pools.get(part.poolId)!.setColor(part, this.colorScratch.copy(material.color));
    }
  }

  sync(registration: ProceduralAnimalBatchRegistration) {
    if (!registration.active || registration.batch !== this) return;
    this.group.updateWorldMatrix(true, false);
    this.inverseScratch.copy(this.group.matrixWorld).invert();
    registration.source.updateWorldMatrix(true, true);
    for (const part of registration.parts) {
      this.matrixScratch.multiplyMatrices(this.inverseScratch, part.source.matrixWorld);
      if (this.matrixScratch.determinant() < 0) {
        // A runtime sign change falls back to the original mesh until its instance
        // transform is supported again.
        part.source.visible = part.ownVisibility;
        this.pools.get(part.poolId)!.setMatrix(part, HIDDEN_MATRIX);
      } else {
        part.source.visible = false;
        if (!isHierarchyVisible(part.source, part.ownVisibility)) this.matrixScratch.copy(HIDDEN_MATRIX);
        this.pools.get(part.poolId)!.setMatrix(part, this.matrixScratch);
      }
    }
  }

  unregister(registration: ProceduralAnimalBatchRegistration) {
    if (!registration.active || registration.batch !== this) return;
    registration.active = false;
    registration.meshes.forEach((mesh, index) => { mesh.visible = registration.visibility[index]; });
    for (const part of registration.parts) this.pools.get(part.poolId)?.release(part);
    this.registrations.delete(registration);
    this.registrationBySource.delete(registration.source);
    publishDebugMetrics();
    if (this.registrations.size === 0) this.onEmpty?.();
  }

  getStats() {
    const poolStats = [...this.pools.values()].map(pool => pool.getStats());
    return {
      activeInstances: this.registrations.size,
      activePartInstances: poolStats.reduce((sum, pool) => sum + pool.activeSlots, 0),
      partPools: this.pools.size,
      partsPerShard: this.pools.size,
      shards: poolStats.reduce((sum, pool) => sum + pool.shards, 0),
      submittedMeshes: poolStats.reduce((sum, pool) => sum + pool.submittedMeshes, 0),
      unsupportedMeshes: [...this.registrations].reduce((sum, registration) => sum + registration.unsupported.length, 0),
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const registration of [...this.registrations]) this.unregister(registration);
    this.registrations.clear();
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
    this.buckets.clear();
    this.group.removeFromParent();
    debugBatches.delete(this);
    publishDebugMetrics();
  }
}

const BATCH_CACHE = Symbol.for("fluffa.perPartProceduralAnimalBatchCandidate");
type BatchTarget = THREE.Object3D & { [BATCH_CACHE]?: ProceduralAnimalBatch };

/** Existing factory shape retained: `source` is accepted while pooling occurs at registration. */
export function getProceduralAnimalBatch(
  target: THREE.Object3D,
  _source: THREE.Group,
  shardSize = DEFAULT_SHARD_SIZE,
) {
  const owner = target as BatchTarget;
  let batch = owner[BATCH_CACHE];
  if (!batch) {
    batch = new ProceduralAnimalBatch(target, {
      shardSize,
      onEmpty: () => {
        queueMicrotask(() => {
          if (batch?.getStats().activeInstances !== 0 || owner[BATCH_CACHE] !== batch) return;
          batch.dispose();
          delete owner[BATCH_CACHE];
        });
      },
    });
    owner[BATCH_CACHE] = batch;
  }
  return batch;
}
