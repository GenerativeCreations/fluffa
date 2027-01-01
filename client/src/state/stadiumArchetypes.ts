import type { StadiumArchetype, StadiumSpec } from "./stadiums";
import { DEFAULT_STADIUM } from "./stadiumDefaults";

/** Shared building kits, not approved nation rows. Brazil remains the only assigned showcase. */
function regional(
  archetype: StadiumArchetype,
  sky: [string, string, string],
  bowl: StadiumSpec["bowl"],
  terrain: StadiumSpec["terrain"],
  extra: Pick<StadiumSpec, "weather" | "light">,
): StadiumSpec {
  return {
    archetype,
    sky: { bg: sky[0], fog: sky[1], fogNear: 450, fogFar: 1050, stops: sky,
      sun: extra.light.night || extra.weather === "rain" ? undefined : { position: [-260, 80, -450], color: extra.light.sun, radius: 20 } },
    light: { ...extra.light },
    bowl: { tiers: 2, rake: .75, tierGap: 2.8, corners: "none", boardTrim: "solid", ...bowl },
    terrain: { hills: 2, water: "none", settlement: "none", apron: "#939584", roads: false, ...terrain },
    crowd: { home: "#e3d29a", accent: "#426952", tifo: "FLUFFA", tifoPattern: "stripes", ultrasEnd: bowl.shape === "openEnd" || bowl.shape === "horseshoe" ? "near" : "far", flagRing: true, bounce: 1 },
    weather: extra.weather,
  };
}

const day = DEFAULT_STADIUM.light;
const warm = { ...day, hemiSky: "#ffdfb4", sun: "#ffcf8a", fill: "#ffad70", ambient: .4 };
const cool = { ...day, hemiSky: "#e4edff", sun: "#d5e5ff", fill: "#d1ddf2", ambient: .32 };
const night = { ...cool, night: true, hemi: .45, ambient: .17, sunIntensity: .3, fillIntensity: .3 };

export const STADIUM_ARCHETYPES: Record<StadiumArchetype, StadiumSpec> = {
  jungle: regional("jungle", ["#efb477", "#bd8d8d", "#406b83"],
    { roof: "ring", shape: "oval", facade: "piers", material: "#426b45", trim: "#e7cf86", rake: 2.55 / 3.1, corners: "pylons" },
    { ground: "#527c52", props: "palms", density: 30, hills: 3, water: "bay", settlement: "hillside" },
    { light: warm, weather: "confettiPlus" }),
  desert: regional("desert", ["#e8b17c", "#d29270", "#6a7b98"],
    { roof: "tent", shape: "rect", facade: "adobe", material: "#bf996b", trim: "#f1dab2", corners: "towers" },
    { ground: "#b9a06e", props: "dunes", density: 24, hills: 1, settlement: "village" },
    { light: warm, weather: "heatshimmer" }),
  alpine: regional("alpine", ["#d2e0ea", "#94aec3", "#547a9d"],
    { roof: "aframe", shape: "horseshoe", facade: "timber", material: "#80755f", trim: "#cbd4d0", rake: .9 },
    { ground: "#8fa69b", props: "pines", density: 45, hills: 3, settlement: "village" },
    { light: cool, weather: "snow" }),
  oldground: regional("oldground", ["#a3acb5", "#73828f", "#394c64"],
    { roof: "cantilever", shape: "rect", facade: "piers", material: "#966b58", trim: "#bdc6c9", rake: .9, corners: "pylons" },
    { ground: "#5f705f", props: "city", density: 32, hills: 1, settlement: "terraced", roads: true },
    { light: cool, weather: "rain" }),
  mediterranean: regional("mediterranean", ["#d5e5dc", "#81b6cd", "#337fa8"],
    { roof: "none", shape: "oval", facade: "arches", material: "#d8d2b9", trim: "#b7a07c", rake: .68 },
    { ground: "#97a171", props: "cypress", density: 30, settlement: "village", hills: 2 },
    { light: day, weather: "heatshimmer" }),
  garden: regional("garden", ["#edcdd0", "#b4c5d8", "#7097ba"],
    { roof: "pagoda", shape: "rect", facade: "timber", material: "#a7aaa0", trim: "#746278", corners: "towers" },
    { ground: "#829972", props: "blossoms", density: 36, hills: 2, water: "river", settlement: "village" },
    { light: day, weather: "petals" }),
  savanna: regional("savanna", ["#eda66d", "#c58770", "#586f93"],
    { roof: "ring", shape: "oval", facade: "adobe", material: "#a57952", trim: "#dfbb76", boardTrim: "kente" },
    { ground: "#a69959", props: "acacias", density: 25, hills: 2 },
    { light: warm }),
  megadome: regional("megadome", ["#455469", "#273c58", "#111f3e"],
    { roof: "ring", shape: "oval", facade: "glass", material: "#657687", trim: "#bdd7e1", tiers: 1, rake: 1.6, corners: "screens" },
    { ground: "#555e60", props: "city", density: 36, hills: 1, settlement: "skyline", roads: true },
    { light: night }),
  harbour: regional("harbour", ["#d3e5dd", "#88c0d3", "#477fa7"],
    { roof: "sails", shape: "openEnd", facade: "piers", material: "#c4cbc2", trim: "#e8e4cb", tiers: 1, rake: .85 },
    { ground: "#78967c", props: "palms", density: 20, hills: 2, water: "harbour", settlement: "skyline" },
    { light: day }),
  bazaar: regional("bazaar", ["#ddbb95", "#b69cab", "#687797"],
    { roof: "tent", shape: "rect", facade: "adobe", material: "#beab8b", trim: "#629ca2", corners: "towers" },
    { ground: "#939e79", props: "birch", density: 30, hills: 2, settlement: "village" },
    { light: warm }),
};
