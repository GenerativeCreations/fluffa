import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { buildAmbientKit, createAmbientMaterials, updateAmbientMaterials } from "../src/scene/stadium/AmbientFX";
import { layoutBowlTiers, sampleBowlPath } from "../src/scene/stadium/bowlGeometry";
import { triangleCount } from "../src/scene/stadium/geometry";
import {
  advanceGoalPulse,
  buildRegionalCrowd,
  buildRegionalFlags,
  createGoalPulseTracker,
  goalCelebrationOpacity,
  regionalSectionColor,
  REGIONAL_FLAG_COUNT,
  REGIONAL_SEATS_PER_ROW,
} from "../src/scene/stadium/regionalCrowdGeometry";

const bowl = { roof: "sails", shape: "openEnd", tiers: 2, rake: .85, tierGap: 2.8, facade: "piers", corners: "none" };
const crowd = { home: "#d21034", accent: "#ffffff", tifo: "TEST", tifoPattern: "checker", ultrasEnd: "near", flagRing: true, bounce: 1.2 };

function digestKit(kit) {
  const hash = createHash("sha256");
  for (const item of kit.layers) {
    hash.update(item.name);
    for (const name of Object.keys(item.geometry.attributes).sort()) {
      const attribute = item.geometry.getAttribute(name);
      hash.update(name);
      hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    }
  }
  return hash.digest("hex");
}

function disposeKit(kit) {
  for (const item of kit.layers) item.geometry.dispose();
}

describe("regional stadium crowd", () => {
  test("96 seats per row follow the same open bowl path without far-end ghosts", () => {
    const path = sampleBowlPath("openEnd");
    const layout = layoutBowlTiers(bowl);
    const generated = buildRegionalCrowd(crowd, path, layout, "#2355aa", ["#7a5135", "#d7b98a"]);
    expect(generated.count).toBe(REGIONAL_SEATS_PER_ROW * 4 * 2);
    expect(generated.triangles).toBe(4608);
    const centers = generated.geometry.getAttribute("center");
    expect(centers.count).toBe(generated.count * 18);
    for (let index = 0; index < centers.count; index += 18) {
      const x = centers.getX(index), z = centers.getZ(index);
      expect(z < -58 && Math.abs(x) < 90).toBe(false);
    }
    generated.geometry.dispose();
  });

  test("section patterns are deterministic and remain visually distinct", () => {
    const signatures = ["stripes", "checker", "fern", "wall"].map(pattern => {
      const values = [];
      for (let section = 0; section < 16; section++) for (let row = 0; row < 4; row++) {
        values.push(regionalSectionColor(pattern, section, 1, row, section > 9) ? "1" : "0");
      }
      expect(values).toContain("0");
      expect(values).toContain("1");
      return values.join("");
    });
    expect(new Set(signatures).size).toBe(4);
  });

  test("shirt sections preserve away and ultras colors around a neutral fur band", () => {
    const path = sampleBowlPath("oval");
    const layout = layoutBowlTiers({ ...bowl, shape: "oval" });
    const home = "#a01020", accent = "#20a030", away = "#3040b0";
    const furs = ["#73553a", "#d8bd95"];
    const generated = buildRegionalCrowd({ ...crowd, home, accent, tifoPattern: "stripes", ultrasEnd: "far" }, path, layout, away, furs);
    const colors = generated.geometry.getAttribute("color");
    const shirtAt = (tier, row, seat) => {
      const spectator = (tier * layout.rowsPerTier + row) * REGIONAL_SEATS_PER_ROW + seat;
      return new THREE.Color(colors.getX(spectator * 18), colors.getY(spectator * 18), colors.getZ(spectator * 18));
    };
    const expectColor = (actual, expected) => {
      const color = new THREE.Color(expected);
      expect(actual.r).toBeCloseTo(color.r, 6);
      expect(actual.g).toBeCloseTo(color.g, 6);
      expect(actual.b).toBeCloseTo(color.b, 6);
    };
    expectColor(shirtAt(0, 3, 6), away); // away sections take precedence over the band
    expectColor(shirtAt(0, 3, 30), furs[1]); // upper neutral band outside away/ultras
    expectColor(shirtAt(0, 0, 30), home); // ordinary home section
    expectColor(shirtAt(0, 3, 60), home); // ultras remain the authored home mosaic
    generated.geometry.dispose();
  });

  test("an open view gap rejects a contradictory far-end ultras section", () => {
    const path = sampleBowlPath("openEnd");
    const layout = layoutBowlTiers(bowl);
    const invalid = { ...crowd, ultrasEnd: "far" };
    expect(() => buildRegionalCrowd(invalid, path, layout, "#2355aa", ["#7a5135"])).toThrow("ultrasEnd=near");
    expect(() => buildRegionalFlags(invalid, path, layout)).toThrow("ultrasEnd=near");
  });

  test("optional rim flags use spec colors and share the open perimeter", () => {
    const path = sampleBowlPath("horseshoe");
    const layout = layoutBowlTiers(bowl);
    const flags = buildRegionalFlags(crowd, path, layout);
    expect(flags).not.toBeNull();
    expect(triangleCount(flags)).toBe(REGIONAL_FLAG_COUNT * 3 * 5 * 2); // three bands, five folds
    const colors = flags.getAttribute("color"), centers = flags.getAttribute("center");
    const expected = [new THREE.Color("#d21034"), new THREE.Color("#ffffff")];
    for (let index = 0; index < colors.count; index++) {
      const value = new THREE.Color(colors.getX(index), colors.getY(index), colors.getZ(index));
      expect(expected.some(color => Math.hypot(color.r - value.r, color.g - value.g, color.b - value.b) < 1e-6)).toBe(true);
      expect(centers.getZ(index) < -80 && Math.abs(centers.getX(index)) < 55).toBe(false);
    }
    flags.dispose();
    expect(buildRegionalFlags({ ...crowd, flagRing: false }, path, layout)).toBeNull();
  });

  test("goal pulse arms on a live session and never replays hydrated scores", () => {
    const tracker = createGoalPulseTracker();
    expect(advanceGoalPulse(tracker, "identity-a:1", true, 2, 10)).toBe(false);
    expect(advanceGoalPulse(tracker, "identity-a:1", true, 3, 11)).toBe(true);
    expect(tracker.lastGoalAt).toBe(11);
    expect(advanceGoalPulse(tracker, "identity-a:1", false, 0, 12)).toBe(false);
    expect(advanceGoalPulse(tracker, "identity-a:1", true, 3, 13)).toBe(false);
    expect(advanceGoalPulse(tracker, "identity-a:2", true, 8, 14)).toBe(false);
    expect(advanceGoalPulse(tracker, "identity-a:2", true, 7, 15)).toBe(false);
    expect(advanceGoalPulse(tracker, "identity-a:2", true, 8, 16)).toBe(true);
    expect(goalCelebrationOpacity(tracker, 16)).toBe(1);
    expect(goalCelebrationOpacity(tracker, 19.6)).toBeCloseTo(.5, 6);
    expect(goalCelebrationOpacity(tracker, 20)).toBe(0);
    expect(advanceGoalPulse(tracker, "identity-b:9", true, 12, 20.1)).toBe(false);
    expect(goalCelebrationOpacity(tracker, 20.1)).toBe(0);
  });
});

describe("regional ambient effects", () => {
  test("every weather kit is deterministic, distinct, finite, and bounded", () => {
    const weather = ["petals", "snow", "rain", "aurora", "confettiPlus", "heatshimmer"];
    const signatures = new Set();
    for (const kind of weather) {
      const first = buildAmbientKit(kind, false, false);
      const second = buildAmbientKit(kind, false, false);
      expect(first.metrics.calls).toBe(1);
      expect(first.metrics.vertices).toBeLessThanOrEqual(500);
      expect(first.metrics.triangles).toBeLessThanOrEqual(200);
      for (const item of first.layers) for (const attribute of Object.values(item.geometry.attributes)) {
        expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
      }
      expect(digestKit(first)).toBe(digestKit(second));
      signatures.add(digestKit(first));
      disposeKit(first); disposeKit(second);
    }
    expect(signatures.size).toBe(weather.length);
  });

  test("mist and night add at most two static passes", () => {
    const kit = buildAmbientKit("aurora", true, true);
    expect(kit.layers.map(item => item.name)).toEqual(["aurora", "mist", "night-stars"]);
    expect(kit.metrics.calls).toBe(3);
    expect(kit.metrics.vertices).toBeLessThan(800);
    expect(kit.metrics.triangles).toBeLessThan(400);
    disposeKit(kit);
    expect(() => buildAmbientKit("hail")).toThrow();
  });

  test("confetti material stays out of submission until a new goal and resets across sessions", () => {
    const kit = buildAmbientKit("confettiPlus");
    const materials = createAmbientMaterials(kit.layers);
    const tracker = createGoalPulseTracker();
    const goalPulse = { current: tracker };
    expect(materials[0].visible).toBe(false);
    advanceGoalPulse(tracker, "identity-a:1", true, 4, 10);
    updateAmbientMaterials(materials, kit.layers, 10, goalPulse);
    expect(materials[0].visible).toBe(false);
    advanceGoalPulse(tracker, "identity-a:1", true, 5, 11);
    updateAmbientMaterials(materials, kit.layers, 11, goalPulse);
    expect(materials[0].visible).toBe(true);
    expect(materials[0].uniforms.opacity.value).toBeCloseTo(.88, 6);
    advanceGoalPulse(tracker, "identity-a:2", true, 9, 11.1);
    updateAmbientMaterials(materials, kit.layers, 11.1, goalPulse);
    expect(materials[0].visible).toBe(false);
    expect(materials[0].uniforms.opacity.value).toBe(0);
    for (const material of materials) material.dispose();
    disposeKit(kit);
  });
});
