import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PlushProfile } from "./plushProfiles";

type Scale = readonly [length: number, height: number, width: number];
type Lobe = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number, pitch?: number, roll?: number];
export interface SkullForm {
  /** Stretches the whole head, features included. */
  scale: Scale;
  /** Soft volumes sewn onto the shared skull; lobes off the centre line are mirrored. */
  lobes: readonly Lobe[];
  /** Pale cheeks, as on foxes. */
  pale?: boolean;
}

const PLAIN: SkullForm = { scale: [1, 1, 1], lobes: [] };
const CHEEKS: Lobe = [.1, -.2, .33, .27, .21, .2], CHUBBY: Lobe = [.12, -.2, .34, .29, .24, .23];
const BRIDGE: Lobe = [.33, .0, 0, .27, .15, .145, -.42], LONG_BRIDGE: Lobe = [.32, .04, 0, .33, .2, .16, -.5];
const JAW: Lobe = [.06, -.3, .15, .33, .17, .17], CROWN: Lobe = [-.08, .34, 0, .32, .2, .27];

const FORMS = {
  feline: { scale: [.98, .95, 1.08], lobes: [CHEEKS] },
  ruffed: { scale: [.98, .98, 1.06], lobes: [[.02, -.24, .38, .22, .27, .15, 0, .5], CHEEKS] },
  fox: { scale: [1.02, .92, 1.1], lobes: [[.02, -.16, .4, .24, .17, .2, 0, -.35], BRIDGE], pale: true },
  wolf: { scale: [1.06, .98, 1], lobes: [[-.02, -.17, .38, .22, .24, .15, 0, .3], BRIDGE] },
  hound: { scale: [1.1, .98, .86], lobes: [BRIDGE, [-.1, .3, 0, .27, .18, .24]] },
  mastiff: { scale: [.98, .96, 1.16], lobes: [[.22, -.24, .27, .2, .22, .15], [-.02, .3, .17, .24, .15, .18]] },
  bear: { scale: [1, .98, 1.12], lobes: [CHUBBY, [-.08, .27, 0, .3, .2, .34]] },
  weasel: { scale: [1.1, .86, .98], lobes: [CHEEKS, BRIDGE] },
  chipmunk: { scale: [.96, 1, 1.06], lobes: [[.16, -.22, .33, .27, .23, .25]] },
  hare: { scale: [1, 1.1, .88], lobes: [CHEEKS, BRIDGE] },
  horse: { scale: [1.06, 1.12, .82], lobes: [LONG_BRIDGE, JAW] },
  deer: { scale: [1.04, 1.06, .84], lobes: [LONG_BRIDGE] },
  ox: { scale: [1.04, .98, 1.12], lobes: [LONG_BRIDGE, [-.02, .28, 0, .28, .2, .42]] },
  ape: { scale: [.98, 1.1, 1.04], lobes: [CROWN] },
} satisfies Record<string, SkullForm>;
type FormName = keyof typeof FORMS;

const NAMED: Record<string, FormName> = {
  Lynx: "ruffed", "Iberian Lynx": "ruffed", "Bengal Tiger": "ruffed", Tiger: "ruffed",
  Bulldog: "mastiff", "St. Bernard": "mastiff", Kangal: "mastiff",
  Saluki: "hound", Wolfhound: "hound", Dachshund: "hound", Dalmatian: "hound", Xolo: "hound", "Maned Wolf": "hound",
  Shiba: "wolf", Corgi: "fox",
  Hare: "hare", Jerboa: "hare", Mara: "hare", Kangaroo: "hare",
  Bull: "ox", Cow: "ox", Bison: "ox", Yak: "ox", "Musk Ox": "ox", Buffalo: "ox", "Water Buffalo": "ox",
  Gorilla: "ape", Orangutan: "ape", Chimpanzee: "ape",
  Wolverine: "weasel",
};
const FAMILY: Partial<Record<string, FormName>> = {
  feline: "feline", fox: "fox", canine: "wolf", dog: "hound", bear: "bear", "small-carnivore": "weasel", rodent: "chipmunk",
  equine: "horse", ungulate: "deer", "woolly-ungulate": "horse",
};
/** Horns, tusks and full masks are fitted to the plain skull. */
const FITTED = new Set(["Rhino", "Panda"]);

export function skullForm(name: string, profile: PlushProfile): SkullForm & { key: string } {
  const key = profile.headShape !== "rounded" ? undefined : FITTED.has(name) ? undefined : NAMED[name] ?? FAMILY[profile.family];
  return key ? { ...FORMS[key] as SkullForm, key } : { ...PLAIN, key: "plain" };
}

const cache = new Map<string, THREE.BufferGeometry>();
/** Module-lifetime geometry, shared by every athlete with this skull. */
export function skullGeometry({ key, lobes }: ReturnType<typeof skullForm>) {
  let geometry = cache.get(key);
  if (!geometry && lobes.length) {
    const pieces = lobes.flatMap(([x, y, z, rx, ry, rz, pitch = 0, roll = 0]) => (z ? [1, -1] : [1]).map(side => {
      const piece = new THREE.SphereGeometry(1, 16, 12).scale(rx, ry, rz).rotateZ(pitch).rotateX(roll * side).translate(x, y, z * side);
      piece.deleteAttribute("uv");
      piece.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(piece.getAttribute("position").count * 3).fill(1), 3));
      return piece;
    }));
    geometry = mergeGeometries(pieces, false)!;
    pieces.forEach(piece => piece.dispose());
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    cache.set(key, geometry);
  }
  return geometry;
}
