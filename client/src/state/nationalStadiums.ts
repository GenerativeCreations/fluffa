import { COUNTRIES } from "./countries";
import { STADIUM_ARCHETYPES } from "./stadiumArchetypes";
import { NATIONAL_DETAIL_PROFILES } from "./nationalDetailProfiles";
import type { LandmarkKind, StadiumArchetype, StadiumSpec, TerrainProps } from "./stadiums";

type Mood = "atlantic" | "aurora" | "bright" | "cool" | "dusk" | "lantern" | "night" | "sunset" | "tropical";
type MotifKind = "wave" | "tricolor" | "halves" | "sun" | "stars-stripes" | "papel-picado" | "maple" | "rainbow" | "crescent" | "star" | "dragon" | "wheel" | "cross" | "swiss-cross" | "diagonal" | "wings" | "pharaoh" | "elephant" | "fern" | "clap";
type MotifOrientation = "horizontal" | "vertical";
type Pattern = NonNullable<StadiumSpec["crowd"]>["tifoPattern"];

export interface NationalStadiumIdentity {
  id: number;
  nation: string;
  archetype: StadiumArchetype;
  sourceLandmark: string | null;
  landmarkTier: "tier1" | "tier2" | "none";
  props: TerrainProps;
  weatherNote: string;
  crowdNote: string;
}

interface NationalRow extends NationalStadiumIdentity {
  landmark?: LandmarkKind;
  mood: Mood;
  weather?: StadiumSpec["weather"];
  mist?: boolean;
  tifo: string;
  pattern: Pattern;
  motif?: MotifKind;
  motifColors?: string[];
  motifOrientation?: MotifOrientation;
  bounce?: number;
  bowl?: Partial<StadiumSpec["bowl"]>;
  terrain?: Partial<StadiumSpec["terrain"]>;
}

/** Source spellings are retained in the audit rows; runtime keys follow the geometry registry. */
export const TIER1_LANDMARK_ALIASES = {
  pyramids: "pyramids",
  fuji: "fuji",
  "opera-house": "operahouse",
  colosseum: "colosseum",
  "big-ben": "bigben",
  matterhorn: "matterhorn",
  "table-mountain": "tablemountain",
  "great-wall": "greatwall",
  "taj-mahal": "tajmahal",
  moai: "moai",
  "machu-picchu": "machupicchu",
  skyline: "skyline",
  volcano: "volcano",
  windmill: "windmill",
  baobab: "baobab",
  "dala-horse": "dalahorse",
  "skyline (torch variant)": "torch",
  "volcano (Damavand)": "volcano",
  "volcano (Cotopaxi)": "volcano",
  "moai (Easter Island)": "moai",
} as const satisfies Record<string, LandmarkKind>;

const ROWS: readonly NationalRow[] = [
  { id: 1, nation: "Argentina", archetype: "jungle", sourceLandmark: "obelisk", landmarkTier: "tier2", landmark: "obelisk", props: "city", weatherNote: "confettiPlus, night", crowdNote: "ticker-tape kickoff", mood: "night", weather: "confettiPlus", tifo: "ARGENTINA", pattern: "stripes", motif: "wave", motifColors: ["#6cb4e4", "#ffffff"], bowl: { rake: 1.15 }, terrain: { water: "none", settlement: "skyline" } },
  { id: 2, nation: "France", archetype: "oldground", sourceLandmark: "eiffel", landmarkTier: "tier2", landmark: "eiffel", props: "city", weatherNote: "dusk", crowdNote: "tricolore panels", mood: "dusk", tifo: "FRANCE", pattern: "stripes", motif: "tricolor", motifColors: ["#1e3a8a", "#ffffff", "#c1121f"], motifOrientation: "vertical", terrain: { settlement: "skyline" } },
  { id: 3, nation: "Germany", archetype: "oldground", sourceLandmark: "gate", landmarkTier: "tier2", landmark: "gate", props: "pines", weatherNote: "night, floodlit", crowdNote: "black-red-gold wall", mood: "night", tifo: "DEUTSCHLAND", pattern: "wall", motif: "tricolor", motifColors: ["#111111", "#c8102e", "#f7d116"], motifOrientation: "horizontal", terrain: { settlement: "none" } },
  { id: 4, nation: "Spain", archetype: "mediterranean", sourceLandmark: "sagrada", landmarkTier: "tier2", landmark: "sagrada", props: "cypress", weatherNote: "heat sparkle", crowdNote: "red-gold fans", mood: "bright", weather: "heatshimmer", tifo: "ESPAÑA", pattern: "stripes", motif: "tricolor", motifColors: ["#c60b1e", "#f7d116", "#c60b1e"], motifOrientation: "horizontal" },
  { id: 5, nation: "Italy", archetype: "mediterranean", sourceLandmark: "colosseum", landmarkTier: "tier1", landmark: "colosseum", props: "cypress", weatherNote: "terracotta dusk", crowdNote: "azzurri smoke", mood: "dusk", tifo: "ITALIA", pattern: "stripes", motif: "tricolor", motifColors: ["#009246", "#ffffff", "#ce2b37"], motifOrientation: "vertical" },
  { id: 6, nation: "Portugal", archetype: "harbour", sourceLandmark: "belem-tower", landmarkTier: "tier2", landmark: "belem", props: "cypress", weatherNote: "Atlantic light", crowdNote: "green-red scarves", mood: "atlantic", tifo: "PORTUGAL", pattern: "stripes", motif: "wave", motifColors: ["#006233", "#c8102e"] },
  { id: 7, nation: "Netherlands", archetype: "oldground", sourceLandmark: "windmill", landmarkTier: "tier1", landmark: "windmill", props: "tulips", weatherNote: "bright", crowdNote: "orange sea", mood: "bright", tifo: "ORANJE", pattern: "wall", motif: "wave", motifColors: ["#ec6a1e", "#ffffff", "#1f3f93"] },
  { id: 8, nation: "Belgium", archetype: "oldground", sourceLandmark: "atomium", landmarkTier: "tier2", landmark: "atomium", props: "city", weatherNote: "drizzle", crowdNote: "tricolor diables", mood: "cool", weather: "rain", tifo: "DIABLES", pattern: "stripes", motif: "tricolor", motifColors: ["#111111", "#f7d116", "#c8102e"], motifOrientation: "vertical" },
  { id: 9, nation: "USA", archetype: "megadome", sourceLandmark: "skyline", landmarkTier: "tier1", landmark: "skyline", props: "city", weatherNote: "night + jumbotron", crowdNote: "stars-stripes cards", mood: "night", tifo: "USA", pattern: "stripes", motif: "stars-stripes", motifColors: ["#b22234", "#ffffff", "#3c3b6e"] },
  { id: 10, nation: "Mexico", archetype: "megadome", sourceLandmark: "volcano", landmarkTier: "tier1", landmark: "volcano", props: "cacti", weatherNote: "confettiPlus", crowdNote: "papel-picado trim", mood: "tropical", weather: "confettiPlus", tifo: "MÉXICO", pattern: "stripes", motif: "papel-picado", motifColors: ["#006847", "#ffffff", "#c8102e"], bowl: { facade: "piers", boardTrim: "papel-picado" }, terrain: { settlement: "none" } },
  { id: 11, nation: "Japan", archetype: "garden", sourceLandmark: "fuji", landmarkTier: "tier1", landmark: "fuji", props: "blossoms", weatherNote: "petals", crowdNote: "rising-sun cards", mood: "bright", weather: "petals", tifo: "日本", pattern: "stripes", motif: "sun", motifColors: ["#ffffff", "#c8102e"] },
  { id: 12, nation: "South Korea", archetype: "garden", sourceLandmark: "n-tower", landmarkTier: "tier2", landmark: "ntower", props: "blossoms", weatherNote: "neon night", crowdNote: "red devils drums", mood: "night", tifo: "RED DEVILS", pattern: "wall", motif: "wave", motifColors: ["#c8102e", "#0a2a5e", "#ffffff"], bounce: 1.25, terrain: { settlement: "skyline" } },
  { id: 13, nation: "Nigeria", archetype: "savanna", sourceLandmark: "baobab", landmarkTier: "tier1", landmark: "baobab", props: "acacias", weatherNote: "sunset", crowdNote: "green-white wave", mood: "sunset", tifo: "NAIJA", pattern: "stripes", motif: "wave", motifColors: ["#2e8b43", "#ffffff"] },
  { id: 14, nation: "Ghana", archetype: "savanna", sourceLandmark: "baobab", landmarkTier: "tier1", landmark: "baobab", props: "acacias", weatherNote: "sunset", crowdNote: "kente trim boards", mood: "sunset", tifo: "GHANA", pattern: "checker", motif: "tricolor", motifColors: ["#c8102e", "#f7d116", "#006233", "#111111"], motifOrientation: "horizontal", bowl: { shape: "openEnd", tiers: 2, roof: "cantilever", facade: "timber", boardTrim: "kente" } },
  { id: 15, nation: "Senegal", archetype: "savanna", sourceLandmark: "baobab", landmarkTier: "tier1", landmark: "baobab", props: "acacias", weatherNote: "drums, sunset", crowdNote: "teranga green-gold", mood: "sunset", tifo: "TERANGA", pattern: "wall", motif: "wave", motifColors: ["#2e8b43", "#f7d116", "#c8102e"], bounce: 1.25, bowl: { shape: "openEnd", tiers: 1, roof: "none" }, terrain: { water: "bay", settlement: "none", hills: 1 } },
  { id: 16, nation: "Croatia", archetype: "mediterranean", sourceLandmark: "fortress (Dubrovnik)", landmarkTier: "tier2", landmark: "dubrovnik", props: "cypress", weatherNote: "Adriatic light", crowdNote: "checkerboard tifo", mood: "atlantic", tifo: "HRVATSKA", pattern: "checker", bowl: { shape: "openEnd", tiers: 1 }, terrain: { water: "bay", settlement: "terraced", hills: 2 } },
  { id: 17, nation: "Uruguay", archetype: "harbour", sourceLandmark: "la-mano (Punta hand)", landmarkTier: "tier2", landmark: "lamano", props: "city", weatherNote: "sea breeze", crowdNote: "sky-blue scarves", mood: "atlantic", tifo: "URUGUAY", pattern: "stripes", motif: "wave", motifColors: ["#6cb4e4", "#ffffff", "#111111"], terrain: { settlement: "skyline" } },
  { id: 18, nation: "Colombia", archetype: "jungle", sourceLandmark: "andes", landmarkTier: "tier2", landmark: "andes", props: "palms", weatherNote: "mist", crowdNote: "yellow-blue-red wave", mood: "tropical", mist: true, tifo: "COLOMBIA", pattern: "stripes", motif: "tricolor", motifColors: ["#f7d116", "#1f3f93", "#c8102e"], motifOrientation: "horizontal", terrain: { water: "none", settlement: "none", hills: 3 } },
  { id: 19, nation: "Canada", archetype: "alpine", sourceLandmark: "cn-tower", landmarkTier: "tier2", landmark: "cntower", props: "pines", weatherNote: "snow", crowdNote: "maple-leaf cards", mood: "cool", weather: "snow", tifo: "CANADA", pattern: "stripes", motif: "maple", motifColors: ["#c8102e", "#ffffff"] },
  { id: 20, nation: "Australia", archetype: "harbour", sourceLandmark: "opera-house", landmarkTier: "tier1", landmark: "operahouse", props: "none", weatherNote: "bright maritime", crowdNote: "green-gold", mood: "bright", tifo: "AUSTRALIA", pattern: "stripes", motif: "wave", motifColors: ["#006233", "#f7d116"], terrain: { density: 0 } },
  { id: 21, nation: "Morocco", archetype: "desert", sourceLandmark: "kasbah", landmarkTier: "tier2", landmark: "kasbah", props: "dunes", weatherNote: "dusk-orange", crowdNote: "Atlas-red drums", mood: "dusk", weather: "heatshimmer", tifo: "ATLAS LIONS", pattern: "wall", motif: "star", motifColors: ["#c1121f", "#006233"], bounce: 1.25, bowl: { shape: "horseshoe" }, terrain: { hills: 3, settlement: "none", water: "none" } },
  { id: 22, nation: "Cameroon", archetype: "jungle", sourceLandmark: "baobab", landmarkTier: "tier1", landmark: "baobab", props: "palms", weatherNote: "mist, drums", crowdNote: "indomitable green", mood: "tropical", mist: true, tifo: "INDOMITABLE", pattern: "wall", motif: "wave", motifColors: ["#006233", "#c8102e", "#f7d116"], bounce: 1.25, terrain: { water: "none", settlement: "none" } },
  { id: 23, nation: "UK", archetype: "oldground", sourceLandmark: "big-ben", landmarkTier: "tier1", landmark: "bigben", props: "city", weatherNote: "rain, floodlit night", crowdNote: "three-lions roar", mood: "night", weather: "rain", tifo: "THREE LIONS", pattern: "wall", motif: "cross", motifColors: ["#ffffff", "#c1121f", "#1e3a8a"], bounce: 1.2, terrain: { settlement: "terraced" } },
  { id: 24, nation: "Egypt", archetype: "desert", sourceLandmark: "pyramids", landmarkTier: "tier1", landmark: "pyramids", props: "dunes", weatherNote: "heat dusk", crowdNote: "pharaoh-gold cards", mood: "dusk", weather: "heatshimmer", tifo: "EGYPT", pattern: "stripes", motif: "pharaoh", motifColors: ["#c8102e", "#d4af37", "#111111"] },
  { id: 25, nation: "South Africa", archetype: "savanna", sourceLandmark: "table-mountain", landmarkTier: "tier1", landmark: "tablemountain", props: "acacias", weatherNote: "red sunset", crowdNote: "rainbow-nation flags, vuvuzela bounce", mood: "sunset", tifo: "SOUTH AFRICA", pattern: "stripes", motif: "rainbow", motifColors: ["#de3831", "#007a4d", "#f7d116", "#111111", "#ffffff", "#2455a4"], bounce: 1.35 },
  { id: 26, nation: "Ivory Coast", archetype: "savanna", sourceLandmark: "baobab", landmarkTier: "tier1", landmark: "baobab", props: "acacias", weatherNote: "dusk", crowdNote: "orange elephants", mood: "dusk", tifo: "CÔTE D’IVOIRE", pattern: "wall", motif: "elephant", motifColors: ["#f77f00", "#ffffff", "#009a44"], bowl: { shape: "rect", roof: "none", facade: "adobe" }, terrain: { settlement: "village", hills: 1 } },
  { id: 27, nation: "Algeria", archetype: "desert", sourceLandmark: "kasbah", landmarkTier: "tier2", landmark: "algiers", props: "dunes", weatherNote: "dusk", crowdNote: "green-white star", mood: "dusk", tifo: "ALGERIA", pattern: "stripes", motif: "star", motifColors: ["#006233", "#ffffff", "#d21034"], terrain: { hills: 2, water: "bay", settlement: "hillside" } },
  { id: 28, nation: "China", archetype: "garden", sourceLandmark: "great-wall", landmarkTier: "tier1", landmark: "greatwall", props: "blossoms", weatherNote: "lantern dusk", crowdNote: "red-gold card dragon", mood: "lantern", tifo: "中国", pattern: "wall", motif: "dragon", motifColors: ["#de2910", "#ffde00"] },
  { id: 29, nation: "India", archetype: "bazaar", sourceLandmark: "taj-mahal", landmarkTier: "tier1", landmark: "tajmahal", props: "palms", weatherNote: "monsoon-warm dusk", crowdNote: "tricolor wheel cards", mood: "dusk", weather: "rain", tifo: "INDIA", pattern: "stripes", motif: "wheel", motifColors: ["#ff9933", "#ffffff", "#138808", "#000080"] },
  { id: 30, nation: "Saudi Arabia", archetype: "desert", sourceLandmark: "skyline", landmarkTier: "tier1", landmark: "skyline", props: "dunes", weatherNote: "night glass-glint", crowdNote: "green falcons", mood: "night", tifo: "SAUDI ARABIA", pattern: "wall", motif: "star", motifColors: ["#006c35", "#ffffff"], bowl: { facade: "glass" }, terrain: { settlement: "skyline" } },
  { id: 31, nation: "Qatar", archetype: "desert", sourceLandmark: "skyline (torch variant)", landmarkTier: "tier1", landmark: "torch", props: "dunes", weatherNote: "tent roof, night", crowdNote: "maroon-white blocks", mood: "night", tifo: "QATAR", pattern: "checker", bowl: { roof: "tent", shape: "horseshoe", tiers: 1 }, terrain: { settlement: "skyline" } },
  { id: 32, nation: "Iran", archetype: "bazaar", sourceLandmark: "volcano (Damavand)", landmarkTier: "tier1", landmark: "volcano", props: "cypress", weatherNote: "dusk", crowdNote: "green-white-red cards", mood: "dusk", tifo: "IRAN", pattern: "stripes", motif: "tricolor", motifColors: ["#239f40", "#ffffff", "#d21034"], motifOrientation: "horizontal" },
  { id: 33, nation: "Türkiye", archetype: "bazaar", sourceLandmark: "domes (Hagia)", landmarkTier: "tier2", landmark: "hagia", props: "cypress", weatherNote: "Bosphorus dusk", crowdNote: "crescent-star card display", mood: "dusk", tifo: "TÜRKİYE", pattern: "stripes", motif: "crescent", motifColors: ["#e30a17", "#ffffff"], terrain: { water: "river" } },
  { id: 34, nation: "Greece", archetype: "mediterranean", sourceLandmark: "parthenon", landmarkTier: "tier2", landmark: "parthenon", props: "cypress", weatherNote: "brilliant blue noon", crowdNote: "blue-white stripes", mood: "bright", tifo: "HELLAS", pattern: "stripes", motif: "cross", motifColors: ["#0d5eaf", "#ffffff"] },
  { id: 35, nation: "Switzerland", archetype: "alpine", sourceLandmark: "matterhorn", landmarkTier: "tier1", landmark: "matterhorn", props: "pines", weatherNote: "crisp alpine light", crowdNote: "white-cross cards, cowbells", mood: "cool", tifo: "SUISSE", pattern: "stripes", motif: "swiss-cross", motifColors: ["#d52b1e", "#ffffff"], bounce: 1.15 },
  { id: 36, nation: "Poland", archetype: "oldground", sourceLandmark: "castle (Wawel)", landmarkTier: "tier2", landmark: "wawel", props: "birch", weatherNote: "cool grey", crowdNote: "red-white halves", mood: "cool", tifo: "POLSKA", pattern: "stripes", motif: "halves", motifColors: ["#ffffff", "#dc143c"] },
  { id: 37, nation: "Sweden", archetype: "alpine", sourceLandmark: "dala-horse", landmarkTier: "tier1", landmark: "dalahorse", props: "pines", weatherNote: "long-dusk gold", crowdNote: "blue-yellow cross", mood: "dusk", tifo: "SVERIGE", pattern: "stripes", motif: "cross", motifColors: ["#006aa7", "#ffcd00"] },
  { id: 38, nation: "Norway", archetype: "alpine", sourceLandmark: "fjord (water + longhouses)", landmarkTier: "tier2", landmark: "longhouses", props: "pines", weatherNote: "pale-blue north light", crowdNote: "red-white-blue diagonals", mood: "atlantic", tifo: "NORGE", pattern: "stripes", motif: "diagonal", motifColors: ["#ba0c2f", "#ffffff", "#00205b"], terrain: { water: "harbour", settlement: "village" } },
  { id: 39, nation: "Iceland", archetype: "alpine", sourceLandmark: "volcano", landmarkTier: "tier1", landmark: "volcano", props: "tundra", weatherNote: "aurora night", crowdNote: "thunderclap", mood: "aurora", weather: "aurora", tifo: "ÍSLAND", pattern: "wall", motif: "clap", motifColors: ["#02529c", "#ffffff", "#dc1e35"], bounce: 1.35, terrain: { settlement: "none" } },
  { id: 40, nation: "Ireland", archetype: "oldground", sourceLandmark: "cliffs (Moher)", landmarkTier: "tier2", landmark: "moher", props: "none", weatherNote: "soft rain", crowdNote: "green army bounce", mood: "cool", weather: "rain", tifo: "IRELAND", pattern: "wall", motif: "wave", motifColors: ["#169b62", "#ffffff", "#ff883e"], bounce: 1.25, terrain: { density: 0, hills: 3, water: "bay", settlement: "none" } },
  { id: 41, nation: "New Zealand", archetype: "harbour", sourceLandmark: "fjord (Milford)", landmarkTier: "tier2", landmark: "milford", props: "none", weatherNote: "bright", crowdNote: "silver fern on black", mood: "bright", tifo: "NEW ZEALAND", pattern: "fern", motif: "fern", motifColors: ["#111111", "#c0c0c0"], terrain: { density: 0, hills: 3 } },
  { id: 42, nation: "Chile", archetype: "jungle", sourceLandmark: "moai (Easter Island)", landmarkTier: "tier1", landmark: "moai", props: "cacti", weatherNote: "Andes dusk", crowdNote: "la-roja sea", mood: "dusk", tifo: "LA ROJA", pattern: "wall", motif: "wave", motifColors: ["#d52b1e", "#ffffff", "#0032a0"], terrain: { water: "none", settlement: "none", hills: 3 } },
  { id: 43, nation: "Peru", archetype: "jungle", sourceLandmark: "machu-picchu", landmarkTier: "tier1", landmark: "machupicchu", props: "palms", weatherNote: "Andes highland", crowdNote: "red-white diagonal sash", mood: "dusk", tifo: "PERÚ", pattern: "stripes", motif: "diagonal", motifColors: ["#ffffff", "#d91023"], terrain: { water: "none", settlement: "hillside", hills: 3 } },
  { id: 44, nation: "Jamaica", archetype: "harbour", sourceLandmark: null, landmarkTier: "none", props: "palms", weatherNote: "bright island light", crowdNote: "reggae green-gold-black wave", mood: "tropical", tifo: "JAMAICA", pattern: "wall", motif: "wave", motifColors: ["#009b3a", "#fed100", "#111111"] },
  { id: 45, nation: "Ecuador", archetype: "jungle", sourceLandmark: "volcano (Cotopaxi)", landmarkTier: "tier1", landmark: "volcano", props: "palms", weatherNote: "equatorial bright", crowdNote: "tricolor condor cards", mood: "bright", tifo: "ECUADOR", pattern: "stripes", motif: "wings", motifColors: ["#ffdd00", "#034ea2", "#d21034"], terrain: { water: "none", settlement: "none" } },
  { id: 46, nation: "Thailand", archetype: "garden", sourceLandmark: "temple (Wat)", landmarkTier: "tier2", landmark: "wat", props: "palms", weatherNote: "lantern dusk", crowdNote: "gold-blue elephants", mood: "lantern", tifo: "THAILAND", pattern: "wall", motif: "elephant", motifColors: ["#1a2a5e", "#d4af37"], terrain: { water: "none", settlement: "village" } },
  { id: 47, nation: "Indonesia", archetype: "harbour", sourceLandmark: "temple (Borobudur variant)", landmarkTier: "tier2", landmark: "borobudur", props: "palms", weatherNote: "volcanic dusk", crowdNote: "red-white Garuda wings", mood: "dusk", tifo: "INDONESIA", pattern: "stripes", motif: "wings", motifColors: ["#ce1126", "#ffffff"], terrain: { settlement: "village", hills: 3 } },
];

const SKY: Record<Mood, [string, string, string]> = {
  atlantic: ["#d3e5dd", "#88b7c8", "#477fa7"],
  aurora: ["#263854", "#182942", "#081426"],
  bright: ["#dce9df", "#91c2d2", "#4384ad"],
  cool: ["#cbd7df", "#91a6b7", "#536b82"],
  dusk: ["#e5b181", "#b47f79", "#5d6682"],
  lantern: ["#e0a16f", "#ad7280", "#4e5678"],
  night: ["#40506a", "#263951", "#101d35"],
  sunset: ["#eda66d", "#c17667", "#566a88"],
  tropical: ["#efc17d", "#96c5c0", "#4286a2"],
};

const NIGHT_MOODS = new Set<Mood>(["night", "aurora"]);
const WARM_MOODS = new Set<Mood>(["dusk", "lantern", "sunset", "tropical"]);

function buildSpec(row: NationalRow): StadiumSpec {
  const base = STADIUM_ARCHETYPES[row.archetype];
  const kit = COUNTRIES[row.id].kit;
  const night = NIGHT_MOODS.has(row.mood);
  const warm = WARM_MOODS.has(row.mood);
  const colors = row.motifColors ?? [kit.jersey, kit.accent];
  const inheritedSun = base.sky.sun
    ? { ...base.sky.sun, position: [...base.sky.sun.position] as [number, number, number] }
    : { position: [-260, 80, -450] as [number, number, number], color: warm ? "#ffe0a8" : "#f4f2dc", radius: 20 };
  // Mexico uses the megadome architecture in daylight; do not inherit that archetype's night-only intensities.
  const lightBase = !night && base.light.night ? STADIUM_ARCHETYPES.mediterranean.light : base.light;
  const bowl = { ...base.bowl, material: kit.jersey, trim: kit.accent, ...row.bowl };
  return {
    ...base,
    details: NATIONAL_DETAIL_PROFILES[row.id],
    sky: {
      ...base.sky,
      bg: SKY[row.mood][0],
      fog: SKY[row.mood][1],
      stops: [...SKY[row.mood]],
      sun: night || row.weather === "rain" ? undefined : inheritedSun,
    },
    light: {
      ...lightBase,
      night,
      ambient: night ? 0.17 : lightBase.ambient,
      hemi: night ? 0.45 : lightBase.hemi,
      sun: warm ? "#ffcf8a" : lightBase.sun,
      fill: warm ? "#ffad70" : lightBase.fill,
      sunIntensity: night ? 0.3 : lightBase.sunIntensity,
      fillIntensity: night ? 0.3 : lightBase.fillIntensity,
    },
    bowl,
    terrain: {
      ...base.terrain,
      props: row.props,
      density: row.props === "none" ? 0 : base.terrain.density,
      ...row.terrain,
    },
    crowd: {
      ...base.crowd!,
      home: kit.jersey,
      accent: kit.accent,
      tifo: row.tifo,
      tifoPattern: row.pattern,
      ultrasEnd: bowl.shape === "openEnd" || bowl.shape === "horseshoe" ? "near" : "far",
      bounce: row.bounce ?? 1,
      bannerMotif: row.motif
        ? { kind: row.motif, colors: [...colors], ...(row.motifOrientation ? { orientation: row.motifOrientation } : {}) }
        : undefined,
    },
    landmark: row.landmark,
    weather: row.weather,
    mist: row.mist,
  };
}

export const NATIONAL_STADIUM_IDENTITIES: Readonly<Record<number, NationalStadiumIdentity>> = Object.freeze(
  Object.fromEntries(ROWS.map(row => [row.id, Object.freeze({
    id: row.id,
    nation: row.nation,
    archetype: row.archetype,
    sourceLandmark: row.sourceLandmark,
    landmarkTier: row.landmarkTier,
    props: row.props,
    weatherNote: row.weatherNote,
    crowdNote: row.crowdNote,
  })])),
);

/** Authored non-Brazil stadium rows. This module deliberately has no default fallback. */
export const NATIONAL_STADIUMS: Readonly<Record<number, StadiumSpec>> = Object.freeze(
  Object.fromEntries(ROWS.map(row => [row.id, Object.freeze(buildSpec(row))])),
);
