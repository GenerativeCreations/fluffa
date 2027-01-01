import * as THREE from "three";

const CONE = new THREE.ConeGeometry(1, 1, 14), BALL = new THREE.SphereGeometry(1, 14, 9);
const DARK = new THREE.MeshStandardMaterial({ color: "#3c1219", roughness: .95 }), TONGUE = new THREE.MeshStandardMaterial({ color: "#f0717d", roughness: .6 });
const bills = new Map<string, THREE.MeshStandardMaterial>();
function billMaterial(color: string) {
  let value = bills.get(color);
  if (!value) bills.set(color, value = new THREE.MeshStandardMaterial({ color, roughness: .7 }));
  return value;
}

/** Dropped lower bill with a tongue. The rig grows it from nothing, like the furry jaws, when its bird cheers. */
export function BeakCheer({ color, at = [.44, -.12, 0], length = .3, width = .13, flat = false }: { color: string; at?: [number, number, number]; length?: number; width?: number; flat?: boolean }) {
  return <group name="cheer-mouth" position={at} scale={.001}>
    <mesh geometry={flat ? BALL : CONE} material={billMaterial(color)} dispose={null}
      position={[length * .42, -.105 - length * .1, 0]} rotation={[0, 0, flat ? -.4 : -Math.PI / 2 - .42]} scale={flat ? [length * .62, .035, width] : [.075, length, width]} />
    <mesh geometry={BALL} material={DARK} dispose={null} position={[length * .16, -.05, 0]} rotation={[0, 0, -.24]} scale={[length * .44, .046, width * .66]} />
    <mesh geometry={BALL} material={TONGUE} dispose={null} position={[length * .4, -.088, 0]} rotation={[0, 0, -.42]} scale={[length * .34, .018, width * .42]} />
  </group>;
}
