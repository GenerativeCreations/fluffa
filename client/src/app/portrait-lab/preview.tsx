'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import * as THREE from 'three';
import { Animal } from '@/scene/Animal';
import { furView } from '@/scene/fur';
import { ANIMALS, ANIMAL_KEYS, kitFor } from '@/state/countries';
import { pushSnapshot } from '@/state/worldBuffer';

const SPACING = 8;
declare global { interface Window { /** Head centre and size of each sitter, in page pixels, read by the capture script. */ __portraits?: { key: string; x: number; y: number; unit: number }[] } }

function Sitters({ keys, shirt, turn, spacing }: { keys: string[]; shirt: string; turn: number; spacing: number }) {
  const { scene, camera, size } = useThree();
  const kit = useMemo(() => ({ ...kitFor(0), jersey: shirt, shorts: shirt, accent: shirt, sock: shirt }), [shirt]);
  useFrame(() => {
    furView.distance = 0;
    keys.forEach((_, i) => pushSnapshot(`sit:${i}`, { t: Date.now(), x: (i - (keys.length - 1) / 2) * spacing, z: 0, facing: Math.PI / 2 - .32 + turn }));
    const heads: THREE.Object3D[] = [];
    scene.traverse(object => {
      if (object.name === 'athlete-head') heads.push(object);
      if (object.name === 'shirt-crest') object.visible = false;
    });
    window.__portraits = heads.map(head => {
      const at = head.getWorldPosition(new THREE.Vector3()), across = at.clone(), scale = head.getWorldScale(new THREE.Vector3()).y;
      const index = Math.round(at.x / spacing + (keys.length - 1) / 2);
      at.project(camera); across.x += scale; across.project(camera);
      return { key: keys[index], x: (at.x + 1) / 2 * size.width, y: (1 - at.y) / 2 * size.height, unit: (across.x - at.x) / 2 * size.width };
    });
  }, 1);
  useFrame(({ gl }) => gl.render(scene, camera), 2);
  return keys.map((key, i) => <Animal key={key} id={9000} entity={`sit:${i}`} def={ANIMALS[key]} kit={kit} isMe={false} hideLabels posed animationPreviewTimeMs={1000} />);
}

/** Development-only photo booth behind the squad portraits. `?from=0&count=8&shirt=ffffff`, or `?keys=deer,stork` for a chosen few.
 * For a closer look: `&zoom=60&spacing=5&turn=90`, turn in degrees, 180 for the back. */
export default function PortraitLab() {
  const params = useSearchParams();
  const from = Number(params.get('from')) || 0, count = Number(params.get('count')) || 8;
  const chosen = params.get('keys');
  const keys = useMemo(() => chosen ? chosen.split(',').filter(key => Object.hasOwn(ANIMALS, key)) : ANIMAL_KEYS.slice(from, from + count), [chosen, from, count]);
  return <main className="h-dvh w-dvw">
    <style>{'html,body,main{background:#000!important}nextjs-portal{display:none}'}</style>
    <Canvas orthographic camera={{ position: [0, 5.1, 20], zoom: Number(params.get('zoom')) || 30, near: .1, far: 60 }} dpr={3} gl={{ alpha: false, antialias: true, toneMapping: THREE.NeutralToneMapping }}
      onCreated={({ camera }) => camera.lookAt(0, 3.6, 0)}>
      {/* Shirt and backdrop share one colour: comparing a white and a black exposure cuts out the head. */}
      <color attach="background" args={[`#${params.get('shirt') ?? 'ffffff'}`]} />
      <hemisphereLight args={['#ffffff', '#8b9a86', 1.7]} />
      <directionalLight position={[-6, 9, 10]} intensity={2.5} color="#fff4e2" />
      <directionalLight position={[9, 7, -9]} intensity={2.6} color="#dcecff" />
      <Sitters turn={(Number(params.get('turn')) || 0) * Math.PI / 180} spacing={Number(params.get('spacing')) || SPACING} keys={keys} shirt={`#${params.get('shirt') ?? 'ffffff'}`} />
    </Canvas>
  </main>;
}
