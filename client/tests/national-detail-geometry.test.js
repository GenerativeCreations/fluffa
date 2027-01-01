import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { buildNationalDetails } from "../src/scene/stadium/nationalDetailGeometry";
import { layoutBowlTiers, sampleBowlPath } from "../src/scene/stadium/bowlGeometry";
import { triangleCount } from "../src/scene/stadium/geometry";
import { NATIONAL_DETAIL_PROFILES } from "../src/state/nationalDetailProfiles";
import { stadiumSpec } from "../src/state/stadiums";

const gateways = ["arcade", "gable", "timber", "canopy", "lattice", "pylon", "terrace", "truss"];
const forecourts = ["wave", "checker", "rays", "weave", "steps", "garden", "quay", "stone"];
const shapes = ["oval", "rect", "horseshoe", "openEnd"];
const bowl = { roof: "ring", shape: "oval", tiers: 2, rake: .8, tierGap: 2.8, facade: "piers", corners: "pylons" };
const colors = { stone: "#cabd9f", trim: "#648076", accent: "#e1d1a4" };

function digest(geometry) {
  const hash = createHash("sha256");
  for (const name of ["position", "color"]) {
    const value = geometry.getAttribute(name).array;
    hash.update(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return hash.digest("hex");
}

function clusterTransform(center) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(center.x, 0, center.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(center.tz, -center.tx), 0)),
    new THREE.Vector3(1, 1, 1),
  );
}

function localSamples(geometry, center, accept) {
  const transform = clusterTransform(center).invert();
  const position = geometry.getAttribute("position"), color = geometry.getAttribute("color"), samples = [];
  for (let index = 0; index < position.count; index++) {
    const point = new THREE.Vector3(position.getX(index), position.getY(index), position.getZ(index)).applyMatrix4(transform);
    const tint = new THREE.Color(color.getX(index), color.getY(index), color.getZ(index));
    if (accept(point, tint)) samples.push(point);
  }
  return samples;
}

function sameColor(a, b) {
  return Math.abs(a.r - b.r) < 1e-5 && Math.abs(a.g - b.g) < 1e-5 && Math.abs(a.b - b.b) < 1e-5;
}

describe("national entrance and forecourt geometry", () => {
  test("all authored country profiles are deterministic, finite and inside their cluster budget", () => {
    expect(Object.keys(NATIONAL_DETAIL_PROFILES)).toHaveLength(48);
    for (let id = 0; id < 48; id++) {
      const profile = NATIONAL_DETAIL_PROFILES[id], spec = stadiumSpec(id);
      const path = sampleBowlPath(spec.bowl.shape ?? "oval"), layout = layoutBowlTiers(spec.bowl);
      const first = buildNationalDetails(profile, path, layout), second = buildNationalDetails(profile, path, layout);
      expect(digest(second), `${id}:${profile.note}`).toBe(digest(first));
      expect(triangleCount(first), `${id}:${profile.note}`).toBeLessThanOrEqual(profile.clusters === 1 ? 250 : 500);
      expect(Object.keys(first.attributes).sort()).toEqual(["color", "normal", "position"]);
      expect(first.groups).toHaveLength(0);
      for (const attribute of Object.values(first.attributes)) {
        expect(Array.from(attribute.array).every(Number.isFinite), `${id}:${profile.note}`).toBe(true);
      }
      expect(first.getAttribute("color").count).toBe(first.getAttribute("position").count);
      first.dispose(); second.dispose();
    }
  });

  test("all eight gateways and forecourts remain structurally distinct below 500 triangles", () => {
    const path = sampleBowlPath("oval"), layout = layoutBowlTiers(bowl);
    const gatewayDigests = new Set(), forecourtDigests = new Set();
    for (const gateway of gateways) {
      const geometry = buildNationalDetails({ gateway, forecourt: "stone", ...colors }, path, layout);
      expect(triangleCount(geometry), gateway).toBeLessThanOrEqual(500);
      gatewayDigests.add(digest(geometry)); geometry.dispose();
    }
    for (const forecourt of forecourts) {
      const geometry = buildNationalDetails({ gateway: "truss", forecourt, ...colors }, path, layout);
      expect(triangleCount(geometry), forecourt).toBeLessThanOrEqual(500);
      forecourtDigests.add(digest(geometry)); geometry.dispose();
    }
    expect(gatewayDigests.size).toBe(gateways.length);
    expect(forecourtDigests.size).toBe(forecourts.length);
  });

  test("both clusters stay outside every bowl and clear deliberate far openings", () => {
    for (const shape of shapes) {
      const path = sampleBowlPath(shape), layout = layoutBowlTiers({ ...bowl, shape });
      const fractions = path.closed ? [.15, .35] : [.35, .65];
      const centers = fractions.map(fraction => path.pointAt(fraction, layout.outerRadial + 16));
      const geometry = buildNationalDetails({ gateway: "lattice", forecourt: "garden", ...colors }, path, layout);
      const positions = geometry.getAttribute("position");
      let minOutward = Infinity, maxOutward = -Infinity;
      for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index), z = positions.getZ(index);
        const center = centers.reduce((nearest, candidate) =>
          Math.hypot(x - candidate.x, z - candidate.z) < Math.hypot(x - nearest.x, z - nearest.z) ? candidate : nearest);
        const outward = (x - center.x) * center.nx + (z - center.z) * center.nz;
        minOutward = Math.min(minOutward, outward); maxOutward = Math.max(maxOutward, outward);
      }
      expect(minOutward, shape).toBeGreaterThanOrEqual(-10.01);
      expect(layout.outerRadial + 16 + minOutward, shape).toBeGreaterThan(layout.outerRadial + 5.9);
      expect(maxOutward, shape).toBeLessThanOrEqual(4.01);
      expect(geometry.boundingBox.min.y, shape).toBeGreaterThanOrEqual(.099);
      expect(geometry.boundingBox.max.y, shape).toBeLessThanOrEqual(8);
      if (path.opening) for (const center of centers) {
        expect(Math.hypot(center.x - path.opening.from[0], center.z - path.opening.from[1]), shape).toBeGreaterThan(150);
        expect(Math.hypot(center.x - path.opening.to[0], center.z - path.opening.to[1]), shape).toBeGreaterThan(150);
      }
      geometry.dispose();
    }
  });

  test("every gateway keeps a real center passage through its structural depth", () => {
    for (const shape of shapes) for (const gateway of gateways) {
      const path = sampleBowlPath(shape), layout = layoutBowlTiers({ ...bowl, shape });
      const center = path.pointAt(.35, layout.outerRadial + 16);
      const geometry = buildNationalDetails({ gateway, forecourt: "stone", clusters: 1, ...colors }, path, layout);
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material);
      const origin = new THREE.Vector3(center.x - center.nx * 4, 2.4, center.z - center.nz * 4);
      const hits = new THREE.Raycaster(origin, new THREE.Vector3(center.nx, 0, center.nz), 0, 12).intersectObject(mesh, false);
      expect(hits, `${shape}:${gateway}`).toHaveLength(0);
      geometry.dispose(); material.dispose();
    }
  });

  test("surface patterns stay raised and horizontal while canopy roofs overlap their supports", () => {
    const path = sampleBowlPath("oval"), layout = layoutBowlTiers(bowl);
    const center = path.pointAt(.35, layout.outerRadial + 16), stone = new THREE.Color(colors.stone);
    const isPattern = (point, tint) => !sameColor(tint, stone) && point.y < 5 && point.z < 1;
    for (const [forecourt, expectedVertices] of [["wave", 108], ["weave", 36]]) {
      // Gable's trim/accent begins above y=5, so low non-stone vertices isolate the paving motif.
      const geometry = buildNationalDetails({ gateway: "gable", forecourt, clusters: 1, ...colors }, path, layout);
      const samples = localSamples(geometry, center, isPattern);
      expect(samples, forecourt).toHaveLength(expectedVertices);
      for (const point of samples) expect(point.y, forecourt).toBeCloseTo(.106, 5);
      geometry.dispose();
    }

    const canopy = buildNationalDetails({ gateway: "canopy", forecourt: "stone", clusters: 1, ...colors }, path, layout);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(canopy, material);
    const transform = clusterTransform(center);
    for (const side of [-1, 1]) {
      const posts = localSamples(canopy, center, (point, tint) => sameColor(tint, stone) && point.y > 1 && Math.abs(point.x - side * 5) < .6 && Math.abs(point.z - 2) < .6);
      const postTop = Math.max(...posts.map(point => point.y));
      const origin = new THREE.Vector3(side * 5, 0, 2).applyMatrix4(transform);
      const roofUnderside = new THREE.Raycaster(origin, new THREE.Vector3(0, 1, 0), 0, 9)
        .intersectObject(mesh, false)
        .find(hit => hit.point.y > 4 && hit.face && hit.face.normal.y < -.5);
      expect(posts.length, String(side)).toBeGreaterThan(0);
      expect(roofUnderside, String(side)).toBeDefined();
      expect(postTop - roofUnderside.point.y, String(side)).toBeGreaterThan(.1);
      expect(postTop - roofUnderside.point.y, String(side)).toBeLessThan(.2);
    }
    material.dispose();
    canopy.dispose();
  });

  test("controlled profile mistakes fail loudly", () => {
    const path = sampleBowlPath("oval"), layout = layoutBowlTiers(bowl);
    expect(() => buildNationalDetails({ gateway: "arcade", forecourt: "stone", clusters: 3, ...colors }, path, layout)).toThrow(RangeError);
    expect(() => buildNationalDetails({ gateway: "unknown", forecourt: "stone", ...colors }, path, layout)).toThrow(RangeError);
    expect(() => buildNationalDetails({ gateway: "arcade", forecourt: "unknown", ...colors }, path, layout)).toThrow(RangeError);
  });
});
