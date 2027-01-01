import { expect, test } from "bun:test";
import { STADIUM_ARCHETYPES } from "../client/src/state/stadiumArchetypes";
import type { TerrainProps } from "../client/src/state/stadiums";
import { buildRegionalEnvironment, buildRegionalWater } from "../client/src/scene/stadium/regionalEnvironment";
import { triangleCount } from "../client/src/scene/stadium/geometry";

const props: TerrainProps[] = ["none", "palms", "pines", "acacias", "cacti", "cypress", "blossoms", "birch", "city", "dunes", "tulips", "tundra"];

test("regional environment kits stay finite and bounded, including every prop set", () => {
  const cases = [...Object.values(STADIUM_ARCHETYPES), ...props.map(props => ({
    ...STADIUM_ARCHETYPES.jungle,
    terrain: { ...STADIUM_ARCHETYPES.jungle.terrain, props },
  }))];
  for (const spec of cases) {
    const result = buildRegionalEnvironment(spec);
    for (const geometry of [result.land, result.windows].filter(g => g != null)) {
      const positions = geometry.getAttribute("position");
      const colors = geometry.getAttribute("color");
      expect(positions.count).toBeGreaterThan(0);
      expect(colors.count).toBe(positions.count);
      expect(Array.from(positions.array).every(Number.isFinite)).toBe(true);
      expect(Array.from(colors.array).every(Number.isFinite)).toBe(true);
    }
    expect(triangleCount(result.land) + (result.windows ? triangleCount(result.windows) : 0)).toBeLessThan(4000);
    result.land.dispose(); result.windows?.dispose();
  }
});

test("rebuilding a kit is deterministic and does not modify shared defaults", () => {
  const before = JSON.stringify(STADIUM_ARCHETYPES);
  const a = buildRegionalEnvironment(STADIUM_ARCHETYPES.garden);
  const b = buildRegionalEnvironment(STADIUM_ARCHETYPES.garden);
  const bytes = (array: ArrayBufferView) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  expect(bytes(a.land.getAttribute("position").array).equals(bytes(b.land.getAttribute("position").array))).toBe(true);
  expect(bytes(a.land.getAttribute("color").array).equals(bytes(b.land.getAttribute("color").array))).toBe(true);
  expect(JSON.stringify(STADIUM_ARCHETYPES)).toBe(before);
  a.land.dispose(); a.windows?.dispose(); b.land.dispose(); b.windows?.dispose();
});

test("water outlines stay beyond the bowl and none creates no mesh", () => {
  expect(buildRegionalWater("none")).toBeNull();
  for (const kind of ["bay", "harbour", "river"] as const) {
    const water = buildRegionalWater(kind)!;
    const positions = water.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      expect((positions.getX(i) / 160) ** 2 + (positions.getZ(i) / 130) ** 2).toBeGreaterThan(1);
      expect(positions.getY(i)).toBeCloseTo(-.13, 5);
    }
    water.dispose();
  }
});

test("invalid density fails early instead of silently dropping art", () => {
  for (const density of [-1, 46, 201, NaN, Infinity, 2.5]) {
    expect(() => buildRegionalEnvironment({ ...STADIUM_ARCHETYPES.jungle, terrain: { ...STADIUM_ARCHETYPES.jungle.terrain, density } })).toThrow("density");
  }
});


test("unknown environment enums fail explicitly", () => {
  for (const [field, value] of [["props", "missing"], ["water", "ocean"], ["settlement", "town"], ["hills", 4]]) {
    expect(() => buildRegionalEnvironment({ ...STADIUM_ARCHETYPES.jungle, terrain: { ...STADIUM_ARCHETYPES.jungle.terrain, [field]: value } } as never)).toThrow();
  }
  expect(() => buildRegionalWater("ocean" as never)).toThrow("water");
});

test("city props get their own window geometry even without a settlement", () => {
  const spec = { ...STADIUM_ARCHETYPES.megadome, terrain: { ...STADIUM_ARCHETYPES.megadome.terrain, settlement: "none" as const } };
  const night = buildRegionalEnvironment(spec);
  const day = buildRegionalEnvironment({ ...spec, light: { ...spec.light, night: false } });
  expect(night.windows).not.toBeNull();
  expect(night.windows!.getAttribute("position").count).toBe(day.windows!.getAttribute("position").count);
  expect(Array.from(night.windows!.getAttribute("color").array)).not.toEqual(Array.from(day.windows!.getAttribute("color").array));
  night.land.dispose(); night.windows?.dispose(); day.land.dispose(); day.windows?.dispose();
});

test("sea reaches beyond the camera composition and the harbour landmark stands on a dry promontory", () => {
  for (const kind of ["bay", "harbour"] as const) {
    const geometry = buildRegionalWater(kind)!;
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.x).toBeLessThan(-1200);
    expect(geometry.boundingBox!.min.z).toBeLessThan(-1200);
    const p = geometry.getAttribute("position"), index = geometry.index!;
    if (kind === "harbour") {
      let submerged = false;
      for (let i = 0; i < index.count; i += 3) {
        const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        const signs = ids.map((a, j) => {
          const next = ids[(j + 1) % 3];
          return (p.getX(next) - p.getX(a)) * (-320 - p.getZ(a)) - (p.getZ(next) - p.getZ(a)) * -p.getX(a);
        });
        submerged ||= signs.every(n => n >= 0) || signs.every(n => n <= 0);
      }
      expect(submerged).toBe(false);
    }
    geometry.dispose();
  }
});
