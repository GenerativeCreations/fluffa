import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { buildBowl, triangleCount } from "../src/scene/stadium/geometry";
import { buildBowlKit, layoutBowlTiers, layoutRoofFinial, layoutRoofSupportSegments, sampleBowlPath } from "../src/scene/stadium/bowlGeometry";

const base = { roof: "ring", shape: "oval", tiers: 2, rake: 2.55 / 3.1, tierGap: 2.8, facade: "piers", corners: "pylons", material: "#426b45", trim: "#e7cf86" };
const variants = {
  roof: ["none", "ring", "cantilever", "tent", "aframe", "sails", "pagoda"],
  shape: ["oval", "rect", "horseshoe", "openEnd"],
  facade: ["none", "arches", "piers", "adobe", "glass", "timber"],
  corners: ["none", "towers", "screens", "pylons"],
};

function dispose(kit) {
  kit.opaque.dispose();
  kit.nightEmissive?.dispose();
}

function positionDigest(geometry) {
  const position = geometry.getAttribute("position").array;
  return createHash("sha256").update(Buffer.from(position.buffer, position.byteOffset, position.byteLength)).digest("hex");
}

function expectFiniteAndBudgeted(kit) {
  for (const geometry of [kit.opaque, kit.nightEmissive].filter(Boolean)) {
    for (const attribute of Object.values(geometry.attributes)) {
      expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
    }
    geometry.computeBoundingBox();
    expect(Number.isFinite(geometry.boundingBox.min.x)).toBe(true);
    expect(Number.isFinite(geometry.boundingBox.max.y)).toBe(true);
  }
  expect(kit.metrics.triangles).toBeLessThanOrEqual(5000);
  expect(kit.metrics.calls).toBeLessThanOrEqual(2);
  expect(kit.metrics.architectureDetailTriangles).toBeLessThanOrEqual(400);
}

describe("parameterized stadium bowl kits", () => {
  test("legacy Brazil buildBowl stays byte-for-byte stable", () => {
    const geometry = buildBowl();
    const position = geometry.getAttribute("position").array;
    const digest = createHash("sha256").update(Buffer.from(position.buffer, position.byteOffset, position.byteLength)).digest("hex");
    expect(triangleCount(geometry)).toBe(4496);
    // Changed once on purpose: the cream fascia moved off the riser it was flickering against.
    expect(digest).toBe("1529ffa0c3613bcc97bdaaec156a7ad135375394ca90d2d781021d0cef6f9197");
    geometry.dispose();
  });

  test("all roof, shape, facade, corner, and night-rim variants are finite and budgeted", () => {
    for (const [field, values] of Object.entries(variants)) {
      const distinct = new Set();
      for (const value of values) {
        const kit = buildBowlKit({ ...base, [field]: value }, true);
        expectFiniteAndBudgeted(kit);
        expect(kit.nightEmissive === null).toBe(field === "roof" && value === "none" && base.facade !== "glass");
        distinct.add(positionDigest(kit.opaque));
        dispose(kit);
      }
      expect(distinct.size).toBe(values.length);
    }
    const day = buildBowlKit(base, false);
    expect(day.nightEmissive).toBeNull();
    dispose(day);
  });

  test("night glass and roof rim share one emissive submission while daylight stays opaque", () => {
    const nightGlass = buildBowlKit({ ...base, facade: "glass" }, true);
    const glassWithoutRoof = buildBowlKit({ ...base, facade: "glass", roof: "none" }, true);
    const dayGlass = buildBowlKit({ ...base, facade: "glass" }, false);
    expect(nightGlass.nightEmissive).not.toBeNull();
    expect(glassWithoutRoof.nightEmissive).not.toBeNull();
    expect(dayGlass.nightEmissive).toBeNull();
    expect(nightGlass.metrics.calls).toBe(2);
    expect(glassWithoutRoof.metrics.calls).toBe(2);
    expect(triangleCount(nightGlass.nightEmissive)).toBeGreaterThan(triangleCount(glassWithoutRoof.nightEmissive));
    dispose(nightGlass); dispose(glassWithoutRoof); dispose(dayGlass);
  });

  test("regional facade and roof accents stay merged, bounded, and absent for an undecorated bowl", () => {
    const undecorated = buildBowlKit({ ...base, roof: "none", facade: "none", corners: "none" });
    expect(undecorated.metrics.architectureDetailTriangles).toBe(0);
    for (const facade of variants.facade) {
      const kit = buildBowlKit({ ...base, roof: "none", facade, corners: "none" });
      expect(kit.metrics.architectureDetailTriangles).toBe(facade === "none" ? 0 : facade === "adobe" ? 224 : facade === "glass" ? 192 : 176);
      expect(kit.metrics.calls).toBe(1);
      dispose(kit);
    }
    for (const roof of variants.roof) {
      const kit = buildBowlKit({ ...base, roof, facade: "none", corners: "none" }, true);
      const expected = roof === "none" ? 0 : roof === "aframe" ? 96 : roof === "sails" ? 144 : 48;
      expect(kit.metrics.architectureDetailTriangles).toBe(expected);
      expect(kit.metrics.calls).toBe(roof === "none" ? 1 : 2);
      dispose(kit);
    }
    dispose(undecorated);
  });

  test("roof beams follow and slightly engage their source canopy segments", () => {
    for (const [roof, expectedSegments] of [["ring", 1], ["cantilever", 1], ["aframe", 2], ["sails", 3]]) {
      const segments = layoutRoofSupportSegments(roof, 27.6, 24.5);
      expect(segments).toHaveLength(expectedSegments);
      for (const segment of segments) {
        const sourceVector = [
          segment.surfaceTo[0] - segment.surfaceFrom[0],
          segment.surfaceTo[1] - segment.surfaceFrom[1],
        ];
        const beamVector = [
          segment.beamTo[0] - segment.beamFrom[0],
          segment.beamTo[1] - segment.beamFrom[1],
        ];
        expect(Math.hypot(...beamVector)).toBeCloseTo(Math.hypot(...sourceVector), 8);
        for (const [surface, beam] of [[segment.surfaceFrom, segment.beamFrom], [segment.surfaceTo, segment.beamTo]]) {
          expect(Math.hypot(beam[0] - surface[0], beam[1] - surface[1])).toBeCloseTo(.12, 8);
          expect(beam[1]).toBeGreaterThan(surface[1]);
          // The .28 beam crosses the surface by .02 along its support normal: attached, never floating.
          expect(segment.normalOffset - .28 / 2).toBeCloseTo(-.02, 8);
        }
      }
    }
    expect(layoutRoofSupportSegments("none", 27.6, 24.5)).toHaveLength(0);
    expect(layoutRoofSupportSegments("tent", 27.6, 24.5)).toHaveLength(0);
    expect(layoutRoofSupportSegments("pagoda", 27.6, 24.5)).toHaveLength(0);
    expect(layoutRoofFinial("tent", 27.6, 24.5)).toMatchObject({ baseY: 35.2, height: 1.5 });
    expect(layoutRoofFinial("pagoda", 27.6, 24.5)).toMatchObject({ baseY: 30.62, height: 1.6 });
    expect(layoutRoofFinial("ring", 27.6, 24.5)).toBeNull();
  });

  test("regional architectural accents never bridge horseshoe or open-end sightlines", () => {
    for (const shape of ["horseshoe", "openEnd"]) {
      for (const roof of variants.roof) {
        for (const facade of variants.facade) {
          const kit = buildBowlKit({ ...base, shape, roof, facade, corners: "none" }, true);
          const mesh = new THREE.Mesh(kit.opaque, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
          for (const y of [3, kit.layout.topY + 5]) {
            const hits = new THREE.Raycaster(
              new THREE.Vector3(0, y, -120),
              new THREE.Vector3(0, 0, 1),
              0,
              65,
            ).intersectObject(mesh, false);
            expect(hits, `${shape}/${roof}/${facade}/y=${y}`).toHaveLength(0);
          }
          mesh.material.dispose();
          dispose(kit);
        }
      }
    }
  });

  test("arches expose the concourse through real openings for every bowl shape and height", () => {
    for (const shape of variants.shape) {
      for (const dimensions of [{ tiers: 1, rake: .35, tierGap: 0 }, { tiers: 3, rake: 1.2, tierGap: 6 }]) {
        const config = { ...base, ...dimensions, shape, roof: "none", facade: "arches" };
        const kit = buildBowlKit(config);
        const pathIndex = Math.round((kit.path.points.length - (kit.path.closed ? 0 : 1)) * .25);
        const first = kit.path.points[pathIndex];
        const next = kit.path.points[(pathIndex + 1) % kit.path.points.length];
        const point = kit.path.pointAt(.25, kit.layout.outerRadial + 3);
        const spacing = Math.hypot(next.x - first.x, next.z - first.z);
        const height = Math.max(6, kit.layout.topY);
        const crownTop = height - .6;
        const radius = Math.min(7, Math.max(2.4, spacing * .42), crownTop - 2.2);
        const springY = crownTop - radius;
        expect(springY).toBeGreaterThanOrEqual(2.2);
        expect(springY + radius - .6).toBeCloseTo(height - 1.2, 6);
        const mesh = new THREE.Mesh(kit.opaque, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        const facadeHits = (y, tangent = 0) => {
          const origin = new THREE.Vector3(
            point.x + point.tx * tangent,
            y,
            point.z + point.tz * tangent,
          );
          const direction = new THREE.Vector3(-point.nx, 0, -point.nz);
          return new THREE.Raycaster(origin, direction, 0, 5.5).intersectObject(mesh, false);
        };
        const passageY = Math.min(2, springY * .5);
        expect(facadeHits(passageY)).toHaveLength(0);
        expect(facadeHits(passageY, radius)).not.toHaveLength(0);
        expect(facadeHits(springY + radius - .25)).not.toHaveLength(0);
        if (!kit.path.closed) {
          const end = kit.path.points[0];
          const outerTier = kit.layout.tiers.at(-1);
          const radial = outerTier.radialStart + kit.layout.tierDepth * .5;
          const endCenter = new THREE.Vector3(
            end.x + end.nx * radial,
            .5,
            end.z + end.nz * radial,
          );
          expect(new THREE.Raycaster(
            endCenter.clone().add(new THREE.Vector3(-end.tx * 3, 0, -end.tz * 3)),
            new THREE.Vector3(end.tx, 0, end.tz),
            0,
            5,
          ).intersectObject(mesh, false)).not.toHaveLength(0);
        }

        const backed = buildBowlKit({ ...config, facade: "piers" });
        const backedMesh = new THREE.Mesh(backed.opaque, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        expect(new THREE.Raycaster(
          new THREE.Vector3(point.x, passageY, point.z),
          new THREE.Vector3(-point.nx, 0, -point.nz),
          0,
          5.5,
        ).intersectObject(backedMesh, false)).not.toHaveLength(0);
        mesh.material.dispose();
        backedMesh.material.dispose();
        dispose(kit);
        dispose(backed);
      }
    }
  });

  test("closed and deliberately open perimeters expose a reusable layout contract", () => {
    for (const shape of variants.shape) {
      const path = sampleBowlPath(shape);
      expect(path.closed).toBe(shape === "oval" || shape === "rect");
      expect(path.isOpening).toBe(!path.closed);
      expect(path.opening?.side ?? null).toBe(path.closed ? null : "far");
      for (const fraction of [0, 0.125, 0.5, 0.875, 1]) {
        const point = path.pointAt(fraction, 4);
        expect([point.x, point.z, point.nx, point.nz, point.tx, point.tz].every(Number.isFinite)).toBe(true);
        expect(Math.hypot(point.nx, point.nz)).toBeCloseTo(1, 6);
      }
      if (path.closed) {
        expect(path.pointAt(0, 4).x).toBeCloseTo(path.pointAt(1, 4).x, 6);
        expect(path.pointAt(0, 4).z).toBeCloseTo(path.pointAt(1, 4).z, 6);
      } else {
        expect(path.opening.from[1]).toBeLessThan(0);
        expect(path.opening.to[1]).toBeLessThan(0);
        expect(Math.hypot(path.opening.to[0] - path.opening.from[0], path.opening.to[1] - path.opening.from[1])).toBeGreaterThan(30);
      }
    }
    const rect = sampleBowlPath("rect");
    expect(rect.points.some(point => Math.abs(point.tx) > 0.2 && Math.abs(point.tz) > 0.2)).toBe(true);
  });

  test("tier count, rake, and gap change explicit row layout rather than hidden geometry constants", () => {
    const one = layoutBowlTiers({ ...base, tiers: 1, rake: 0.5, tierGap: 0 });
    const three = layoutBowlTiers({ ...base, tiers: 3, rake: 1.2, tierGap: 6 });
    expect(one.tiers).toHaveLength(1);
    expect(three.tiers).toHaveLength(3);
    expect(three.topY).toBeGreaterThan(one.topY);
    expect(three.outerRadial).toBeGreaterThan(one.outerRadial);
    expect(three.tiers.flatMap(tier => tier.rows)).toHaveLength(12);
    expect(three.tiers[1].radialStart).toBeCloseTo(12.4 + 6, 6);
    expect(three.tiers[0].rowRise).toBeCloseTo(12.4 * 1.2 / 4, 6);
  });

  test("controlled spec mistakes fail loudly", () => {
    expect(() => layoutBowlTiers({ ...base, tiers: 0 })).toThrow();
    expect(() => layoutBowlTiers({ ...base, tiers: 2.5 })).toThrow();
    expect(() => layoutBowlTiers({ ...base, rake: Number.NaN })).toThrow();
    expect(() => layoutBowlTiers({ ...base, tierGap: -1 })).toThrow();
    expect(() => sampleBowlPath("oval", 8)).toThrow();
    expect(() => sampleBowlPath("oval").pointAt(1.1)).toThrow();
    expect(() => sampleBowlPath("triangle")).toThrow();
    expect(() => buildBowlKit({ ...base, roof: "bubble" })).toThrow();
    expect(() => buildBowlKit({ ...base, facade: "paper" })).toThrow();
  });
});
