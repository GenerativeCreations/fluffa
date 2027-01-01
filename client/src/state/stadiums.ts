import type { NationalLandmarkKind } from "../scene/stadium/nationalLandmarks";
import type { NationalDetailProfile } from "../scene/stadium/nationalDetailGeometry";

export type StadiumArchetype = "jungle" | "desert" | "alpine" | "oldground" | "mediterranean" | "garden" | "savanna" | "megadome" | "harbour" | "bazaar";
export type BowlShape = "oval" | "rect" | "horseshoe" | "openEnd";
export type RoofStyle = "none" | "ring" | "cantilever" | "tent" | "aframe" | "sails" | "pagoda";
export type FacadeStyle = "arches" | "piers" | "adobe" | "glass" | "timber" | "none";
export type TerrainProps = "none" | "palms" | "pines" | "acacias" | "cacti" | "cypress" | "blossoms" | "birch" | "city" | "dunes" | "tulips" | "tundra";
export type LandmarkKind = NationalLandmarkKind | "sugarloaf" | "pyramids" | "fuji" | "operahouse" | "colosseum" | "bigben" | "matterhorn" | "tablemountain" | "greatwall" | "tajmahal" | "moai" | "machupicchu" | "skyline" | "volcano" | "windmill" | "baobab" | "dalahorse";

export interface BannerMotif {
  kind: "wave" | "tricolor" | "sun" | "stars-stripes" | "papel-picado" | "maple" | "rainbow" | "crescent" | "star" | "dragon" | "wheel" | "cross" | "diagonal" | "wings" | "pharaoh" | "elephant" | "clap" | "halves" | "swiss-cross" | "fern";
  orientation?: "horizontal" | "vertical";
  colors?: string[];
}

export interface StadiumSpec {
  archetype?: StadiumArchetype;
  /** Scene mood: background + distance haze. */
  sky: { bg: string; fog: string; fogNear: number; fogFar: number; stops?: [string,string,string]; sun?: { position: [number,number,number]; color: string; radius: number } };
  /** Light rig (hemisphere fill, ambient floor, keyed sun, warm rim fill). */
  light: {
    hemiSky: string;
    hemiGround: string;
    hemi: number;
    ambient: number;
    sun: string;
    sunIntensity: number;
    fill: string;
    fillIntensity: number;
    night?: boolean;
  };
  bowl: { roof: RoofStyle; shape?: BowlShape; tiers?: number; rake?: number; tierGap?: number; facade?: FacadeStyle; corners?: "pylons" | "towers" | "screens" | "none"; material?: string; trim?: string; boardTrim?: "solid" | "checker" | "kente" | "papel-picado" };
  terrain: { ground: string; props: TerrainProps; density: number; hills?: 0|1|2|3; water?: "none"|"bay"|"harbour"|"river"; settlement?: "none"|"hillside"|"terraced"|"skyline"|"village"; apron?: string; roads?: boolean };
  crowd?: { home: string; accent: string; tifo: string; tifoPattern: "stripes" | "checker" | "fern" | "wall"; ultrasEnd: "far" | "near"; flagRing: boolean; bounce?: number; bannerMotif?: BannerMotif };
  landmark?: LandmarkKind;
  /** Optional composition anchor; defaults place bay Sugarloaf in water and other landmarks on the far horizon. */
  landmarkPosition?: [number, number, number];
  /** Country-selected entrance structures and forecourt paving, outside the bowl. */
  details?: NationalDetailProfile;
  weather?: "petals" | "snow" | "rain" | "heatshimmer" | "aurora" | "confettiPlus";
  /** Soft drifting haze over the far treeline / bowl rim. */
  mist?: boolean;
}

import { DEFAULT_STADIUM } from "./stadiumDefaults";
import { NATIONAL_STADIUMS } from "./nationalStadiums";
import { NATIONAL_DETAIL_PROFILES } from "./nationalDetailProfiles";
export { DEFAULT_STADIUM } from "./stadiumDefaults";

/** Bespoke stadiums, keyed by country id (COUNTRIES index). */
const SPECS: Record<number, StadiumSpec> = {
  ...NATIONAL_STADIUMS,
  // 🇧🇷 Brazil — "Jungle Cauldron": Maracanã ring roof, golden-hour haze, palm ring,
  // Sugarloaf on the horizon, mist drifting over the canopy.
  0: {
    details: NATIONAL_DETAIL_PROFILES[0],
    archetype: "jungle",
    sky: { bg: "#d6a174", fog: "#d9b18a", fogNear: 540, fogFar: 1100, stops: ["#f3c98a", "#e2a184", "#4b83ad"], sun: { position: [-185, 62, -290], color: "#fff0ba", radius: 22 } },
    light: {
      hemiSky: "#ffdfb4",
      hemiGround: "#2c5a2f",
      hemi: 1.0,
      ambient: 0.45,
      sun: "#ffcf8a",
      sunIntensity: 1.35,
      fill: "#ff9a5c",
      fillIntensity: 0.5,
    },
    bowl: { roof: "ring", shape: "oval", tiers: 2, rake: 2.55 / 3.1, tierGap: 2.8, facade: "piers", corners: "pylons" },
    terrain: { ground: "#527c52", props: "palms", density: 30, hills: 3, water: "bay", settlement: "hillside" },
    crowd: { home: "#f1cf3e", accent: "#238556", tifo: "BRASIL", tifoPattern: "stripes", ultrasEnd: "far", flagRing: true },
    landmark: "sugarloaf",
    mist: true,
  },
};

/** Resolve the spec for a host country (null = custom/neutral hosts → generic arena). */
export function stadiumSpec(countryId: number | null): StadiumSpec {
  if (countryId == null) return DEFAULT_STADIUM;
  return Object.hasOwn(SPECS, countryId) ? SPECS[countryId] : DEFAULT_STADIUM;
}
