import { createContext, useContext } from "react";
import type { AnimalDef } from "../state/countries";
import { FEATHER, PELT } from "./toyShading";

/** One animal's covering and the colours that belong to it, as opposed to noses, mouths and kit. */
export interface CoatInfo { surface: number; colors: ReadonlySet<string> }
export const Coat = createContext<CoatInfo>({ surface: PELT, colors: new Set() });

/** Surface for a detail of the given colour: the animal's covering, or `otherwise` for bare parts. */
export function useCovering(color: string, otherwise: number) {
  const coat = useContext(Coat);
  return coat.colors.has(color) ? coat.surface : otherwise;
}

const known = new WeakMap<AnimalDef, CoatInfo>();
/** Stable per species, so the context never changes between renders. */
export function coatOf(def: AnimalDef, surface: number): CoatInfo {
  let info = known.get(def);
  // A bird's accent colour is its bill, which stays bare.
  if (!info) known.set(def, info = { surface, colors: new Set(surface === FEATHER ? [def.fur, def.patternColor] : [def.fur, def.accent, def.patternColor]) });
  return info;
}
