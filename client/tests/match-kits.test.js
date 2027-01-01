import { describe, expect, test } from "bun:test";
import { COUNTRIES } from "../src/state/countries";
import { crestId } from "../src/state/crestOwner";
import { colorGap, matchKits } from "../src/state/matchKits";

describe("match kits", () => {
  test("neither shirt colour of one side is the other side's shirt, for every pairing", () => {
    const close = [];
    COUNTRIES.forEach((home, i) => COUNTRIES.forEach((away, j) => {
      if (i === j) return;
      const [a, b] = matchKits(home.kit, away.kit, i);
      if (colorGap(a.jersey, b.jersey) < 210 || colorGap(a.accent, b.jersey) < 150 || colorGap(b.accent, a.jersey) < 150) close.push(`${home.name} v ${away.name}`);
      expect(crestId(a)).toBe(i);
      expect(crestId(b)).toBe(j);
    }));
    expect(close).toEqual([]);
  });
});
