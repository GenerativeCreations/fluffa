import { COUNTRIES, type Kit } from "./countries";

/** Whose badge a shirt carries. Kept beside the kits because they are compared and stored by value. */
const owners = new WeakMap<Kit, number>(COUNTRIES.map((nation, id) => [nation.kit, id]));

/** A change strip or keeper shirt still wears its nation's badge. */
export function keepCrest(from: Kit, to: Kit): Kit {
  const owner = owners.get(from);
  if (owner != null) owners.set(to, owner);
  return to;
}

/** Country id, or -1 for custom clubs and officials. */
export const crestId = (kit: Kit) => owners.get(kit) ?? -1;
