import { expect, test } from "bun:test";
import { ANIMALS } from "../client/src/state/countries";
import { resolvePlushProfile } from "../client/src/scene/plushProfiles";
import { plushBrowX, plushBrowY, plushHeadSurfaceX } from "../client/src/scene/plushHeadGeometry";

test("every cast expression anchors brows to a finite head or raised-eye surface", () => {
  for (const def of Object.values(ANIMALS)) {
    const profile = resolvePlushProfile(def);
    const bulges = profile.features.includes("eye-bulges");
    for (const raised of [false, true]) for (const side of [-1, 1]) {
      const z = side * (profile.eyeSpacing ?? .2);
      const y = plushBrowY(profile.eyeY ?? .14, raised, bulges, profile.headShape, Math.abs(z));
      const x = plushBrowX(y, z, bulges, profile.headShape, profile.eyeY ?? .14);
      expect(Number.isFinite(x)).toBe(true);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(.5);
      if (!bulges && profile.headShape === "rounded") expect(x - plushHeadSurfaceX(profile.headShape, y, z)).toBeCloseTo(.016, 8);
      else if (!bulges) {
        expect(y - (profile.eyeY ?? .14)).toBeCloseTo(raised ? .095 : .08, 8);
        expect(x).toBeGreaterThan(plushHeadSurfaceX(profile.headShape, profile.eyeY ?? .14, z));
      }
      else {
        // A point just inside the brow intersects the authored eye lobe.
        const normalized = ((x - .016 - .24) / .18) ** 2 + ((y - .31) / .16) ** 2 + ((Math.abs(z) - .24) / .18) ** 2;
        expect(normalized).toBeCloseTo(1, 8);
      }
    }
  }
});
