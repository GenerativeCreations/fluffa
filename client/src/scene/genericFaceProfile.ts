import type { AnimalDef, Face } from "../state/countries";

export interface GenericFaceProfile {
  kind: Face;
  /** Natural facial color authored by the animal definition, independent of its kit. */
  featureColor: string;
  noseColor: string;
}

/**
 * Generic animals must expose their authored accent on the face. Bird and five-family
 * anatomy profiles bypass this helper and retain their specialized geometry.
 */
export function resolveGenericFaceProfile(def: AnimalDef): GenericFaceProfile {
  return { kind: def.face, featureColor: def.accent, noseColor: "#1a1a1a" };
}
