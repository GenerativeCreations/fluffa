import { expect, test } from "bun:test";
import { ANIMALS } from "../client/src/state/countries";
import { speciesIdentity, identityTopology } from "../client/src/scene/speciesIdentity";
import { buildSpeciesIdentityGeometry } from "../client/src/scene/speciesIdentityGeometry";
import { bodyDetailNumberX, speciesDetailGeometry } from "../client/src/scene/SpeciesDetail";

test("planned identifying details stay with the animal across appearance changes and do not mutate the registry", () => {
  const before = JSON.stringify(ANIMALS);
  expect(speciesIdentity(ANIMALS.vancat).eyes).toEqual(["#619ed3", "#d6a23c"]);
  expect(speciesIdentity(ANIMALS.stbernard).body).toBe("barrel");
  expect(speciesIdentity(ANIMALS.ivoryelephant).head).toBe("ivory-tusks");
  expect(speciesIdentity(ANIMALS.whiteelephant).head).toBe("gold-trim");
  expect(speciesIdentity(ANIMALS.whiteeagle).head).toBe("eagle-crest");
  expect(speciesIdentity(ANIMALS.doctorbird).tail).toBe("streamers");
  expect(speciesIdentity(ANIMALS.tortoise).body).toBe("shell");
  expect(speciesIdentity(ANIMALS.rhino).head).toBe("rhino-horn");
  expect(speciesIdentity(ANIMALS.camel).body).toBe("hump");
  expect(speciesIdentity(ANIMALS.porcupine).body).toBe("quills");
  expect(speciesIdentity(ANIMALS.hedgehog).body).toBe("short-quills");
  expect(speciesIdentity(ANIMALS.echidna).body).toBe("echidna-spines");
  // A spiny animal is spiny from the brow back, not only on its shirt.
  expect([ANIMALS.hedgehog, ANIMALS.porcupine, ANIMALS.echidna].map(def => speciesIdentity(def).head)).toEqual(["hedgehog-quills", "long-quills", "echidna-quills"]);
  expect(speciesIdentity(ANIMALS.pangolin).body).toBe("scales");
  expect(.97 * speciesIdentity(ANIMALS.goliathfrog).scale!).toBeGreaterThan(1);
  for (const key of ["vancat", "stbernard", "ivoryelephant", "whiteelephant", "whiteeagle", "doctorbird", "tortoise"]) {
    expect(speciesIdentity({ ...ANIMALS[key], fur: "#abcdef", accent: "#123456" })).toBe(speciesIdentity(ANIMALS[key]));
    expect(identityTopology(speciesIdentity(ANIMALS[key]))).not.toBe(identityTopology(speciesIdentity(ANIMALS.capybara)));
  }
  expect(speciesIdentity({ ...ANIMALS.capybara, name: "constructor" })).toEqual({});
  expect(JSON.stringify(ANIMALS)).toBe(before);
});

test("animated attachments have finite small geometry and fit their intended body regions", () => {
  for (const detail of ["ivory-tusks", "gold-trim", "eagle-crest", "barrel", "shell", "streamers", "rhino-horn", "hump", "quills", "short-quills", "scales"] as const) {
    const geometry = buildSpeciesIdentityGeometry(detail), p = geometry.getAttribute("position");
    expect(Array.from(p.array).every(Number.isFinite), detail).toBe(true);
    expect(geometry.getAttribute("color").count).toBe(p.count);
    expect(p.count / 3, detail).toBeLessThanOrEqual(1000);
    const box = geometry.boundingBox!;
    expect(box.min.y).toBeGreaterThan(-.6);
    if (detail === "shell") {
      expect(box.max.x).toBeLessThan(.04);
      // Number at x=-.85 lies beyond the backmost shell vertex.
      expect(box.min.x).toBeGreaterThan(-.85);
    }
    if (detail === "ivory-tusks") { expect(box.min.x).toBeGreaterThan(.3); expect(box.max.x).toBeLessThan(1.2); }
    if (detail === "streamers") { expect(box.max.x).toBeLessThan(-.18); expect(box.min.x).toBeGreaterThan(-1.7); }
    geometry.dispose();
  }
});

test("back numbers clear every rear body detail using the cached production geometry bounds", () => {
  const originalX = -.42;
  expect(bodyDetailNumberX(undefined, originalX)).toBe(originalX);
  for (const detail of ["barrel", "shell", "hump", "quills", "short-quills", "echidna-spines", "scales"] as const) {
    const geometry = speciesDetailGeometry(detail);
    expect(speciesDetailGeometry(detail), detail).toBe(geometry);
    const x = bodyDetailNumberX(detail, originalX);
    if (detail === "barrel") {
      expect(x, detail).toBe(originalX);
      expect(originalX).toBeLessThan(geometry.boundingBox!.min.x);
    } else if (detail.endsWith("quills") || detail === "echidna-spines") {
      // Quills grow around the number: it stays on the shirt and nothing crosses in front of it.
      expect(x, detail).toBe(originalX);
      const at = geometry.getAttribute("position");
      for (let i = 0; i < at.count; i++) expect(Math.abs(at.getZ(i)) < .27 && at.getY(i) > .33 && at.getY(i) < .87 && at.getX(i) < originalX, detail).toBe(false);
    } else {
      const clearanceX = geometry.boundingBox!.min.x - .035;
      expect(x, detail).toBe(Math.min(originalX, clearanceX));
      expect(x, detail).toBeLessThan(geometry.boundingBox!.min.x);
      expect(geometry.boundingBox!.min.x - x, detail).toBeGreaterThanOrEqual(.035 - Number.EPSILON);
    }
  }
});

test("small spiny animals have a lower, shorter quill envelope than Porcupine", () => {
  const short = speciesDetailGeometry("short-quills").boundingBox!;
  const long = speciesDetailGeometry("quills").boundingBox!;
  expect(short.min.x).toBeGreaterThan(long.min.x + .1);
  expect(short.max.y).toBeLessThan(long.max.y - .1);
  // The inward ends cross the back of a small jersey rather than floating behind it.
  expect(short.max.x).toBeGreaterThan(-.3);
  expect(short.min.x).toBeLessThan(-.48);
});
