import type { StadiumSpec } from "./stadiums";

/** The original look — every nation without a bespoke spec plays here. */
export const DEFAULT_STADIUM: StadiumSpec = {
  sky: { bg: "#0c3b1d", fog: "#0c3b1d", fogNear: 90, fogFar: 230 },
  light: {
    hemiSky: "#cfeaff",
    hemiGround: "#2c6b34",
    hemi: 0.9,
    ambient: 0.25,
    sun: "#ffffff",
    sunIntensity: 1.05,
    fill: "#ffd9a0",
    fillIntensity: 0.35,
  },
  bowl: { roof: "none" },
  terrain: { ground: "#0a2712", props: "none", density: 0 },
};

/** Shared modern ground for neutral matches and custom clubs, dressed in the host's kit. */
export function clubArena(name: string, kit: { jersey: string; accent: string }): StadiumSpec {
  return {
    sky: { bg: "#7fb6e8", fog: "#cfe3ee", fogNear: 560, fogFar: 1150, stops: ["#e9f1ea", "#a9d3f0", "#4b8fd6"], sun: { position: [-190, 90, -290], color: "#fffbe0", radius: 18 } },
    light: { hemiSky: "#dcefff", hemiGround: "#4f7a45", hemi: 1, ambient: .4, sun: "#fff3d6", sunIntensity: 1.3, fill: "#cfe0ff", fillIntensity: .4 },
    bowl: { roof: "cantilever", shape: "rect", tiers: 2, rake: .85, tierGap: 3, facade: "glass", corners: "screens", material: "#4d5f73", trim: "#eef1ee" },
    terrain: { ground: "#6fa35a", props: "birch", density: 24, hills: 2, settlement: "skyline", apron: "#b9bdb2" },
    crowd: { home: kit.jersey, accent: kit.accent, tifo: name.toUpperCase(), tifoPattern: "stripes", ultrasEnd: "far", flagRing: true },
  };
}
