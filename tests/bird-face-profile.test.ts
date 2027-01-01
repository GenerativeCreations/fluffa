import { expect, test } from "bun:test";
import { ANIMALS } from "../client/src/state/countries";
import { birdBillHeadOverlap, birdFaceGeometryStats } from "../client/src/scene/BirdFace";
import {
  birdFaceTopology,
  GENERIC_BIRD_NAMES,
  RAPTOR_NAMES,
  resolveBirdFaceProfile,
  type BirdFaceKind,
} from "../client/src/scene/birdFaceProfile";

test("bird profiles use explicit stable species and leave approved families and non-birds alone", () => {
  for (const name of [...GENERIC_BIRD_NAMES, ...RAPTOR_NAMES, "Puffin", "Kiwi", "Pelican"]) {
    const def = Object.values(ANIMALS).find(animal => animal.name === name);
    expect(def, name).toBeDefined();
    expect(resolveBirdFaceProfile(def!), name).toBeDefined();
  }
  for (const key of ["toucan", "penguin", "echidna", "turtle", "tortoise"]) {
    expect(resolveBirdFaceProfile(ANIMALS[key]), key).toBeUndefined();
  }
  const exclusions = new Set(["Toucan", "Penguin", "Echidna", "Turtle", "Galapagos Tortoise"]);
  const beaked = Object.values(ANIMALS).filter(def => def.face === "beak");
  expect(beaked.length).toBe(56);
  for (const def of beaked) expect(Boolean(resolveBirdFaceProfile(def)), def.name).toBe(!exclusions.has(def.name));
  expect(resolveBirdFaceProfile({ ...ANIMALS.eagle, name: "Unknown Beaked Animal" })).toBeUndefined();
  expect(resolveBirdFaceProfile({ ...ANIMALS.eagle, face: "snout" })).toBeUndefined();
});

test("priority birds expose their declared colors and distinguishing bill profiles", () => {
  expect(resolveBirdFaceProfile(ANIMALS.puffin)).toEqual({
    kind: "puffin", billColor: ANIMALS.puffin.patternColor, tipColor: "#292321", maskColor: ANIMALS.puffin.accent,
  });
  expect(resolveBirdFaceProfile(ANIMALS.kiwi)?.kind).toBe("kiwi");
  expect(resolveBirdFaceProfile(ANIMALS.pelican)?.kind).toBe("pelican");
  expect(resolveBirdFaceProfile(ANIMALS.supereagle)).toMatchObject({ kind: "raptor", maskColor: "#f0f0f0" });
  expect(resolveBirdFaceProfile(ANIMALS.robin)).toMatchObject({ kind: "generic", maskColor: ANIMALS.robin.accent });
});

test("bird topology is color-independent and distinguishes attachment layouts", () => {
  const puffin = ANIMALS.puffin;
  expect(birdFaceTopology(puffin)).toBe("puffin:mask:tip:plain");
  expect(birdFaceTopology({ ...puffin, accent: "#abcdef", patternColor: "#123456" })).toBe(birdFaceTopology(puffin));
  expect(birdFaceTopology(ANIMALS.kiwi)).toBe("kiwi:plain:tip:plain");
  expect(birdFaceTopology(ANIMALS.pelican)).toBe("pelican:mask:plain:pouch");
  expect(birdFaceTopology(ANIMALS.turtle)).toBe("none");
});

test("bird face attachments are immutable shared geometry within the budget", () => {
  const kinds: BirdFaceKind[] = ["generic", "raptor", "puffin", "kiwi", "pelican"];
  for (const kind of kinds) {
    const parts = birdFaceGeometryStats(kind);
    expect(parts.length, kind).toBeGreaterThan(0);
    expect(parts.reduce((sum, part) => sum + part.triangles, 0), kind).toBeLessThanOrEqual(1000);
    for (const part of parts) {
      expect(Number.isInteger(part.triangles), `${kind}:${part.part}`).toBe(true);
      expect(part.vertices, `${kind}:${part.part}`).toBeGreaterThan(0);
      expect([part.box.min.x, part.box.min.y, part.box.min.z, part.box.max.x, part.box.max.y, part.box.max.z].every(Number.isFinite), `${kind}:${part.part}`).toBe(true);
    }
  }
  const kiwi = birdFaceGeometryStats("kiwi").find(part => part.part === "bill")!;
  const generic = birdFaceGeometryStats("generic").find(part => part.part === "bill")!;
  expect(kiwi.box.max.x).toBeGreaterThan(generic.box.max.x + .25);
});

test("specialist bill bases overlap their selected cranium instead of meeting at a butt joint", () => {
  for (const [kind, shape] of [["raptor", "raptor"], ["puffin", "avian"], ["kiwi", "wader"], ["pelican", "avian"]] as const) {
    const overlap = birdBillHeadOverlap(kind, shape);
    expect(overlap.count, `${kind}: embedded vertices`).toBeGreaterThan(20);
    expect(overlap.deepest, `${kind}: meaningful overlap`).toBeLessThan(-.025);
  }
});
