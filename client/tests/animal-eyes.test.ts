import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePlushProfile } from "../src/scene/plushProfiles";
import { eyeGlow, resolveTemperament } from "../src/scene/temperament";
import { ANIMALS, ANIMAL_KEYS } from "../src/state/countries";

const eyes = ANIMAL_KEYS.map(key => {
  const profile = resolvePlushProfile(ANIMALS[key]), { shape, iris } = resolveTemperament(ANIMALS[key], profile);
  return { key, family: profile.family, shape, iris };
});

test("cousins rarely share a pair of eyes, and every cut and colour gets used", () => {
  const seen = new Map<string, string[]>();
  for (const { key, family, shape, iris } of eyes) seen.set(`${family} ${shape} ${iris}`, [...seen.get(`${family} ${shape} ${iris}`) ?? [], key]);
  const twins = [...seen.values()].filter(keys => keys.length > 1);
  assert.ok(twins.length <= 6, `same eyes: ${twins.map(keys => keys.join(" and ")).join("; ")}`);
  assert.equal(new Set(eyes.map(({ shape }) => shape)).size, 6);
  assert.ok(new Set(eyes.map(({ iris }) => iris)).size >= 13);
});

test("no single look takes over the cast", () => {
  const count = new Map<string, number>();
  for (const { shape, iris } of eyes) count.set(`${shape} ${iris}`, (count.get(`${shape} ${iris}`) ?? 0) + 1);
  const [look, most] = [...count].sort((a, b) => b[1] - a[1])[0];
  assert.ok(most <= 9, `${most} animals share ${look}`);
  assert.ok(count.size >= 70, `${count.size} different pairs`);
});

test("the light in an iris is always a brighter colour", () => {
  const sum = (color: string) => [1, 3, 5].reduce((total, at) => total + parseInt(color.slice(at, at + 2), 16), 0);
  for (const { key, iris } of eyes) {
    assert.match(eyeGlow(iris), /^#[0-9a-f]{6}$/, key);
    assert.ok(sum(eyeGlow(iris)) > sum(iris), key);
  }
});
