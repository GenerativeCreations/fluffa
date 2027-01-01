import type { InstancedBufferGeometry } from "three";

/** Bound stdlib's line quads before a depth pass that does not bind line attributes. */
export function boundLineGeometryInstances(geometry: InstancedBufferGeometry): void {
  const start = geometry.getAttribute("instanceStart");
  const end = geometry.getAttribute("instanceEnd");
  if (!start || !end || !Number.isSafeInteger(start.count) || start.count < 0 || start.count !== end.count) {
    throw new Error("Line geometry requires matching finite instanceStart and instanceEnd counts");
  }
  // stdlib leaves this at Infinity, relying on normal LineMaterial attribute binding.
  // ContactShadows can render first with MeshDepthMaterial, which cannot infer it.
  geometry.instanceCount = start.count;
}
