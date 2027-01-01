import * as THREE from "three";

const STAR = (() => {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? .085 : .19, a = i * Math.PI / 5 + Math.PI / 2; shape[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
  const star = new THREE.ExtrudeGeometry(shape, { depth: .05, bevelEnabled: true, bevelSize: .02, bevelThickness: .02, bevelSegments: 1 });
  star.translate(0, 0, -.025);
  return star;
})();
const GOLD = new THREE.MeshStandardMaterial({ color: "#ffd23a", emissive: "#a86a00", emissiveIntensity: .7, roughness: .4 });
const PLACES = [0, 1, 2].map(i => { const a = i / 3 * Math.PI * 2; return { at: [Math.cos(a) * .85, i * .06, Math.sin(a) * .85] as const, turn: -a + Math.PI / 2 }; });

/** Three stars circling a flattened athlete. The rig spins and hides the group. */
export function DizzyStars() {
  return <>{PLACES.map(({ at, turn }) => <mesh key={turn} geometry={STAR} material={GOLD} position={at as unknown as [number, number, number]} rotation={[0, turn, 0]} dispose={null} />)}</>;
}
