import * as THREE from "three";
import type { StadiumSpec } from "@/state/stadiums";
import { MOWS, type TurfLook } from "./turfMaterial";

/** Fresh tournament green everywhere, leaned slightly toward each nation's own ground. */
export function turfLook(spec: StadiumSpec): TurfLook {
  const sign = [...(spec.crowd?.tifo ?? "")].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const local = new THREE.Color(spec.terrain.ground);
  const lean = (base: string, amount: number) => `#${new THREE.Color(base).lerp(local, amount).getHexString()}`;
  return {
    light: lean("#679a50", .06), dark: lean("#437840", .06),
    // The run-off is dyed towards the home colours, like a modern arena, and stays darker than the grass.
    surround: `#${new THREE.Color("#3d5148").lerp(new THREE.Color(spec.crowd?.home ?? "#6b6f66"), .34).getHexString()}`,
    accent: "#f3efe2",
    // Each ground keeps its own cut, so a pitch is recognisable from the gantry.
    mow: MOWS[sign % MOWS.length],
  };
}
