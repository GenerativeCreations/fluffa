import * as THREE from "three";

interface Counts { triangles: number; calls: number; points: number; lines: number }
export interface StadiumMetrics extends Counts {
  meshes: number;
  scope: string;
  parts: Record<string, Counts>;
}

/** Visible geometry submission budget; excludes camera culling and shadow passes.
 * RenderMetrics measures actual renderer calls separately. */
export function measureStadium(group: THREE.Object3D): StadiumMetrics {
  const result: StadiumMetrics = {
    triangles: 0, calls: 0, points: 0, lines: 0, meshes: 0,
    scope: "complete Brazil stadium including replacement crowd; excludes pitch, ball, referee and players",
    parts: {},
  };
  group.traverseVisible(object => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line)) return;
    const geometry: THREE.BufferGeometry = object.geometry;
    const count = geometry.index?.count ?? geometry.getAttribute("position")?.count ?? 0;
    const instances = object instanceof THREE.InstancedMesh ? object.count : 1;
    if (!count || !instances) return;
    const ranges = Array.isArray(object.material)
      ? geometry.groups.map(range => ({ ...range, material: (object.material as THREE.Material[])[range.materialIndex ?? 0] }))
      : [{ start: 0, count, material: object.material }];
    const part: Counts = { triangles: 0, calls: 0, points: 0, lines: 0 };
    for (const range of ranges) {
      const material = range.material;
      if (!material?.visible) continue;
      const start = Math.max(0, range.start, geometry.drawRange.start);
      const end = Math.min(count, range.start + range.count, geometry.drawRange.start + geometry.drawRange.count);
      const submitted = Math.max(0, end - start);
      if (!submitted) continue;
      const passes = object instanceof THREE.Mesh && material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass ? 2 : 1;
      part.calls += passes;
      if (object instanceof THREE.Points) part.points += submitted * instances;
      else if (object instanceof THREE.LineSegments) part.lines += Math.floor(submitted / 2) * instances;
      else if (object instanceof THREE.LineLoop) part.lines += submitted * instances;
      else if (object instanceof THREE.Line) part.lines += Math.max(0, submitted - 1) * instances;
      else part.triangles += Math.floor(submitted / 3) * instances * passes;
    }
    if (!part.calls) return;
    result.triangles += part.triangles; result.calls += part.calls;
    result.points += part.points; result.lines += part.lines;
    if (object instanceof THREE.Mesh) result.meshes++;
    result.parts[object.name || object.uuid] = part;
  });
  return result;
}

declare global { interface Window { __fluffaStadiumMetrics?: StadiumMetrics } }
