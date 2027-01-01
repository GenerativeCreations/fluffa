import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { COUNTRIES } from "../src/state/countries";
import { NATIONAL_STADIUM_IDENTITIES, NATIONAL_STADIUMS, TIER1_LANDMARK_ALIASES } from "../src/state/nationalStadiums";
import { STADIUM_ARCHETYPES } from "../src/state/stadiumArchetypes";
import { buildBowlKit } from "../src/scene/stadium/bowlGeometry";
import { buildRegionalEnvironment, buildRegionalWater } from "../src/scene/stadium/regionalEnvironment";
import { buildRegionalCrowd, buildRegionalFlags } from "../src/scene/stadium/regionalCrowdGeometry";
import { buildAmbientKit } from "../src/scene/stadium/AmbientFX";
import { buildLandmark } from "../src/scene/stadium/landmarks";
import { triangleCount } from "../src/scene/stadium/geometry";
import { buildSky } from "../src/scene/stadium/environment";
import { buildApron, buildBoardTrim, buildWaterGlints } from "../src/scene/stadium/stadiumDecor";
import { buildNationalDetails } from "../src/scene/stadium/nationalDetailGeometry";
import { NATIONAL_DETAIL_PROFILES } from "../src/state/nationalDetailProfiles";

const expectedIds = Array.from({ length: 47 }, (_, index) => index + 1);

function disposeAll(items) {
  for (const item of items) item?.dispose();
}

describe("authored non-Brazil national stadium table", () => {
  test("covers persisted country ids 1..47 exactly without a fallback or Brazil override", () => {
    expect(Object.keys(NATIONAL_STADIUMS).map(Number)).toEqual(expectedIds);
    expect(Object.keys(NATIONAL_STADIUM_IDENTITIES).map(Number)).toEqual(expectedIds);
    expect(NATIONAL_STADIUMS[0]).toBeUndefined();
    expect(NATIONAL_STADIUM_IDENTITIES[0]).toBeUndefined();
    for (const id of expectedIds) {
      const identity = NATIONAL_STADIUM_IDENTITIES[id];
      const spec = NATIONAL_STADIUMS[id];
      expect(identity.id).toBe(id);
      expect(identity.nation).toBe(COUNTRIES[id].name);
      expect(spec).toBeDefined();
      expect(spec).not.toBe(STADIUM_ARCHETYPES[identity.archetype]);
      expect(spec.archetype).toBe(identity.archetype);
      expect(spec.sky).not.toBe(STADIUM_ARCHETYPES[identity.archetype].sky);
      expect(spec.light).not.toBe(STADIUM_ARCHETYPES[identity.archetype].light);
      expect(spec.bowl).not.toBe(STADIUM_ARCHETYPES[identity.archetype].bowl);
      expect(spec.terrain).not.toBe(STADIUM_ARCHETYPES[identity.archetype].terrain);
      expect(spec.crowd).not.toBe(STADIUM_ARCHETYPES[identity.archetype].crowd);
      expect(spec.details).toBe(NATIONAL_DETAIL_PROFILES[id]);
      if (spec.sky.sun && STADIUM_ARCHETYPES[identity.archetype].sky.sun) {
        expect(spec.sky.sun).not.toBe(STADIUM_ARCHETYPES[identity.archetype].sky.sun);
        expect(spec.sky.sun.position).not.toBe(STADIUM_ARCHETYPES[identity.archetype].sky.sun.position);
      }
      expect(spec.terrain.props).toBe(identity.props);
      expect(spec.crowd.home).toBe(COUNTRIES[id].kit.jersey);
      expect(spec.crowd.accent).toBe(COUNTRIES[id].kit.accent);
      expect(spec.crowd.tifo.length).toBeGreaterThan(0);
      expect(identity.weatherNote.length).toBeGreaterThan(0);
      expect(identity.crowdNote.length).toBeGreaterThan(0);
      if (identity.landmarkTier === "none") expect(spec.landmark).toBeUndefined();
      else expect(spec.landmark).toBeDefined();
      if (identity.landmarkTier === "tier2") expect(identity.sourceLandmark).not.toBeNull();
    }
  });

  test("Tier-1 source aliases cover every required hero geometry and retain named variants", () => {
    expect(Object.keys(TIER1_LANDMARK_ALIASES)).toHaveLength(20);
    expect(new Set(Object.values(TIER1_LANDMARK_ALIASES)).size).toBe(17);
    const used = new Set(Object.values(NATIONAL_STADIUMS).map(spec => spec.landmark).filter(Boolean));
    for (const landmark of Object.values(TIER1_LANDMARK_ALIASES)) expect(used.has(landmark)).toBe(true);
  });

  test("every named Tier-2 source identity resolves to its authored silhouette", () => {
    const expected = {
      1: "obelisk", 2: "eiffel", 3: "gate", 4: "sagrada", 6: "belem", 8: "atomium",
      12: "ntower", 16: "dubrovnik", 17: "lamano", 18: "andes", 19: "cntower",
      21: "kasbah", 27: "algiers", 33: "hagia", 34: "parthenon", 36: "wawel",
      38: "longhouses", 40: "moher", 41: "milford", 46: "wat", 47: "borobudur",
    };
    for (const [id, landmark] of Object.entries(expected)) {
      expect(NATIONAL_STADIUM_IDENTITIES[id].landmarkTier, `${id}/${landmark}`).toBe("tier2");
      expect(NATIONAL_STADIUMS[id].landmark, `${id}/${landmark}`).toBe(landmark);
    }
    expect(NATIONAL_STADIUMS[31].landmark).toBe("torch");
  });

  test("visually failed closest pairs now differ in non-color architecture and terrain", () => {
    const structure = id => {
      const spec = NATIONAL_STADIUMS[id];
      return {
        landmark: spec.landmark,
        bowl: {
          shape: spec.bowl.shape,
          roof: spec.bowl.roof,
          tiers: spec.bowl.tiers,
          rake: spec.bowl.rake,
          facade: spec.bowl.facade,
          corners: spec.bowl.corners,
        },
        terrain: {
          hills: spec.terrain.hills,
          water: spec.terrain.water,
          settlement: spec.terrain.settlement,
        },
      };
    };
    for (const [home, peer] of [[13, 15], [21, 27], [30, 31], [4, 16]]) {
      expect(structure(home), `${COUNTRIES[home].name}/${COUNTRIES[peer].name}`).not.toEqual(structure(peer));
    }

    expect(NATIONAL_STADIUMS[13]).toMatchObject({ bowl: { shape: "oval", tiers: 2 }, terrain: { water: "none", hills: 2 }, crowd: { ultrasEnd: "far" } });
    expect(NATIONAL_STADIUMS[15]).toMatchObject({ bowl: { shape: "openEnd", tiers: 1, roof: "none" }, terrain: { water: "bay", hills: 1 }, crowd: { ultrasEnd: "near" } });
    expect(NATIONAL_STADIUMS[21]).toMatchObject({ landmark: "kasbah", bowl: { shape: "horseshoe" }, terrain: { hills: 3, settlement: "none" }, crowd: { ultrasEnd: "near" } });
    expect(NATIONAL_STADIUMS[27]).toMatchObject({ landmark: "algiers", bowl: { shape: "rect" }, terrain: { water: "bay", settlement: "hillside" }, crowd: { ultrasEnd: "far" } });
    expect(NATIONAL_STADIUMS[30]).toMatchObject({ landmark: "skyline", bowl: { shape: "rect", facade: "glass", tiers: 2 }, crowd: { ultrasEnd: "far" } });
    expect(NATIONAL_STADIUMS[31]).toMatchObject({ landmark: "torch", bowl: { shape: "horseshoe", roof: "tent", tiers: 1 }, crowd: { ultrasEnd: "near" } });
    expect(NATIONAL_STADIUMS[4]).toMatchObject({ landmark: "sagrada", bowl: { shape: "oval", tiers: 2 }, terrain: { water: "none" }, crowd: { ultrasEnd: "far" } });
    expect(NATIONAL_STADIUMS[16]).toMatchObject({ landmark: "dubrovnik", bowl: { shape: "openEnd", tiers: 1 }, terrain: { water: "bay", settlement: "terraced" }, crowd: { ultrasEnd: "near" } });
  });

  test("every national structure differs without relying on names, colors, text or decorative patterns", () => {
    const signatures = new Set();
    for (const spec of Object.values(NATIONAL_STADIUMS)) {
      const signature = JSON.stringify({
        landmark: spec.landmark,
        bowl: [spec.bowl.shape, spec.bowl.roof, spec.bowl.tiers, spec.bowl.facade],
        terrain: [spec.terrain.props, spec.terrain.hills, spec.terrain.water, spec.terrain.settlement],
      });
      expect(signatures.has(signature)).toBe(false);
      signatures.add(signature);
    }
    expect(signatures.size).toBe(47);
  });

  test("representative source identities retain exact mood and motif decisions", () => {
    expect(NATIONAL_STADIUM_IDENTITIES[16]).toMatchObject({ nation: "Croatia", sourceLandmark: "fortress (Dubrovnik)", landmarkTier: "tier2", crowdNote: "checkerboard tifo" });
    expect(NATIONAL_STADIUMS[16].crowd.tifoPattern).toBe("checker");
    expect(NATIONAL_STADIUMS[16].crowd.bannerMotif).toBeUndefined();
    expect(NATIONAL_STADIUMS[31].crowd.bannerMotif).toBeUndefined();
    expect(NATIONAL_STADIUMS[2].crowd.bannerMotif).toMatchObject({ kind: "tricolor", orientation: "vertical" });
    expect(NATIONAL_STADIUMS[3].crowd.bannerMotif).toMatchObject({ kind: "tricolor", orientation: "horizontal" });
    expect(NATIONAL_STADIUMS[6].crowd.bannerMotif).toEqual({ kind: "wave", colors: ["#006233", "#c8102e"] });
    expect(NATIONAL_STADIUMS[24].crowd.bannerMotif).toEqual({ kind: "pharaoh", colors: ["#c8102e", "#d4af37", "#111111"] });
    expect(NATIONAL_STADIUMS[25].crowd.bannerMotif).toMatchObject({ kind: "rainbow" });
    expect(NATIONAL_STADIUMS[29].crowd.bannerMotif).toEqual({ kind: "wheel", colors: ["#ff9933", "#ffffff", "#138808", "#000080"] });
    expect(NATIONAL_STADIUMS[35].crowd.bannerMotif).toMatchObject({ kind: "swiss-cross" });
    expect(NATIONAL_STADIUMS[36].crowd.bannerMotif).toMatchObject({ kind: "halves" });
    expect(NATIONAL_STADIUMS[39]).toMatchObject({ landmark: "volcano", weather: "aurora", terrain: { props: "tundra" }, light: { night: true } });
    expect(NATIONAL_STADIUMS[41]).toMatchObject({ terrain: { props: "none", density: 0 }, crowd: { tifoPattern: "fern", bannerMotif: { kind: "fern", colors: ["#111111", "#c0c0c0"] } } });
    expect(NATIONAL_STADIUMS[45].crowd.bannerMotif).toEqual({ kind: "wings", colors: ["#ffdd00", "#034ea2", "#d21034"] });
    expect(NATIONAL_STADIUMS[46].crowd.bannerMotif).toEqual({ kind: "elephant", colors: ["#1a2a5e", "#d4af37"] });
    expect(NATIONAL_STADIUMS[47].crowd.bannerMotif).toMatchObject({ kind: "wings", colors: ["#ce1126", "#ffffff"] });
  });

  test("every authored row builds finite geometry inside the complete stadium allocation", () => {
    for (const id of expectedIds) {
      const spec = NATIONAL_STADIUMS[id];
      const bowl = buildBowlKit(spec.bowl, spec.light.night);
      const environment = buildRegionalEnvironment(spec);
      const water = buildRegionalWater(spec.terrain.water ?? "none");
      const crowd = buildRegionalCrowd(spec.crowd, bowl.path, bowl.layout, "#7ca0cc", ["#8b674b"]);
      const flags = buildRegionalFlags(spec.crowd, bowl.path, bowl.layout);
      const ambient = buildAmbientKit(spec.weather, spec.mist, spec.light.night);
      const landmark = spec.landmark ? buildLandmark(spec.landmark, spec.light.night) : null;
      const glints = water ? buildWaterGlints(water) : null;
      const geometries = [bowl.opaque, bowl.nightEmissive, environment.land, environment.windows, water, glints,
        buildNationalDetails(spec.details, bowl.path, bowl.layout),
        buildApron(bowl.path, bowl.layout), buildBoardTrim(spec.bowl.boardTrim, spec.crowd.home, spec.crowd.accent),
        buildSky(), new THREE.PlaneGeometry(2400, 2400), new THREE.PlaneGeometry(35, 6),
        crowd.geometry, flags, landmark,
        ...ambient.layers.map(layer => layer.geometry)].filter(Boolean);
      const triangles = geometries.reduce((sum, geometry) => sum + triangleCount(geometry), 0);
      expect(triangles, `${id}/${COUNTRIES[id].name}`).toBeLessThanOrEqual(15000);
      expect(geometries.length, `${id}/${COUNTRIES[id].name}`).toBeLessThanOrEqual(25);
      for (const geometry of geometries) {
        expect(Array.from(geometry.getAttribute("position").array).every(Number.isFinite), `${id}/${COUNTRIES[id].name}`).toBe(true);
      }
      disposeAll(geometries);
    }
  });
});
