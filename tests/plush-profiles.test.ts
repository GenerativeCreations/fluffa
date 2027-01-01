import { expect, test } from "bun:test";
import { ANIMALS } from "../client/src/state/countries";
import { resolveAnimalAnatomy } from "../client/src/scene/animalAnatomy";
import { GENERIC_BIRD_NAMES, RAPTOR_NAMES } from "../client/src/scene/birdFaceProfile";
import { plushFanAttachmentLayout, plushFanStemEndpoints, plushFeatureLayer, plushHighTailLayout, plushSignatureTailLayout } from "../client/src/scene/PlushSpecies";
import { PLUSH_PROFILE_NAMES, resolvePlushProfile } from "../client/src/scene/plushProfiles";
import { speciesIdentity } from "../client/src/scene/speciesIdentity";

test("all 214 stable registry animals have one explicit plush morphology profile", () => {
  const defs = Object.values(ANIMALS);
  const registryNames = defs.map(def => def.name);
  expect(defs.length).toBe(214);
  expect(new Set(registryNames).size).toBe(214);
  expect(PLUSH_PROFILE_NAMES.length).toBe(214);
  expect(new Set(PLUSH_PROFILE_NAMES).size).toBe(214);
  expect([...PLUSH_PROFILE_NAMES].sort()).toEqual([...registryNames].sort());

  for (const def of defs) {
    const profile = resolvePlushProfile(def);
    expect(profile.family.length, def.name).toBeGreaterThan(0);
    expect(["rounded", "avian", "raptor", "wader", "reptile", "crocodilian", "turtle", "fish", "seal", "whale"]).toContain(profile.headShape);
    expect(profile.headScale.every(value => value >= .9 && value <= 1.3), def.name).toBe(true);
    expect(profile.bodyScale.every(value => value >= .9 && value <= 1.12), def.name).toBe(true);
    expect(["paw", "wing", "flipper"]).toContain(profile.limb);
    expect(profile.eyeScale?.every(value => value >= 1 && value <= 1.4) ?? true, def.name).toBe(true);
  }
});

test("aquatic, reptile and bird profile groups select explicit non-cube head anatomy", () => {
  expect(resolvePlushProfile(ANIMALS.alligator).headShape).toBe("crocodilian");
  expect(resolvePlushProfile(ANIMALS.iguana).headShape).toBe("reptile");
  expect(resolvePlushProfile(ANIMALS.turtle).headShape).toBe("turtle");
  expect(resolvePlushProfile(ANIMALS.koi).headShape).toBe("fish");
  expect(resolvePlushProfile(ANIMALS.seal).headShape).toBe("seal");
  expect(resolvePlushProfile(ANIMALS.orca).headShape).toBe("whale");
  expect(resolvePlushProfile(ANIMALS.robin).headShape).toBe("avian");
  expect(resolvePlushProfile(ANIMALS.eagle).headShape).toBe("raptor");
  expect(resolvePlushProfile(ANIMALS.heron).headShape).toBe("wader");
  expect(resolvePlushProfile(ANIMALS.panda).headShape).toBe("rounded");
});

test("profiles follow stable animal identity, reject unknown species and preserve the ten specialist definitions", () => {
  for (const def of Object.values(ANIMALS)) {
    expect(resolvePlushProfile({ ...def, fur: "#123456", accent: "#abcdef" })).toBe(resolvePlushProfile(def));
  }
  expect(() => resolvePlushProfile({ ...ANIMALS.lion, name: "Unknown Lion" })).toThrow("No plush morphology profile");
  expect(Object.values(ANIMALS).filter(def => resolveAnimalAnatomy(def))).toHaveLength(10);
  for (const key of ["capybara", "fox", "fennec", "pampasfox", "arcticfox", "toucan", "elephant", "ivoryelephant", "whiteelephant", "penguin"]) {
    expect(resolvePlushProfile(ANIMALS[key]).family, key).toBeTruthy();
  }
});

test("bird, marine and amphibious limbs retain readable silhouettes", () => {
  const birds = new Set([...GENERIC_BIRD_NAMES, ...RAPTOR_NAMES, "Puffin", "Kiwi", "Pelican", "Toucan"]);
  for (const name of birds) {
    const def = Object.values(ANIMALS).find(animal => animal.name === name)!;
    expect(resolvePlushProfile(def).limb, name).toBe(name === "Penguin" ? "flipper" : "wing");
  }
  for (const key of ["dolphin", "orca", "seal", "walrus", "manatee", "dugong", "salmon", "sardine", "koi", "platypus", "axolotl", "turtle"]) {
    expect(resolvePlushProfile(ANIMALS[key]).limb, key).toBe("flipper");
  }
  expect(resolvePlushProfile(ANIMALS.tortoise).limb).toBe("paw");
  expect(resolvePlushProfile(ANIMALS.frog)).toMatchObject({ muzzle: "frog", eyeY: .25, eyeSpacing: .24 });
  expect(resolvePlushProfile(ANIMALS.goliathfrog).headScale[2]).toBeGreaterThan(resolvePlushProfile(ANIMALS.wolf).headScale[2]);
});

test("signature profiles encode species cues without duplicating SpeciesDetail", () => {
  expect(resolvePlushProfile(ANIMALS.lion).features).toContain("mane");
  expect(resolvePlushProfile(ANIMALS.zebra).features).toContain("ridge-mane");
  expect(resolvePlushProfile(ANIMALS.mustang).tailShape).toBe("horse");
  expect(resolvePlushProfile(ANIMALS.walrus).features).toContain("walrus-tusks");
  expect(resolvePlushProfile(ANIMALS.beaver).tailShape).toBe("paddle");
  expect(resolvePlushProfile(ANIMALS.peacock).tailShape).toBe("peacock-fan");
  expect(resolvePlushProfile(ANIMALS.anteater).features).toContain("anteater-snout");
  expect(resolvePlushProfile(ANIMALS.rooster).features).toContain("rooster-comb");
  expect(resolvePlushProfile(ANIMALS.cassowary).features).toContain("casque");
  expect(resolvePlushProfile(ANIMALS.hornbill).features).toContain("casque");
  expect(resolvePlushProfile(ANIMALS.turtle).features).toContain("turtle-beak");
  expect(resolvePlushProfile(ANIMALS.echidna).features).toContain("echidna-snout");
  expect(resolvePlushProfile(ANIMALS.raccoon).tailShape).toBe("ringed-long");
  expect(resolvePlushProfile(ANIMALS.coati).tailShape).toBe("ringed-long");
  expect(resolvePlushProfile(ANIMALS.redpanda).tailShape).toBe("ringed-bushy");
  expect(resolvePlushProfile(ANIMALS.ivoryelephant).features).not.toContain("walrus-tusks");
  expect(resolvePlushProfile(ANIMALS.rhino).features).not.toContain("rhino-horn");
  expect(resolvePlushProfile(ANIMALS.doctorbird).tailShape).not.toBe("streamers");
});

test("armored and spiny animals reuse the existing body-detail system", () => {
  expect(speciesIdentity(ANIMALS.turtle).body).toBe("shell");
  expect(speciesIdentity(ANIMALS.tortoise).body).toBe("shell");
  expect(speciesIdentity(ANIMALS.armadillo).body).toBe("scales");
  expect(speciesIdentity(ANIMALS.hedgehog).body).toBe("short-quills");
  expect(speciesIdentity(ANIMALS.echidna).body).toBe("echidna-spines");
  expect(speciesIdentity(ANIMALS.porcupine).body).toBe("quills");
  expect(speciesIdentity(ANIMALS.pangolin).body).toBe("scales");
});

test("atlas-driven profiles preserve close-relative and exposed-head identity", () => {
  expect(resolvePlushProfile(ANIMALS.sheep).features).toContain("fleece-cap");
  expect(resolvePlushProfile(ANIMALS.sheep).features).not.toContain("forelock");
  expect(resolvePlushProfile(ANIMALS.panda).features).toContain("pale-muzzle");
  expect(resolvePlushProfile(ANIMALS.sealion).features).toContain("ear-flaps");
  expect(resolvePlushProfile(ANIMALS.seal).features).not.toContain("ear-flaps");
  expect(resolvePlushProfile(ANIMALS.orca)).toMatchObject({ tailShape: "orca-fluke", features: ["blowhole", "orca-eye-patches", "back-fin"] });
  expect(resolvePlushProfile(ANIMALS.manatee).tailShape).toBe("manatee-paddle");
  expect(resolvePlushProfile(ANIMALS.dugong).tailShape).toBe("fluke");
  for (const key of ["manatee", "dugong"] as const) {
    expect(resolvePlushProfile(ANIMALS[key]).features, `${key}:nostrils`).not.toContain("blowhole");
    expect(resolvePlushProfile(ANIMALS[key]).features, `${key}:whiskers`).toContain("whiskers");
  }
  for (const key of ["iguana", "tuatara"] as const) expect(resolvePlushProfile(ANIMALS[key]).features, key).toContain("dorsal-crest");
  expect(resolvePlushProfile(ANIMALS.robin).features).toContain("warm-throat");
  expect(resolvePlushProfile(ANIMALS.osprey).features).toContain("eye-stripe");
  expect(resolvePlushProfile(ANIMALS.waterdeer).features).toContain("water-deer-tusks");
  for (const key of ["houbara", "tero"] as const) expect(resolvePlushProfile(ANIMALS[key]).features, key).toContain("short-crest");
  expect(resolvePlushProfile(ANIMALS.birdofparadise).tailShape).toBe("paradise-plume");
  expect(resolvePlushProfile(ANIMALS.tarsier).eyeScale).toEqual([1.08, 1.35, 1.35]);
});

test("new marine and display tails use attached, distinct production layouts", () => {
  const manatee = plushSignatureTailLayout(resolvePlushProfile(ANIMALS.manatee).tailShape!)!;
  const orca = plushSignatureTailLayout(resolvePlushProfile(ANIMALS.orca).tailShape!)!;
  const paradise = plushSignatureTailLayout(resolvePlushProfile(ANIMALS.birdofparadise).tailShape!)!;

  expect(manatee).toHaveLength(2);
  expect(manatee[1].size[2]).toBeGreaterThan(manatee[1].size[0]);
  // Two broad flukes, mirrored, and nothing in the tail climbing up over the shirt number.
  const flukes = orca.filter(part => Math.abs(part.at[2]) > .1);
  expect(flukes).toHaveLength(2);
  expect(flukes[0].at[2]).toBe(-flukes[1].at[2]);
  expect(Math.max(...orca.map(part => part.at[1] + Math.max(...part.size.slice(1, 2))))).toBeLessThan(.33);

  const paradiseRoot = paradise[0];
  expect(paradiseRoot.at[0] - paradiseRoot.size[0]).toBeLessThanOrEqual(-.35);
  for (const plume of paradise.slice(1)) {
    const plumeFront = plume.at[0] + plume.size[0];
    const plumeRear = plume.at[0] - plume.size[0];
    expect(plumeFront).toBeGreaterThanOrEqual(paradiseRoot.at[0] - paradiseRoot.size[0]);
    expect(plumeRear).toBeLessThanOrEqual(paradiseRoot.at[0] + paradiseRoot.size[0]);
    expect(plume.at[1] - plume.size[1]).toBeGreaterThan(0);
  }
});

test("a squirrel carries its plume beside the shirt number, not over it", () => {
  const plume = plushHighTailLayout("squirrel-plume")!;
  for (const part of plume.filter(part => part.at[1] + part.size[1] > .4)) expect(Math.abs(part.at[2]) - part.size[2]).toBeGreaterThan(.2);
});

test("authored long and absent bird tails survive the feather translation", () => {
  for (const key of ["magpie", "roadrunner", "arctictern"] as const) {
    expect(ANIMALS[key].tail, key).toBe("long");
    expect(resolvePlushProfile(ANIMALS[key]).tailShape, key).toBe("feather-long");
  }
  for (const key of ["rhea", "owl", "emu", "ostrich", "cassowary", "moa", "athenaowl", "kiwi"] as const) {
    expect(ANIMALS[key].tail, key).toBe("none");
    expect(resolvePlushProfile(ANIMALS[key]).tailShape, key).toBe("none");
  }
});

test("every declared optional feature is routed to a concrete renderer layer", () => {
  const declared = new Set(Object.values(ANIMALS).flatMap(def => resolvePlushProfile(def).features));
  expect(declared.size).toBeGreaterThan(25);
  for (const feature of declared) expect(["face", "head"], feature).toContain(plushFeatureLayer(feature));
  expect([...declared]).not.toContain("long-hind-feet");
  expect([...declared]).not.toContain("face-mask");
  expect([...declared]).not.toContain("high-nostrils");
  expect([...declared]).not.toContain("bill-short");
});

test("ordinary tails honor AnimalDef while signatures opt into distinct shapes", () => {
  expect(resolvePlushProfile(ANIMALS.lynx).tailShape).toBeUndefined();
  expect(resolvePlushProfile(ANIMALS.pudu).tailShape).toBeUndefined();
  expect(resolvePlushProfile(ANIMALS.cow).tailShape).toBeUndefined();
  expect(resolvePlushProfile(ANIMALS.chimpanzee).tailShape).toBeUndefined();
  expect(resolvePlushProfile(ANIMALS.peacock).tailShape).toBe("peacock-fan");
  expect(resolvePlushProfile(ANIMALS.squirrel).tailShape).toBe("squirrel-plume");
  expect(resolvePlushProfile(ANIMALS.rooster).tailShape).toBe("sickle-feathers");
});

test("fan rachises run from a body-seated root to every rendered feather center", () => {
  for (const shape of ["peacock-fan", "fan"] as const) {
    const layout = plushFanAttachmentLayout(shape);
    expect(layout.root[0]).toBeGreaterThanOrEqual(-.4);
    expect(layout.root[0]).toBeLessThanOrEqual(-.3);
    expect(layout.root[1]).toBeGreaterThan(.1);
    expect(layout.stems).toHaveLength(layout.featherCenters.length);
    expect(layout.featherCenters.length).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < layout.stems.length; i++) {
      const stem = layout.stems[i];
      expect(stem.from, `${shape}:${i}:root`).toEqual(layout.root);
      expect(stem.to, `${shape}:${i}:feather`).toEqual(layout.featherCenters[i]);
      const [endA, endB] = plushFanStemEndpoints(stem);
      const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      expect(Math.min(distance(endA, stem.from), distance(endB, stem.from)), `${shape}:${i}:attached-root`).toBeLessThan(1e-6);
      expect(Math.min(distance(endA, stem.to), distance(endB, stem.to)), `${shape}:${i}:attached-feather`).toBeLessThan(1e-6);
    }
  }
});
