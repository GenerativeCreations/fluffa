import type { AnimalDef } from "../state/countries";

export type HeadDetail = "ivory-tusks" | "gold-trim" | "eagle-crest" | "rhino-horn"
  | "young-antlers" | "owl-discs" | "condor-ruff" | "goose-chinstrap" | "robin-face" | "dark-mane" | "crane-cap" | "tern-cap" | "tero-crest" | "scale-cap" | "hedgehog-quills" | "long-quills" | "echidna-quills";
export type BodyDetail = "barrel" | "shell" | "hump" | "quills" | "short-quills" | "echidna-spines" | "scales";
export interface SpeciesIdentity {
  scale?: number;
  eyes?: readonly [string, string];
  head?: HeadDetail;
  body?: BodyDetail;
  tail?: "streamers";
}

// Appearance follows the stable animal definition in national and custom squads.
// It never derives from country, shirt color, roster position or mutable player ID.
const DETAILS: Readonly<Record<string, SpeciesIdentity>> = {
  "Van Cat": { eyes: ["#619ed3", "#d6a23c"] },
  // Some Dalmatians, paint horses and pale alpacas really do turn up with one blue eye.
  "Dalmatian": { eyes: ["#3a86c8", "#743f20"] },
  "Alpaca": { eyes: ["#3a86c8", "#94702c"] },
  "St. Bernard": { body: "barrel" },
  "Ivory Elephant": { head: "ivory-tusks" },
  "White Elephant": { head: "gold-trim" },
  "White Eagle": { head: "eagle-crest" },
  "Doctor Bird": { tail: "streamers" },
  "Turtle": { body: "shell" },
  "Galapagos Tortoise": { body: "shell" },
  "Rhino": { head: "rhino-horn" },
  "Camel": { body: "hump" },
  "Porcupine": { head: "long-quills", body: "quills" },
  "Hedgehog": { head: "hedgehog-quills", body: "short-quills" },
  "Echidna": { head: "echidna-quills", body: "echidna-spines" },
  "Pangolin": { head: "scale-cap", body: "scales" },
  "Armadillo": { body: "scales" },
  "Goliath Frog": { scale: 1.18 },
  "Deer": { head: "young-antlers" },
  "Sika Deer": { head: "young-antlers" },
  "Huemul": { head: "young-antlers" },
  "Owl": { head: "owl-discs" },
  "Athena's Owl": { head: "owl-discs" },
  "Condor": { head: "condor-ruff" },
  "Goose": { head: "goose-chinstrap" },
  "Robin": { head: "robin-face" },
  "Arctic Tern": { head: "tern-cap" },
  "Tero": { head: "tero-crest" },
  "Crane": { head: "crane-cap" },
  "Zebra": { head: "dark-mane" },
  "Mustang": { head: "dark-mane", eyes: ["#743f20", "#3a86c8"] },
  "Pony": { head: "dark-mane" },
  "Donkey": { head: "dark-mane" },
  "Onager": { head: "dark-mane" },
};
const NO_DETAILS: SpeciesIdentity = {};

export function speciesIdentity(def: AnimalDef): SpeciesIdentity {
  return Object.hasOwn(DETAILS, def.name) ? DETAILS[def.name] : NO_DETAILS;
}

/** Topology changes must re-register the procedural batch even when the base family is unchanged. */
export function identityTopology(identity: SpeciesIdentity): string {
  return `${identity.eyes ? "iris" : "plain"}:${identity.head ?? ""}:${identity.body ?? ""}:${identity.tail ?? ""}`;
}
