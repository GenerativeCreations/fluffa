import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { buildBowlKit } from "../src/scene/stadium/bowlGeometry";
import {
  centeredBowlEndFraction,
  layoutRegionalBanner,
  REGIONAL_BANNER_CLEARANCE,
} from "../src/scene/stadium/regionalBannerLayout";
import { NATIONAL_STADIUM_IDENTITIES, NATIONAL_STADIUMS } from "../src/state/nationalStadiums";

const FOOTER_HEIGHT = 6 * 66 / 256;

function dispose(kit, material) {
  material.dispose();
  kit.opaque.dispose();
  kit.nightEmissive?.dispose();
}

function bannerPoint(layout, along, aboveBottom) {
  return new THREE.Vector3(
    layout.position[0] + layout.tangent[0] * along,
    layout.position[1] - layout.height / 2 + aboveBottom,
    layout.position[2] + layout.tangent[1] * along,
  );
}

describe("regional tifo banner layout", () => {
  test("France and Japan use the exact center of the flat far stand", () => {
    for (const id of [2, 11]) {
      const kit = buildBowlKit(NATIONAL_STADIUMS[id].bowl, NATIONAL_STADIUMS[id].light.night);
      const fraction = centeredBowlEndFraction(kit.path, false);
      const centered = kit.path.pointAt(fraction);
      expect(centered.x, NATIONAL_STADIUM_IDENTITIES[id].nation).toBeCloseTo(0, 8);
      expect(centered.z).toBeCloseTo(Math.min(...kit.path.points.map(point => point.z)), 8);
      const layout = layoutRegionalBanner(kit.path, kit.layout, "far");
      const plane = new THREE.PlaneGeometry(layout.width, layout.height);
      expect(layout.width).toBe(35);
      expect(layout.height).toBe(6);
      expect(plane.index.count / 3).toBe(2);
      expect(layout.position[1] - layout.height / 2 - layout.supportY).toBeCloseTo(REGIONAL_BANNER_CLEARANCE, 8);
      plane.dispose();
      kit.opaque.dispose();
      kit.nightEmissive?.dispose();
    }
  });

  test("all authored banners clear real bowl steps, footer, corners, and roof caps across their full width", () => {
    for (const [key, spec] of Object.entries(NATIONAL_STADIUMS)) {
      const id = Number(key);
      const label = `${id}/${NATIONAL_STADIUM_IDENTITIES[id].nation}`;
      const kit = buildBowlKit(spec.bowl, spec.light.night);
      const layout = layoutRegionalBanner(kit.path, kit.layout, spec.crowd.ultrasEnd);
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(kit.opaque, material);
      const bottom = layout.position[1] - layout.height / 2;
      expect(bottom - layout.supportY, label).toBeCloseTo(REGIONAL_BANNER_CLEARANCE, 8);
      expect(Math.abs(kit.path.pointAt(layout.fraction).x), label).toBeLessThan(1e-7);
      expect(layout.sampledRadialRange[0], label).toBeGreaterThanOrEqual(kit.layout.tiers[0].radialStart);
      expect(layout.sampledRadialRange[1], label).toBeLessThanOrEqual(kit.layout.tierDepth);

      for (let horizontal = 0; horizontal <= 32; horizontal++) {
        const along = (horizontal / 32 - .5) * layout.width;
        for (const aboveBottom of [0, FOOTER_HEIGHT, layout.height / 2, layout.height]) {
          const target = bannerPoint(layout, along, aboveBottom);
          const origin = target.clone().add(new THREE.Vector3(
            layout.inward[0] * 60,
            0,
            layout.inward[1] * 60,
          ));
          const direction = target.clone().sub(origin);
          const targetDistance = direction.length();
          direction.normalize();
          const blocking = new THREE.Raycaster(origin, direction, 0, targetDistance + .03)
            .intersectObject(mesh, false)
            .filter(hit => hit.distance < targetDistance + .025);
          expect(blocking, `${label} along=${along.toFixed(2)} y=${aboveBottom.toFixed(2)}`).toHaveLength(0);
        }
      }
      dispose(kit, material);
    }
  }, 20_000);
});
