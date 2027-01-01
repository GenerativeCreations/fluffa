import { describe, expect, test } from "bun:test";
import { LineGeometry, LineSegmentsGeometry } from "../client/node_modules/three-stdlib";
import { WebGLInfo } from "../client/node_modules/three/src/renderers/webgl/WebGLInfo.js";
import { boundLineGeometryInstances } from "../client/src/scene/boundedLineGeometry";

describe("explicit line instance counts before material-dependent attribute binding", () => {
  test("a polyline submits exactly six triangles per segment on a cold depth pass", () => {
    const geometry = new LineGeometry().setPositions([0, 0, 0, 1, 0, 0, 1, 0, 1]);
    // No WebGL binding has populated the renderer's private _maxInstanceCount.
    expect("_maxInstanceCount" in geometry).toBe(false);
    boundLineGeometryInstances(geometry);
    expect(geometry.instanceCount).toBe(2);
    const info = WebGLInfo({ TRIANGLES: 4 });
    info.update(geometry.index!.count, 4, geometry.instanceCount);
    expect(info.render.triangles).toBe(12);
    expect(info.render.calls).toBe(1);
    expect(geometry.drawRange.count).toBe(Infinity); // This normal default is not the bug.
    geometry.dispose();
  });

  test("independent segments retain their endpoints and draw range", () => {
    const positions = [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0];
    const geometry = new LineSegmentsGeometry().setPositions(positions);
    const start = geometry.getAttribute("instanceStart");
    const end = geometry.getAttribute("instanceEnd");
    const index = geometry.index;
    boundLineGeometryInstances(geometry);
    expect(geometry.instanceCount).toBe(2);
    expect(geometry.getAttribute("instanceStart")).toBe(start);
    expect(geometry.getAttribute("instanceEnd")).toBe(end);
    expect(geometry.index).toBe(index);
    expect(start.getX(1)).toBe(2);
    expect(end.getX(1)).toBe(3);
    geometry.dispose();
  });

  test("new point data and replacement geometries use current segment counts", () => {
    const geometry = new LineGeometry();
    for (const pointCount of [4, 2, 6]) {
      geometry.setPositions(Array.from({ length: pointCount }, (_, x) => [x, 0, 0]).flat());
      boundLineGeometryInstances(geometry);
      expect(geometry.instanceCount).toBe(pointCount - 1);
    }
    const replacement = new LineGeometry().setPositions([0, 0, 0, 0, 1, 0]);
    boundLineGeometryInstances(replacement);
    expect(replacement.instanceCount).toBe(1);
    geometry.dispose();
    replacement.dispose();
  });

  test("invalid attributes are reported instead of hiding invalid counts as zero", () => {
    const missing = new LineSegmentsGeometry();
    expect(() => boundLineGeometryInstances(missing)).toThrow("matching finite");
    const geometry = new LineSegmentsGeometry().setPositions([0, 0, 0, 1, 0, 0]);
    geometry.deleteAttribute("instanceEnd");
    expect(() => boundLineGeometryInstances(geometry)).toThrow("matching finite");
    missing.dispose();
    geometry.dispose();
  });
});
