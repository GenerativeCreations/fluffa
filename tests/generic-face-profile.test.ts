import { expect, test } from "bun:test";
import { resolveAnimalAnatomy, foxEarScale } from "../client/src/scene/animalAnatomy";
import { resolveBirdFaceProfile } from "../client/src/scene/birdFaceProfile";
import { resolveGenericFaceProfile } from "../client/src/scene/genericFaceProfile";
import { ANIMALS, COUNTRIES } from "../client/src/state/countries";

test("every generic non-bird priority face exposes its authored natural accent", () => {
  const priorityKeys = new Set(COUNTRIES.flatMap(country => [country.lineup[0], country.lineup[9]]));
  const audited: string[] = [];
  for (const key of priorityKeys) {
    const def = ANIMALS[key];
    if (resolveAnimalAnatomy(def) || resolveBirdFaceProfile(def)) continue;
    expect(resolveGenericFaceProfile(def).featureColor, key).toBe(def.accent);
    audited.push(key);
  }
  expect(audited.length).toBe(62);

  expect(resolveGenericFaceProfile(ANIMALS.tamarin)).toEqual({
    kind: "flat", featureColor: "#ffd070", noseColor: "#1a1a1a",
  });
  expect(resolveGenericFaceProfile(ANIMALS.tortoise).featureColor).toBe("#3a3830");
  expect(resolveGenericFaceProfile(ANIMALS.moose).featureColor).toBe(ANIMALS.moose.accent);
});

test("only the authored tall-eared fox-family definition gets the larger ear profile", () => {
  expect(resolveAnimalAnatomy(ANIMALS.fennec)?.kind).toBe("fox");
  expect(foxEarScale(ANIMALS.fennec)).toEqual([1.18, 1.42, 1.16]);
  for (const key of ["fox", "pampasfox", "arcticfox"] as const) {
    expect(resolveAnimalAnatomy(ANIMALS[key])?.kind, key).toBe("fox");
    expect(foxEarScale(ANIMALS[key]), key).toEqual([1, 1, 1]);
  }
});
