// The Fluffa "world" registry: 48 nations, each with a national kit and an 11-animal
// native lineup, plus a data-driven AnimalDef for every native animal. The
// procedural renderer (Animal.tsx) draws each animal from these params; Blender
// glTFs will later swap in behind the same component.
//
// Server stores only indices (country id 0..47, slot 0..10); the client resolves
// the actual animal + kit + flag from here, so adding/retuning animals is data-only.

export type Ear = "round" | "tall" | "pointy" | "small" | "none" | "floppy" | "antlers" | "horns";
export type Face = "snout" | "beak" | "bill" | "flat";
export type Tail = "none" | "stub" | "bushy" | "up" | "long";
export type Build = "normal" | "stocky" | "lean" | "tiny" | "tall";
export type Pattern = "none" | "spots" | "stripes" | "patch";

export interface AnimalDef {
  name: string;
  fur: string;
  accent: string;
  ear: Ear;
  face: Face;
  tail: Tail;
  build: Build;
  pattern: Pattern;
  patternColor: string;
}

function A(
  name: string,
  fur: string,
  ear: Ear,
  face: Face,
  tail: Tail,
  build: Build,
  opts: Partial<Pick<AnimalDef, "accent" | "pattern" | "patternColor">> = {},
): AnimalDef {
  return {
    name,
    fur,
    accent: opts.accent ?? "#f3e9d8",
    ear,
    face,
    tail,
    build,
    pattern: opts.pattern ?? "none",
    patternColor: opts.patternColor ?? "#2a1d12",
  };
}

export const ANIMALS: Record<string, AnimalDef> = {
  jaguar: A("Jaguar", "#d8a24a", "pointy", "snout", "long", "lean", { pattern: "spots", patternColor: "#332113" }),
  toucan: A("Toucan", "#1c1c1c", "none", "beak", "stub", "normal", { accent: "#f5f5f5" }),
  capybara: A("Capybara", "#9c6b3f", "small", "snout", "none", "stocky"),
  sloth: A("Sloth", "#9a8a6a", "none", "flat", "none", "normal", { accent: "#cdbf9a" }),
  macaw: A("Macaw", "#2f6fd6", "none", "beak", "long", "lean", { accent: "#f7d116", pattern: "patch", patternColor: "#c8102e" }),
  puma: A("Puma", "#c79a5e", "pointy", "snout", "long", "lean"),
  rhea: A("Rhea", "#b9b2a4", "none", "beak", "none", "tall", { accent: "#e7e2d8" }),
  viscacha: A("Viscacha", "#9a9088", "tall", "snout", "long", "tiny"),
  guanaco: A("Guanaco", "#c79a5e", "tall", "flat", "stub", "tall", { accent: "#f0e6d2" }),
  hornero: A("Hornero", "#a5602f", "none", "beak", "stub", "tiny", { accent: "#e8c89a" }),
  rooster: A("Rooster", "#d23a2a", "pointy", "beak", "up", "normal", { accent: "#f7d116", patternColor: "#c8102e" }),
  fox: A("Fox", "#d2692e", "pointy", "snout", "bushy", "lean", { accent: "#f3e9d8" }),
  hare: A("Hare", "#c8b89a", "tall", "snout", "stub", "lean", { accent: "#f0e6d2" }),
  boar: A("Boar", "#5a4636", "small", "snout", "stub", "stocky", { accent: "#3a2a20" }),
  stag: A("Stag", "#9c6b3f", "antlers", "snout", "stub", "tall", { accent: "#e0cdaa" }),
  eagle: A("Eagle", "#6b4a2f", "none", "beak", "stub", "normal", { accent: "#f5f5f5" }),
  badger: A("Badger", "#f2efe7", "small", "snout", "stub", "stocky", { accent: "#f7f3e9", pattern: "stripes", patternColor: "#171717" }),
  hedgehog: A("Hedgehog", "#7a6a55", "none", "snout", "none", "tiny", { accent: "#e8dcc2", pattern: "spots", patternColor: "#3a2f22" }),
  bull: A("Bull", "#3a2a22", "horns", "snout", "long", "stocky"),
  lynx: A("Lynx", "#c9a86a", "pointy", "snout", "stub", "normal", { pattern: "spots", patternColor: "#5a4326" }),
  ibex: A("Ibex", "#a98a5a", "horns", "snout", "stub", "normal", { accent: "#e0cdaa" }),
  wolf: A("Wolf", "#8a8f96", "pointy", "snout", "bushy", "lean", { accent: "#cfd4da" }),
  deer: A("Deer", "#b07a45", "tall", "snout", "stub", "tall", { accent: "#e8d4a8", pattern: "spots", patternColor: "#e8d4a8" }),
  lion: A("Lion", "#d6a13a", "round", "snout", "long", "stocky", { accent: "#8a5a2a" }),
  stork: A("Stork", "#f0f0f0", "none", "beak", "stub", "tall", { accent: "#1a1a1a" }),
  cow: A("Cow", "#f0f0f0", "small", "snout", "long", "stocky", { accent: "#f3bfae", pattern: "patch", patternColor: "#1a1a1a" }),
  owl: A("Owl", "#9a7a52", "tall", "beak", "none", "tiny", { accent: "#e8dcc2" }),
  bison: A("Bison", "#4a3528", "horns", "snout", "stub", "stocky", { accent: "#2a1d14" }),
  grizzly: A("Grizzly", "#7a5436", "round", "snout", "stub", "stocky"),
  raccoon: A("Raccoon", "#8a8f96", "small", "snout", "long", "normal", { pattern: "patch", patternColor: "#222222", accent: "#cfd4da" }),
  alligator: A("Alligator", "#4f7a4a", "none", "snout", "long", "lean", { accent: "#cfe0b0", pattern: "spots", patternColor: "#2f4a2c" }),
  axolotl: A("Axolotl", "#f2a7c0", "antlers", "flat", "long", "tiny", { accent: "#ffd6e6" }),
  coati: A("Coati", "#8a5a3c", "small", "snout", "long", "lean", { accent: "#d8c0a0" }),
  xolo: A("Xolo", "#3a3a3a", "pointy", "snout", "stub", "lean"),
  tanuki: A("Tanuki", "#8a7a5c", "round", "snout", "bushy", "stocky", { pattern: "patch", patternColor: "#3a2f22", accent: "#e8dcc2" }),
  snowmonkey: A("Snow Monkey", "#b9b2a4", "round", "flat", "long", "normal", { accent: "#e8b0a0" }),
  crane: A("Crane", "#f5f5f5", "none", "beak", "stub", "tall", { accent: "#c8102e" }),
  shiba: A("Shiba", "#d98a4a", "pointy", "snout", "up", "normal", { accent: "#f3e9d8" }),
  koi: A("Koi", "#f0f0f0", "none", "flat", "long", "normal", { pattern: "patch", patternColor: "#e8631e" }),
  tiger: A("Tiger", "#e08a2a", "round", "snout", "long", "stocky", { pattern: "stripes", patternColor: "#2a1a10" }),
  magpie: A("Magpie", "#1a1a1a", "none", "beak", "long", "tiny", { accent: "#f5f5f5" }),
  bear: A("Bear", "#6a4a30", "round", "snout", "stub", "stocky"),
  elephant: A("Elephant", "#9aa0a6", "floppy", "bill", "stub", "stocky", { accent: "#b8bdc2" }),
  gorilla: A("Gorilla", "#2f2f33", "round", "flat", "none", "stocky", { accent: "#1a1a1d" }),
  parrot: A("Parrot", "#2e8b43", "none", "beak", "long", "tiny", { accent: "#f7d116", pattern: "patch", patternColor: "#c8102e" }),
  pangolin: A("Pangolin", "#9a7a4a", "none", "snout", "long", "normal", { pattern: "spots", patternColor: "#6a5026" }),
  antelope: A("Antelope", "#c79a5e", "horns", "snout", "stub", "tall", { accent: "#efe0c2" }),
  hippo: A("Hippo", "#8a6a8a", "small", "snout", "stub", "stocky", { accent: "#b08aa8" }),
  gazelle: A("Gazelle", "#cda86a", "horns", "snout", "stub", "lean", { accent: "#f0e6d2" }),
  hyena: A("Hyena", "#9a8a6a", "round", "snout", "stub", "normal", { pattern: "spots", patternColor: "#5a4326" }),
  marten: A("Marten", "#6a4a2f", "round", "snout", "bushy", "lean", { accent: "#e8c89a" }),
  armadillo: A("Armadillo", "#b09a7a", "small", "snout", "long", "stocky", { pattern: "stripes", patternColor: "#7a6446" }),
  condor: A("Condor", "#2a2a2a", "none", "beak", "stub", "tall", { accent: "#d8d8d8" }),
  frog: A("Frog", "#5cab4b", "none", "flat", "none", "tiny", { accent: "#cfe0a0" }),
  beaver: A("Beaver", "#6a4a2f", "small", "snout", "long", "stocky", { accent: "#c09a6a" }),
  moose: A("Moose", "#4a3528", "antlers", "bill", "stub", "tall"),
  goose: A("Goose", "#2b2826", "none", "beak", "stub", "normal", { accent: "#f0f0f0" }),
  loon: A("Loon", "#1a1a1a", "none", "beak", "stub", "normal", { accent: "#f5f5f5", pattern: "spots", patternColor: "#f5f5f5" }),
  camel: A("Camel", "#c8a86a", "small", "snout", "long", "tall", { accent: "#e0cda0" }),
  fennec: A("Fennec", "#e8d4a8", "tall", "snout", "bushy", "tiny", { accent: "#f5ecd6" }),
  panther: A("Panther", "#26262a", "pointy", "snout", "long", "lean"),
  bulldog: A("Bulldog", "#b08a5a", "floppy", "snout", "stub", "stocky", { accent: "#e0cda0" }),
  kangaroo: A("Kangaroo", "#b07a4a", "tall", "snout", "long", "tall", { accent: "#e0c39a" }),
  koala: A("Koala", "#9aa0a6", "round", "snout", "none", "stocky", { accent: "#cfd4da" }),
  emu: A("Emu", "#6a5a48", "none", "beak", "none", "tall", { accent: "#8a7a64" }),
  platypus: A("Platypus", "#5a4636", "none", "bill", "long", "normal", { accent: "#cab488" }),
  wombat: A("Wombat", "#7a6450", "small", "snout", "none", "stocky", { accent: "#9a8468" }),

  // ---- World Cup expansion (48 nations × 11): new native animals (append-only) ------------
  // Big cats & canids
  ocelot: A("Ocelot", "#d9a95e", "pointy", "snout", "long", "lean", { pattern: "spots", patternColor: "#3a2713" }),
  manedwolf: A("Maned Wolf", "#c66a2e", "tall", "snout", "bushy", "tall", { accent: "#1a1a1a" }),
  pampasfox: A("Pampas Fox", "#b9a487", "pointy", "snout", "bushy", "lean", { accent: "#e8dcc2" }),
  cheetah: A("Cheetah", "#d9b46a", "small", "snout", "long", "lean", { pattern: "spots", patternColor: "#2a1a10" }),
  leopard: A("Leopard", "#d6a94a", "round", "snout", "long", "lean", { pattern: "spots", patternColor: "#2a1a0e" }),
  persianleopard: A("Persian Leopard", "#cdae72", "round", "snout", "long", "lean", { pattern: "spots", patternColor: "#3a2a14" }),
  bengaltiger: A("Bengal Tiger", "#e8862a", "round", "snout", "long", "stocky", { pattern: "stripes", patternColor: "#1a1008" }),
  iberianlynx: A("Iberian Lynx", "#c8a866", "pointy", "snout", "stub", "normal", { pattern: "spots", patternColor: "#4a3018" }),
  coyote: A("Coyote", "#9a8a70", "pointy", "snout", "bushy", "lean", { accent: "#d8cbb0" }),
  jackal: A("Jackal", "#b09468", "pointy", "snout", "bushy", "lean", { accent: "#e0d0b0" }),
  dingo: A("Dingo", "#c88a4a", "pointy", "snout", "bushy", "lean", { accent: "#f0dcc0" }),
  arcticfox: A("Arctic Fox", "#f0f0f2", "pointy", "snout", "bushy", "lean", { accent: "#d8e4ee" }),
  sandcat: A("Sand Cat", "#d8bc86", "tall", "snout", "stub", "normal", { accent: "#efe0c0" }),
  wolverine: A("Wolverine", "#4a3526", "round", "snout", "bushy", "stocky", { accent: "#c88a3a" }),
  // Dog breeds
  dachshund: A("Dachshund", "#7a4a26", "floppy", "snout", "long", "tiny", { accent: "#3a2414" }),
  malinois: A("Malinois", "#b5813f", "pointy", "snout", "bushy", "normal", { accent: "#1a1a1a" }),
  dalmatian: A("Dalmatian", "#f2f2f2", "floppy", "snout", "long", "normal", { pattern: "spots", patternColor: "#1a1a1a" }),
  corgi: A("Corgi", "#d98a4a", "tall", "snout", "stub", "tiny", { accent: "#ffffff" }),
  jindo: A("Jindo", "#e0c090", "pointy", "snout", "up", "normal", { accent: "#fff4e0" }),
  saluki: A("Saluki", "#e0cba0", "floppy", "snout", "long", "lean", { accent: "#f2e8d0" }),
  kangal: A("Kangal", "#c8a870", "floppy", "snout", "bushy", "stocky", { accent: "#2a2a2a" }),
  stbernard: A("St. Bernard", "#b5763a", "floppy", "snout", "bushy", "stocky", { accent: "#ffffff", pattern: "patch", patternColor: "#ffffff" }),
  wolfhound: A("Wolfhound", "#8a8074", "floppy", "snout", "long", "tall", { accent: "#b0a894" }),
  // Bears
  spectacledbear: A("Spectacled Bear", "#2a2320", "round", "snout", "stub", "stocky", { accent: "#e0d8b0" }),
  slothbear: A("Sloth Bear", "#2a2422", "round", "snout", "stub", "stocky", { accent: "#d8c090" }),
  polarbear: A("Polar Bear", "#f0f2f5", "round", "snout", "stub", "stocky", { accent: "#d0dce8" }),
  panda: A("Panda", "#f5f5f5", "round", "snout", "stub", "stocky", { accent: "#1a1a1a", pattern: "patch", patternColor: "#1a1a1a" }),
  // Rodents & small mammals
  anteater: A("Anteater", "#3a3a44", "none", "bill", "bushy", "lean", { accent: "#e0e0e0", pattern: "patch", patternColor: "#e8e8e8" }),
  marmoset: A("Marmoset", "#8a7a5c", "round", "flat", "long", "tiny", { accent: "#e8dcc2" }),
  tamarin: A("Golden Tamarin", "#f0a020", "round", "flat", "long", "tiny", { accent: "#ffd070" }),
  squirrel: A("Squirrel", "#a5602f", "tall", "snout", "bushy", "tiny", { accent: "#e8c89a" }),
  marmot: A("Marmot", "#9a7a50", "small", "snout", "stub", "stocky", { accent: "#d8c098" }),
  jerboa: A("Jerboa", "#d8c088", "tall", "snout", "long", "tiny", { accent: "#f0e6c8" }),
  mara: A("Mara", "#9a8a70", "tall", "snout", "stub", "lean", { accent: "#d8ccb0" }),
  lemming: A("Lemming", "#a08860", "small", "snout", "none", "tiny", { accent: "#d8c8a8" }),
  chinchilla: A("Chinchilla", "#b8bcc4", "round", "snout", "bushy", "tiny", { accent: "#e0e4ea" }),
  guineapig: A("Guinea Pig", "#c88a5a", "small", "snout", "none", "tiny", { accent: "#f0e0c0", pattern: "patch", patternColor: "#ffffff" }),
  porcupine: A("Porcupine", "#3a3026", "none", "snout", "stub", "stocky", { accent: "#d8c8a8", pattern: "stripes", patternColor: "#e8dcc0" }),
  meerkat: A("Meerkat", "#c0a578", "small", "snout", "long", "lean", { accent: "#e8dcc0" }),
  mongoose: A("Mongoose", "#9a8464", "small", "snout", "long", "lean", { accent: "#d0c0a0" }),
  civet: A("Civet", "#a89878", "small", "snout", "long", "lean", { pattern: "spots", patternColor: "#3a2f22" }),
  honeybadger: A("Honey Badger", "#191919", "small", "snout", "stub", "stocky", { accent: "#24211d", pattern: "patch", patternColor: "#eee6d5" }),
  stoat: A("Stoat", "#c8863a", "small", "snout", "long", "tiny", { accent: "#f2ece0" }),
  mink: A("Mink", "#4a3528", "small", "snout", "long", "lean", { accent: "#6a4a34" }),
  otter: A("Otter", "#6a4a34", "small", "flat", "long", "lean", { accent: "#c8b48a" }),
  redpanda: A("Red Panda", "#c8622e", "round", "snout", "bushy", "normal", { accent: "#f4e9d6", pattern: "stripes", patternColor: "#f4e9d6" }),
  echidna: A("Echidna", "#3a2f22", "none", "beak", "none", "stocky", { accent: "#c8a04a", pattern: "stripes", patternColor: "#c8a04a" }),
  // Ungulates & large herbivores
  sikadeer: A("Sika Deer", "#a5713f", "tall", "snout", "stub", "normal", { accent: "#e8d4a8", pattern: "spots", patternColor: "#f0e0c0" }),
  reindeer: A("Reindeer", "#8a7458", "antlers", "snout", "stub", "tall", { accent: "#e0d4c0" }),
  mouflon: A("Mouflon", "#8a6a44", "horns", "snout", "stub", "normal", { accent: "#e0cba0" }),
  chamois: A("Chamois", "#a5794a", "horns", "snout", "stub", "lean", { accent: "#efe0c2" }),
  addax: A("Addax", "#e8dcc0", "horns", "snout", "stub", "normal", { accent: "#b09468" }),
  oryx: A("Oryx", "#d8ccc0", "horns", "snout", "long", "tall", { accent: "#2a2a2a", pattern: "patch", patternColor: "#2a2a2a" }),
  springbok: A("Springbok", "#c8a05a", "horns", "snout", "stub", "lean", { accent: "#ffffff", pattern: "patch", patternColor: "#6a4a28" }),
  blackbuck: A("Blackbuck", "#3a2a1a", "horns", "snout", "stub", "lean", { accent: "#f0e6d2" }),
  huemul: A("Huemul", "#9a7a52", "tall", "snout", "stub", "normal", { accent: "#d8c4a0" }),
  pudu: A("Pudu", "#8a5a36", "small", "snout", "stub", "tiny", { accent: "#c8a878" }),
  muskox: A("Musk Ox", "#3a2e24", "horns", "snout", "none", "stocky", { accent: "#6a5238" }),
  yak: A("Yak", "#3a3028", "horns", "snout", "long", "stocky", { accent: "#6a5a48" }),
  waterbuffalo: A("Water Buffalo", "#5a5250", "horns", "snout", "long", "stocky", { accent: "#3a3230" }),
  buffalo: A("Buffalo", "#4a3a30", "horns", "snout", "stub", "stocky", { accent: "#2a1f18" }),
  zebra: A("Zebra", "#f0f0f0", "tall", "snout", "long", "normal", { pattern: "stripes", patternColor: "#1a1a1a" }),
  onager: A("Onager", "#c8a06a", "tall", "snout", "long", "normal", { accent: "#e8dcc0" }),
  mustang: A("Mustang", "#7a5236", "tall", "snout", "long", "tall", { accent: "#3a2418" }),
  pony: A("Pony", "#8a6648", "tall", "snout", "long", "normal", { accent: "#e0d0b0" }),
  llama: A("Llama", "#e0cba0", "tall", "flat", "stub", "tall", { accent: "#b5813f" }),
  alpaca: A("Alpaca", "#e8dcc8", "tall", "flat", "stub", "tall", { accent: "#c8a878" }),
  rhino: A("Rhino", "#8a8a8e", "small", "snout", "stub", "stocky", { accent: "#6a6a6e" }),
  tapir: A("Tapir", "#2a2a2e", "small", "bill", "stub", "stocky", { accent: "#d8d8dc", pattern: "patch", patternColor: "#d8d8dc" }),
  pygmyhippo: A("Pygmy Hippo", "#5a4550", "small", "snout", "stub", "stocky", { accent: "#7a5a70" }),
  ivoryelephant: A("Ivory Elephant", "#d8d0c0", "floppy", "bill", "stub", "stocky", { accent: "#f0e8d8" }),
  whiteelephant: A("White Elephant", "#e0dae0", "floppy", "bill", "stub", "stocky", { accent: "#d4af37" }),
  donkey: A("Donkey", "#9a9490", "tall", "snout", "stub", "normal", { accent: "#5a5450" }),
  sheep: A("Sheep", "#ede8e0", "floppy", "snout", "none", "stocky", { accent: "#3a3230" }),
  // Primates
  baboon: A("Baboon", "#6a5a44", "small", "snout", "up", "stocky", { accent: "#a05a4a" }),
  mandrill: A("Mandrill", "#5a4a38", "small", "snout", "stub", "stocky", { accent: "#3a6ea5", pattern: "stripes", patternColor: "#c8102e" }),
  chimpanzee: A("Chimpanzee", "#2a2320", "round", "flat", "none", "stocky", { accent: "#4a3a30" }),
  langur: A("Langur", "#8a8478", "round", "flat", "long", "normal", { accent: "#2a2420" }),
  macaque: A("Macaque", "#9a8468", "round", "flat", "stub", "normal", { accent: "#c88a7a" }),
  barbarymacaque: A("Barbary Macaque", "#a5906a", "round", "flat", "none", "normal", { accent: "#d8c8a8" }),
  colobus: A("Colobus", "#1a1a1a", "round", "flat", "long", "normal", { accent: "#f0f0f0", pattern: "patch", patternColor: "#f0f0f0" }),
  gibbon: A("Gibbon", "#3a3028", "round", "flat", "none", "lean", { accent: "#c8b490" }),
  orangutan: A("Orangutan", "#b5622a", "round", "flat", "none", "stocky", { accent: "#7a3a18" }),
  tarsier: A("Tarsier", "#9a8a6a", "round", "flat", "long", "tiny", { accent: "#f0e0a0" }),
  // Marine & aquatic
  boto: A("Boto", "#f0b8c8", "none", "bill", "long", "normal", { accent: "#ffd0dc" }),
  dolphin: A("Dolphin", "#6a8aa5", "none", "flat", "long", "lean", { accent: "#c8d8e4" }),
  sealion: A("Sea Lion", "#6a5540", "small", "snout", "stub", "stocky", { accent: "#a08868" }),
  seal: A("Seal", "#8a8480", "none", "snout", "stub", "stocky", { accent: "#c8c4c0", pattern: "spots", patternColor: "#5a5450" }),
  walrus: A("Walrus", "#8a6a5a", "none", "snout", "stub", "stocky", { accent: "#e0d0c0" }),
  orca: A("Orca", "#1a1a1a", "none", "flat", "long", "stocky", { accent: "#f0f0f0", pattern: "patch", patternColor: "#f0f0f0" }),
  manatee: A("Manatee", "#8a8a80", "none", "flat", "stub", "stocky", { accent: "#a8a89a" }),
  dugong: A("Dugong", "#8a8478", "none", "flat", "long", "stocky", { accent: "#a8a498" }),
  salmon: A("Salmon", "#e8865a", "none", "flat", "long", "normal", { accent: "#f0c0a0" }),
  sardine: A("Sardine", "#b8c4cc", "none", "flat", "long", "tiny", { accent: "#e0e8ee" }),
  turtle: A("Turtle", "#4a6a4a", "none", "beak", "stub", "stocky", { accent: "#c8a860", pattern: "patch", patternColor: "#2a4a2a" }),
  tortoise: A("Galapagos Tortoise", "#5a5548", "none", "beak", "stub", "stocky", { accent: "#3a3830" }),
  penguin: A("Penguin", "#1a1a1e", "none", "beak", "stub", "stocky", { accent: "#f0f0f0", pattern: "patch", patternColor: "#f0f0f0" }),
  goldenfrog: A("Golden Frog", "#f0d020", "none", "flat", "none", "tiny", { accent: "#fff080" }),
  goliathfrog: A("Goliath Frog", "#5a6a4a", "none", "flat", "none", "stocky", { accent: "#8a9a70" }),
  // Reptiles
  iguana: A("Iguana", "#5a8a4a", "none", "snout", "long", "lean", { accent: "#c8e0a0", pattern: "stripes", patternColor: "#3a5a2c" }),
  monitor: A("Monitor Lizard", "#5a5a4a", "none", "snout", "long", "lean", { accent: "#8a8a6a", pattern: "spots", patternColor: "#3a3a2a" }),
  komododragon: A("Komodo Dragon", "#6a6a52", "none", "snout", "long", "stocky", { accent: "#8a8a6a", pattern: "spots", patternColor: "#4a4a3a" }),
  tuatara: A("Tuatara", "#6a7a5a", "none", "snout", "long", "normal", { accent: "#c8c0a0", pattern: "stripes", patternColor: "#4a5a3a" }),
  gecko: A("Gecko", "#5aa060", "none", "flat", "long", "tiny", { accent: "#c0e0a0", pattern: "spots", patternColor: "#3a6a3a" }),
  // Birds
  caracara: A("Caracara", "#3a2f28", "none", "beak", "stub", "normal", { accent: "#e8a030" }),
  heron: A("Heron", "#8a95a0", "none", "beak", "stub", "tall", { accent: "#2a2a2a" }),
  flamingo: A("Flamingo", "#f08aa5", "none", "beak", "stub", "tall", { accent: "#ffb0c4" }),
  robin: A("Robin", "#7a6a58", "none", "beak", "stub", "tiny", { accent: "#e0603a" }),
  falcon: A("Falcon", "#6a5a48", "none", "beak", "stub", "normal", { accent: "#e8dcc8" }),
  sakerfalcon: A("Saker Falcon", "#8a7458", "none", "beak", "stub", "normal", { accent: "#f0e8d8" }),
  seagull: A("Seagull", "#f0f0f0", "none", "beak", "stub", "normal", { accent: "#9aa0a6" }),
  partridge: A("Partridge", "#a5865a", "none", "beak", "stub", "tiny", { accent: "#d8c090", pattern: "spots", patternColor: "#6a4a30" }),
  roadrunner: A("Roadrunner", "#8a7a5c", "tall", "beak", "long", "lean", { accent: "#2a2a2a" }),
  ibis: A("Ibis", "#e8e4dc", "none", "beak", "stub", "tall", { accent: "#1a1a1a" }),
  ostrich: A("Ostrich", "#3a3330", "none", "beak", "none", "tall", { accent: "#e8d0b0" }),
  cassowary: A("Cassowary", "#2a2a2e", "none", "beak", "none", "tall", { accent: "#2a6ed6", pattern: "patch", patternColor: "#e03a3a" }),
  moa: A("Moa", "#6a5642", "none", "beak", "none", "tall", { accent: "#8a7458" }),
  cockatoo: A("Cockatoo", "#f4f4f4", "none", "beak", "stub", "normal", { accent: "#f7d116" }),
  peacock: A("Peacock", "#1a6a8a", "none", "beak", "long", "normal", { accent: "#2a9a6a", pattern: "spots", patternColor: "#c8a030" }),
  goldenpheasant: A("Golden Pheasant", "#e0a020", "none", "beak", "long", "tiny", { accent: "#c8102e", pattern: "patch", patternColor: "#2a8b43" }),
  supereagle: A("Super Eagle", "#2e8b43", "none", "beak", "stub", "normal", { accent: "#f0f0f0" }),
  whiteeagle: A("White Eagle", "#f0f0f0", "none", "beak", "stub", "tall", { accent: "#d4af37" }),
  athenaowl: A("Athena's Owl", "#a8a496", "tall", "beak", "none", "tiny", { accent: "#e8e4d8" }),
  houbara: A("Houbara", "#c8b488", "none", "beak", "stub", "normal", { accent: "#2a2a2a", pattern: "stripes", patternColor: "#3a3a3a" }),
  osprey: A("Osprey", "#5a4a3a", "none", "beak", "stub", "normal", { accent: "#f0f0f0" }),
  pelican: A("Pelican", "#e8e4dc", "none", "beak", "stub", "stocky", { accent: "#e0a030" }),
  puffin: A("Puffin", "#1a1a1a", "none", "beak", "stub", "tiny", { accent: "#f5f5f5", patternColor: "#e8631e" }),
  arctictern: A("Arctic Tern", "#f0f0f0", "none", "beak", "long", "tiny", { accent: "#1a1a1a" }),
  ptarmigan: A("Ptarmigan", "#f0f0f2", "none", "beak", "stub", "tiny", { accent: "#c8102e" }),
  raven: A("Raven", "#1a1a1e", "none", "beak", "stub", "normal", { accent: "#3a3a44" }),
  fantail: A("Fantail", "#7a6a54", "none", "beak", "up", "tiny", { accent: "#e8dcc0" }),
  kea: A("Kea", "#4a7a3a", "none", "beak", "stub", "normal", { accent: "#e0662a" }),
  kiwi: A("Kiwi", "#7a6a52", "none", "beak", "none", "tiny", { accent: "#5a4a38" }),
  hornbill: A("Hornbill", "#2a2a2a", "none", "beak", "long", "normal", { accent: "#f0d060" }),
  tunki: A("Tunki", "#e8621e", "none", "beak", "stub", "tiny", { accent: "#1a1a1a" }),
  hummingbird: A("Hummingbird", "#2a9a8a", "none", "beak", "long", "tiny", { accent: "#e0603a" }),
  doctorbird: A("Doctor Bird", "#1a8a4a", "none", "beak", "long", "tiny", { accent: "#1a1a1a" }),
  booby: A("Blue-footed Booby", "#8a7a64", "none", "beak", "stub", "normal", { accent: "#2a9ad6" }),
  guineafowl: A("Guineafowl", "#3a3a44", "none", "beak", "stub", "normal", { accent: "#f0f0f0", pattern: "spots", patternColor: "#f0f0f0" }),
  birdofparadise: A("Bird of Paradise", "#c8102e", "none", "beak", "long", "tiny", { accent: "#f7d116", pattern: "patch", patternColor: "#2a8b43" }),
  tero: A("Tero", "#8a8a80", "none", "beak", "stub", "tiny", { accent: "#1a1a1a", pattern: "patch", patternColor: "#f0f0f0" }),
  // Cats & marsupials
  vancat: A("Van Cat", "#f5f5f5", "pointy", "snout", "long", "normal", { accent: "#e8b0a0" }),
  sphinxcat: A("Sphynx Cat", "#d8b090", "pointy", "snout", "long", "lean", { accent: "#c89878" }),
  quoll: A("Quoll", "#7a5a44", "small", "snout", "long", "lean", { pattern: "spots", patternColor: "#f0e8d8" }),
  quokka: A("Quokka", "#8a6a4a", "round", "snout", "stub", "tiny", { accent: "#c8a878" }),
  chihuahua: A("Chihuahua", "#bd8652", "tall", "snout", "up", "tiny", { accent: "#f4dec1" }),
  waterdeer: A("Water Deer", "#9d7349", "round", "snout", "stub", "lean", { accent: "#eddcbb" }),
};

export interface Kit {
  jersey: string;
  shorts: string;
  sock: string;
  accent: string;
}

export interface Country {
  flag: string;
  name: string;
  kit: Kit;
  lineup: string[];
}

// Index = persisted server country id (0..47); append only.
export const COUNTRIES: Country[] = [
  {"flag": "🇧🇷", "name": "Brazil", "kit": {"jersey": "#f7d116", "shorts": "#1f3f93", "sock": "#f7d116", "accent": "#2e8b43"}, "lineup": ["jaguar", "toucan", "capybara", "sloth", "macaw", "anteater", "ocelot", "marmoset", "boto", "tamarin", "manedwolf"]},
  {"flag": "🇦🇷", "name": "Argentina", "kit": {"jersey": "#6cb4e4", "shorts": "#0a2a5e", "sock": "#6cb4e4", "accent": "#ffffff"}, "lineup": ["puma", "rhea", "viscacha", "guanaco", "hornero", "armadillo", "pampasfox", "penguin", "mara", "tero", "caracara"]},
  {"flag": "🇫🇷", "name": "France", "kit": {"jersey": "#1e3a8a", "shorts": "#ffffff", "sock": "#c1121f", "accent": "#ffffff"}, "lineup": ["rooster", "fox", "hare", "boar", "stag", "marmot", "heron", "lynx", "marten", "flamingo", "robin"]},
  {"flag": "🇩🇪", "name": "Germany", "kit": {"jersey": "#ffffff", "shorts": "#111111", "sock": "#111111", "accent": "#c8a24a"}, "lineup": ["eagle", "boar", "badger", "stag", "hedgehog", "bear", "wolf", "squirrel", "fox", "dachshund", "owl"]},
  {"flag": "🇪🇸", "name": "Spain", "kit": {"jersey": "#c60b1e", "shorts": "#1f3f93", "sock": "#c60b1e", "accent": "#f7d116"}, "lineup": ["bull", "lynx", "eagle", "ibex", "hare", "donkey", "wolf", "partridge", "fox", "iberianlynx", "falcon"]},
  {"flag": "🇮🇹", "name": "Italy", "kit": {"jersey": "#0d3b8f", "shorts": "#ffffff", "sock": "#0d3b8f", "accent": "#ffffff"}, "lineup": ["wolf", "eagle", "boar", "deer", "hare", "marmot", "fox", "bull", "marten", "dolphin", "owl"]},
  {"flag": "🇵🇹", "name": "Portugal", "kit": {"jersey": "#c8102e", "shorts": "#006233", "sock": "#c8102e", "accent": "#f7d116"}, "lineup": ["rooster", "wolf", "lynx", "boar", "eagle", "donkey", "ibex", "seagull", "fox", "sardine", "magpie"]},
  {"flag": "🇳🇱", "name": "Netherlands", "kit": {"jersey": "#ec6a1e", "shorts": "#ffffff", "sock": "#ec6a1e", "accent": "#1f3f93"}, "lineup": ["lion", "hare", "fox", "stork", "cow", "badger", "goose", "seagull", "deer", "heron", "squirrel"]},
  {"flag": "🇧🇪", "name": "Belgium", "kit": {"jersey": "#c8102e", "shorts": "#111111", "sock": "#f7d116", "accent": "#f7d116"}, "lineup": ["lion", "fox", "boar", "hare", "owl", "badger", "deer", "stork", "marten", "malinois", "robin"]},
  {"flag": "🇺🇸", "name": "USA", "kit": {"jersey": "#0a2a5e", "shorts": "#ffffff", "sock": "#c1121f", "accent": "#ffffff"}, "lineup": ["eagle", "bison", "grizzly", "raccoon", "alligator", "armadillo", "coyote", "moose", "hare", "mustang", "roadrunner"]},
  {"flag": "🇲🇽", "name": "Mexico", "kit": {"jersey": "#006847", "shorts": "#ffffff", "sock": "#c8102e", "accent": "#ffffff"}, "lineup": ["jaguar", "eagle", "axolotl", "coati", "xolo", "armadillo", "ocelot", "parrot", "roadrunner", "chihuahua", "iguana"]},
  {"flag": "🇯🇵", "name": "Japan", "kit": {"jersey": "#0a2a8e", "shorts": "#ffffff", "sock": "#0a2a8e", "accent": "#c8102e"}, "lineup": ["tanuki", "snowmonkey", "crane", "shiba", "koi", "boar", "redpanda", "owl", "fox", "sikadeer", "squirrel"]},
  {"flag": "🇰🇷", "name": "South Korea", "kit": {"jersey": "#c8102e", "shorts": "#0a2a5e", "sock": "#c8102e", "accent": "#ffffff"}, "lineup": ["tiger", "magpie", "crane", "bear", "deer", "boar", "waterdeer", "owl", "fox", "jindo", "squirrel"]},
  {"flag": "🇳🇬", "name": "Nigeria", "kit": {"jersey": "#2e8b43", "shorts": "#ffffff", "sock": "#2e8b43", "accent": "#ffffff"}, "lineup": ["lion", "elephant", "gorilla", "parrot", "pangolin", "hippo", "civet", "colobus", "cheetah", "supereagle", "gazelle"]},
  {"flag": "🇬🇭", "name": "Ghana", "kit": {"jersey": "#ffffff", "shorts": "#c8102e", "sock": "#006233", "accent": "#f7d116"}, "lineup": ["lion", "elephant", "eagle", "antelope", "hippo", "buffalo", "civet", "parrot", "cheetah", "porcupine", "alligator"]},
  {"flag": "🇸🇳", "name": "Senegal", "kit": {"jersey": "#2e8b43", "shorts": "#c8102e", "sock": "#f7d116", "accent": "#f7d116"}, "lineup": ["lion", "parrot", "gazelle", "hyena", "hippo", "buffalo", "mongoose", "stork", "cheetah", "pelican", "zebra"]},
  {"flag": "🇭🇷", "name": "Croatia", "kit": {"jersey": "#c8102e", "shorts": "#1f3f93", "sock": "#ffffff", "accent": "#ffffff"}, "lineup": ["marten", "bear", "wolf", "lynx", "deer", "badger", "owl", "stork", "fox", "dalmatian", "squirrel"]},
  {"flag": "🇺🇾", "name": "Uruguay", "kit": {"jersey": "#6cb4e4", "shorts": "#111111", "sock": "#6cb4e4", "accent": "#f7d116"}, "lineup": ["rhea", "capybara", "puma", "armadillo", "fox", "otter", "hornero", "penguin", "mara", "sealion", "seagull"]},
  {"flag": "🇨🇴", "name": "Colombia", "kit": {"jersey": "#f7d116", "shorts": "#1f3f93", "sock": "#c8102e", "accent": "#1f3f93"}, "lineup": ["condor", "jaguar", "toucan", "capybara", "frog", "anteater", "tapir", "hummingbird", "ocelot", "goldenfrog", "macaw"]},
  {"flag": "🇨🇦", "name": "Canada", "kit": {"jersey": "#c8102e", "shorts": "#ffffff", "sock": "#c8102e", "accent": "#ffffff"}, "lineup": ["beaver", "moose", "goose", "grizzly", "loon", "wolverine", "lynx", "owl", "arcticfox", "polarbear", "puffin"]},
  {"flag": "🇦🇺", "name": "Australia", "kit": {"jersey": "#f7d116", "shorts": "#006233", "sock": "#006233", "accent": "#006233"}, "lineup": ["kangaroo", "koala", "emu", "platypus", "wombat", "echidna", "dingo", "cockatoo", "quoll", "quokka", "cassowary"]},
  {"flag": "🇲🇦", "name": "Morocco", "kit": {"jersey": "#c1121f", "shorts": "#006233", "sock": "#c1121f", "accent": "#006233"}, "lineup": ["lion", "camel", "fennec", "eagle", "gazelle", "mouflon", "jerboa", "stork", "saluki", "barbarymacaque", "addax"]},
  {"flag": "🇨🇲", "name": "Cameroon", "kit": {"jersey": "#006233", "shorts": "#c8102e", "sock": "#f7d116", "accent": "#f7d116"}, "lineup": ["lion", "elephant", "gorilla", "panther", "parrot", "pangolin", "civet", "mandrill", "chimpanzee", "goliathfrog", "hornbill"]},
  {"flag": "🇬🇧", "name": "UK", "kit": {"jersey": "#ffffff", "shorts": "#1e3a8a", "sock": "#c1121f", "accent": "#1e3a8a"}, "lineup": ["lion", "bulldog", "fox", "owl", "hedgehog", "badger", "stag", "robin", "hare", "corgi", "squirrel"]},
  {"flag": "🇪🇬", "name": "Egypt", "kit": {"jersey": "#c8102e", "shorts": "#ffffff", "sock": "#111111", "accent": "#ffffff"}, "lineup": ["hippo", "ibis", "camel", "alligator", "jackal", "turtle", "fennec", "mongoose", "falcon", "sphinxcat", "gazelle"]},
  {"flag": "🇿🇦", "name": "South Africa", "kit": {"jersey": "#f7d116", "shorts": "#007a4d", "sock": "#111111", "accent": "#de3831"}, "lineup": ["rhino", "meerkat", "buffalo", "elephant", "zebra", "honeybadger", "hyena", "ostrich", "cheetah", "springbok", "penguin"]},
  {"flag": "🇨🇮", "name": "Ivory Coast", "kit": {"jersey": "#f77f00", "shorts": "#ffffff", "sock": "#009a44", "accent": "#ffffff"}, "lineup": ["pygmyhippo", "parrot", "buffalo", "chimpanzee", "antelope", "pangolin", "mongoose", "civet", "leopard", "ivoryelephant", "colobus"]},
  {"flag": "🇩🇿", "name": "Algeria", "kit": {"jersey": "#ffffff", "shorts": "#006233", "sock": "#ffffff", "accent": "#d21034"}, "lineup": ["camel", "gazelle", "mouflon", "boar", "jerboa", "eagle", "hare", "stork", "falcon", "fennec", "addax"]},
  {"flag": "🇨🇳", "name": "China", "kit": {"jersey": "#de2910", "shorts": "#de2910", "sock": "#ffde00", "accent": "#ffde00"}, "lineup": ["pangolin", "crane", "yak", "tiger", "goldenpheasant", "boar", "snowmonkey", "redpanda", "koi", "panda", "magpie"]},
  {"flag": "🇮🇳", "name": "India", "kit": {"jersey": "#1a5cc8", "shorts": "#0a2a5e", "sock": "#1a5cc8", "accent": "#ff9933"}, "lineup": ["elephant", "peacock", "waterbuffalo", "rhino", "blackbuck", "slothbear", "langur", "mongoose", "deer", "bengaltiger", "parrot"]},
  {"flag": "🇸🇦", "name": "Saudi Arabia", "kit": {"jersey": "#006c35", "shorts": "#ffffff", "sock": "#006c35", "accent": "#ffffff"}, "lineup": ["camel", "ibex", "hyena", "wolf", "sandcat", "baboon", "gazelle", "jerboa", "saluki", "sakerfalcon", "hare"]},
  {"flag": "🇶🇦", "name": "Qatar", "kit": {"jersey": "#8a1538", "shorts": "#ffffff", "sock": "#8a1538", "accent": "#ffffff"}, "lineup": ["dugong", "falcon", "camel", "ibex", "sandcat", "hedgehog", "houbara", "gazelle", "osprey", "oryx", "hare"]},
  {"flag": "🇮🇷", "name": "Iran", "kit": {"jersey": "#ffffff", "shorts": "#ffffff", "sock": "#d21034", "accent": "#239f40"}, "lineup": ["bear", "onager", "mouflon", "waterbuffalo", "gazelle", "camel", "jackal", "partridge", "cheetah", "persianleopard", "falcon"]},
  {"flag": "🇹🇷", "name": "Türkiye", "kit": {"jersey": "#e30a17", "shorts": "#ffffff", "sock": "#e30a17", "accent": "#ffffff"}, "lineup": ["kangal", "stork", "wolf", "boar", "hare", "bear", "gazelle", "partridge", "falcon", "vancat", "magpie"]},
  {"flag": "🇬🇷", "name": "Greece", "kit": {"jersey": "#ffffff", "shorts": "#0d5eaf", "sock": "#ffffff", "accent": "#0d5eaf"}, "lineup": ["bull", "ibex", "boar", "turtle", "hare", "donkey", "seagull", "fox", "lynx", "athenaowl", "falcon"]},
  {"flag": "🇨🇭", "name": "Switzerland", "kit": {"jersey": "#d52b1e", "shorts": "#ffffff", "sock": "#d52b1e", "accent": "#ffffff"}, "lineup": ["cow", "marmot", "ibex", "bear", "chamois", "lynx", "eagle", "hare", "fox", "stbernard", "marten"]},
  {"flag": "🇵🇱", "name": "Poland", "kit": {"jersey": "#ffffff", "shorts": "#dc143c", "sock": "#ffffff", "accent": "#dc143c"}, "lineup": ["bison", "stork", "boar", "moose", "hare", "badger", "lynx", "beaver", "wolf", "whiteeagle", "squirrel"]},
  {"flag": "🇸🇪", "name": "Sweden", "kit": {"jersey": "#ffcd00", "shorts": "#006aa7", "sock": "#ffcd00", "accent": "#006aa7"}, "lineup": ["bear", "deer", "boar", "wolf", "hare", "badger", "fox", "owl", "marten", "moose", "squirrel"]},
  {"flag": "🇳🇴", "name": "Norway", "kit": {"jersey": "#ba0c2f", "shorts": "#00205b", "sock": "#ba0c2f", "accent": "#ffffff"}, "lineup": ["muskox", "arcticfox", "moose", "bear", "lemming", "wolverine", "lynx", "seal", "salmon", "reindeer", "falcon"]},
  {"flag": "🇮🇸", "name": "Iceland", "kit": {"jersey": "#02529c", "shorts": "#02529c", "sock": "#dc1e35", "accent": "#ffffff"}, "lineup": ["pony", "arcticfox", "sheep", "seal", "mink", "walrus", "raven", "orca", "arctictern", "puffin", "ptarmigan"]},
  {"flag": "🇮🇪", "name": "Ireland", "kit": {"jersey": "#169b62", "shorts": "#ffffff", "sock": "#169b62", "accent": "#ff883e"}, "lineup": ["pony", "hare", "cow", "badger", "squirrel", "sheep", "fox", "puffin", "stoat", "wolfhound", "robin"]},
  {"flag": "🇳🇿", "name": "New Zealand", "kit": {"jersey": "#ffffff", "shorts": "#ffffff", "sock": "#111111", "accent": "#c0c0c0"}, "lineup": ["sheep", "tuatara", "seal", "moa", "fantail", "kea", "penguin", "gecko", "dolphin", "kiwi", "falcon"]},
  {"flag": "🇨🇱", "name": "Chile", "kit": {"jersey": "#d52b1e", "shorts": "#0032a0", "sock": "#ffffff", "accent": "#ffffff"}, "lineup": ["huemul", "chinchilla", "guanaco", "pudu", "fox", "armadillo", "viscacha", "penguin", "puma", "condor", "flamingo"]},
  {"flag": "🇵🇪", "name": "Peru", "kit": {"jersey": "#ffffff", "shorts": "#ffffff", "sock": "#d91023", "accent": "#d91023"}, "lineup": ["spectacledbear", "guineapig", "llama", "tapir", "viscacha", "anteater", "tunki", "otter", "ocelot", "alpaca", "hummingbird"]},
  {"flag": "🇯🇲", "name": "Jamaica", "kit": {"jersey": "#fed100", "shorts": "#111111", "sock": "#fed100", "accent": "#009b3a"}, "lineup": ["manatee", "mongoose", "alligator", "iguana", "frog", "turtle", "parrot", "pelican", "hummingbird", "doctorbird", "stork"]},
  {"flag": "🇪🇨", "name": "Ecuador", "kit": {"jersey": "#ffdd00", "shorts": "#034ea2", "sock": "#d21034", "accent": "#034ea2"}, "lineup": ["otter", "booby", "tapir", "iguana", "coati", "sloth", "toucan", "marmoset", "jaguar", "tortoise", "hummingbird"]},
  {"flag": "🇹🇭", "name": "Thailand", "kit": {"jersey": "#1a2a5e", "shorts": "#d21034", "sock": "#1a2a5e", "accent": "#d4af37"}, "lineup": ["waterbuffalo", "gibbon", "bear", "pangolin", "rooster", "monitor", "macaque", "hornbill", "tiger", "whiteelephant", "peacock"]},
  {"flag": "🇮🇩", "name": "Indonesia", "kit": {"jersey": "#ce1126", "shorts": "#ffffff", "sock": "#ce1126", "accent": "#ffffff"}, "lineup": ["orangutan", "tarsier", "rhino", "boar", "civet", "waterbuffalo", "hornbill", "gibbon", "birdofparadise", "komododragon", "tiger"]},
];

export function country(i: number): Country {
  return COUNTRIES[((i % COUNTRIES.length) + COUNTRIES.length) % COUNTRIES.length];
}

export function kitFor(countryId: number): Kit {
  return country(countryId).kit;
}

export function animalFor(countryId: number, slot: number): AnimalDef {
  const c = country(countryId);
  const key = c.lineup[((slot % c.lineup.length) + c.lineup.length) % c.lineup.length];
  return ANIMALS[key] ?? ANIMALS.fox;
}

// ---- Custom rosters (Ultimate Team) ----------------------------------------

// Stable ordered list — the server stores u8 indices into this. Don't reorder ANIMALS.
export const ANIMAL_KEYS: string[] = Object.keys(ANIMALS);

export function animalByIndex(i: number): AnimalDef {
  return ANIMALS[ANIMAL_KEYS[i]] ?? ANIMALS.fox;
}

// Kit color presets a custom team can wear (server stores the index).
export const KIT_PRESETS: { name: string; kit: Kit }[] = [
  { name: "Crimson", kit: { jersey: "#d23a2a", shorts: "#ffffff", sock: "#d23a2a", accent: "#ffffff" } },
  { name: "Royal", kit: { jersey: "#2f6fd6", shorts: "#ffffff", sock: "#2f6fd6", accent: "#ffffff" } },
  { name: "Emerald", kit: { jersey: "#1f9d55", shorts: "#ffffff", sock: "#1f9d55", accent: "#f7d116" } },
  { name: "Gold", kit: { jersey: "#f4b400", shorts: "#1a1a1a", sock: "#f4b400", accent: "#1a1a1a" } },
  { name: "Violet", kit: { jersey: "#7a4fd0", shorts: "#ffffff", sock: "#7a4fd0", accent: "#f7d116" } },
  { name: "Sky", kit: { jersey: "#3ab0d6", shorts: "#0a2a5e", sock: "#3ab0d6", accent: "#ffffff" } },
  { name: "Coral", kit: { jersey: "#f0633a", shorts: "#1a1a1a", sock: "#f0633a", accent: "#ffffff" } },
  { name: "Midnight", kit: { jersey: "#1a2740", shorts: "#1a2740", sock: "#c8102e", accent: "#c8102e" } },
  { name: "Mint", kit: { jersey: "#2fd0a0", shorts: "#0c3b2a", sock: "#2fd0a0", accent: "#0c3b2a" } },
  { name: "Rose", kit: { jersey: "#e26aa0", shorts: "#ffffff", sock: "#e26aa0", accent: "#ffffff" } },
  { name: "Slate", kit: { jersey: "#5a6470", shorts: "#1a1a1a", sock: "#f4b400", accent: "#f4b400" } },
  { name: "Pumpkin", kit: { jersey: "#ec7a1e", shorts: "#1a1a1a", sock: "#ffffff", accent: "#1a1a1a" } },
];

export function customKit(i: number): Kit {
  return (KIT_PRESETS[((i % KIT_PRESETS.length) + KIT_PRESETS.length) % KIT_PRESETS.length] ?? KIT_PRESETS[0]).kit;
}

// ---- Home arena / host -----------------------------------------------------

// The generic World Cup ground used when neither side hosts.
export const NEUTRAL = {
  name: "Neutral Ground",
  flag: "🏟️",
  kit: { jersey: "#1f9d55", shorts: "#0c3b2a", sock: "#f4b400", accent: "#f4b400" } as Kit,
  furs: ["#c8742e", "#e9d8a6", "#6b8f3a", "#3a6ea5", "#b04a3a"],
};

export interface HomeTheme {
  flag: string;
  name: string;
  kit: Kit;
  furs: string[]; // the host nation's 5 native fur colors (crowd palette)
  neutral: boolean;
}

// Resolve the home-arena theme from the host setting + both sides' state.
export function homeTheme(
  host: number,
  t0: number,
  c0: boolean,
  k0: number,
  a0: number[],
  t1: number,
  c1: boolean,
  k1: number,
  a1: number[],
): HomeTheme {
  if (host === 2) {
    return { flag: NEUTRAL.flag, name: NEUTRAL.name, kit: NEUTRAL.kit, furs: NEUTRAL.furs, neutral: true };
  }
  const custom = host === 0 ? c0 : c1;
  const id = host === 0 ? t0 : t1;
  const animals = host === 0 ? a0 : a1;
  const kitId = host === 0 ? k0 : k1;
  if (custom) {
    const furs = (animals.length ? animals : [0, 1, 2, 3, 4]).slice(0, 5).map((i) => animalByIndex(i).fur);
    return { flag: "🛠️", name: "Custom Arena", kit: customKit(kitId), furs, neutral: false };
  }
  const c = country(id);
  const furs = [0, 1, 2, 3, 4].map((s) => animalFor(id, s).fur);
  return { flag: c.flag, name: c.name, kit: c.kit, furs, neutral: false };
}
