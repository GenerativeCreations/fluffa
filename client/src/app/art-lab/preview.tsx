'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls } from '@react-three/drei';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { Animal } from '@/scene/Animal';
import type { AnimalModelReporter, AnimalModelStatus } from '@/scene/AnimalModelNotice';
import { resolveArtLabCast } from '@/scene/artLabCast';
import { ANIMALS, ANIMAL_KEYS, COUNTRIES, kitFor } from '@/state/countries';
import { noteServerClock, pushSnapshot } from '@/state/worldBuffer';
import { RenderMetrics } from '@/scene/stadium/RenderMetrics';

const ACTIONS = ['idle', 'running', 'celebrate', 'angry', 'slide', 'down', 'kick', 'header'] as const;
type Action = typeof ACTIONS[number];

function castPosition(i: number, count: number, yaw: number, grid: boolean) {
  const columns = grid ? 3 : count > 5 ? 6 : count;
  const rows = Math.ceil(count / columns);
  const horizontal = (i % columns - (columns - 1) / 2) * (grid ? 4 : 3.4);
  const depth = (Math.floor(i / columns) - (rows - 1) / 2) * (grid ? 7 : 3.4);
  return grid ? [Math.cos(yaw) * horizontal + Math.sin(yaw) * depth, -Math.sin(yaw) * horizontal + Math.cos(yaw) * depth] : [horizontal, depth];
}

function Cast({ keys, action, model, compareKits, country, yaw, grid, showNames, contactAtMs, previewAgeMs, motionMs, appendagesOnly, ballTarget, onModelStatus }: { keys: string[]; action: Action; model: 'procedural' | 'hero'; compareKits: boolean; country: number; yaw: number; grid: boolean; showNames: boolean; contactAtMs: number; previewAgeMs?: number; motionMs?: number; appendagesOnly: boolean; ballTarget?: [number, number]; onModelStatus: AnimalModelReporter }) {
  useFrame(() => {
    const now = Date.now();
    noteServerClock(now);
    keys.forEach((_, i) => {
      const [x, z] = castPosition(i, keys.length, yaw, grid);
      pushSnapshot(`p:${1000+i}`, { t: now - 100, x: x + (action === 'running' && motionMs == null ? Math.sin(now / 180) * .35 : 0), z, facing: Math.PI / 2 });
    });
    pushSnapshot('ball', { t: now - 100, x: ballTarget?.[0] ?? (previewAgeMs == null && motionMs == null ? Math.sin(now / 2000) * 5 : 0), z: ballTarget?.[1] ?? 8, facing: 0 });
  }, -2);
  return keys.map((key, i) => {
    const [x, z] = castPosition(i, keys.length, yaw, grid);
    return <group key={`${key}-${i}`}>
      <Animal id={1000+i} def={ANIMALS[key]} kit={kitFor(compareKits ? i % 2 : country)} isMe={false} chat={false} emote={action === 'celebrate' ? 3 : action === 'angry' ? 4 : 0} num={i+1} model={model} onModelStatus={onModelStatus} slideUntilMs={action === 'slide' ? Number.MAX_SAFE_INTEGER : 0} downedUntilMs={action === 'down' ? Number.MAX_SAFE_INTEGER : 0} actionKind={action === 'kick' || action === 'header' ? action : undefined} actionContactAtMs={contactAtMs} actionPreviewAgeMs={previewAgeMs} animationPreviewTimeMs={motionMs} animationPreviewSpeed={action === 'running' ? 6 : 0} animationPreviewAppendagesOnly={appendagesOnly} />
      {grid && showNames && <Html position={[x, -.28, z]} center style={{ whiteSpace: 'nowrap', pointerEvents: 'none' }}><span className="rounded bg-[#e7ece2]/90 px-2 py-1 text-xs font-semibold">{ANIMALS[key].name}</span></Html>}
    </group>;
  });
}

export default function ArtLab() {
  const params = useSearchParams();
  const cast = useMemo(() => resolveArtLabCast(params), [params]);
  const requested = params.get('animal');
  const requestedKeys = params.has('cast') ? cast.requested : null;
  const invalidKeys = cast.invalid;
  const listed = params.has('cast') ? cast.keys : null;
  const initialKeys = cast.keys;
  const [selection, setSelection] = useState<string[] | null>(null);
  const keys = selection ?? initialKeys;
  const hero = params.get('model') === 'hero';
  const [modelStatuses, setModelStatuses] = useState<Record<string, AnimalModelStatus>>({});
  const reportModelStatus = useCallback<AnimalModelReporter>((id, status) => {
    const key = `${keys[id - 1000]}:${id}`;
    setModelStatuses(previous => previous[key] === status ? previous : { ...previous, [key]: status });
  }, [keys]);
  const actualModels: (AnimalModelStatus | 'pending')[] = keys.map((key, i) => modelStatuses[`${key}:${1000+i}`] ?? 'pending');
  const initialAction = params.get('action');
  const [action, setAction] = useState<Action>(ACTIONS.includes(initialAction as Action) ? initialAction as Action : 'idle');
  const requestedPoseMs = Number(params.get('poseMs'));
  const [poseMs, setPoseMs] = useState(Number.isFinite(requestedPoseMs) ? Math.min(330, Math.max(-90, requestedPoseMs)) : 0);
  const [frozen, setFrozen] = useState(true);
  const [contactAtMs, setContactAtMs] = useState(0);
  const contactAction = action === 'kick' || action === 'header';
  const requestedMotionMs = Number(params.get('motionMs'));
  const [motionMs, setMotionMs] = useState(Number.isFinite(requestedMotionMs) ? Math.min(10000, Math.max(0, requestedMotionMs)) : 0);
  const [freezeMotion, setFreezeMotion] = useState(params.has('motionMs'));
  const [appendagesOnly, setAppendagesOnly] = useState(params.get('appendagesOnly') === '1');
  const [showBall, setShowBall] = useState(params.get('showBall') === '1' || params.has('ballX') || params.has('ballZ'));
  const requestedBallX = Number(params.get('ballX'));
  const requestedBallZ = params.has('ballZ') ? Number(params.get('ballZ')) : 3;
  const [ballX, setBallX] = useState(Number.isFinite(requestedBallX) ? Math.min(12, Math.max(-12, requestedBallX)) : 0);
  const [ballZ, setBallZ] = useState(Number.isFinite(requestedBallZ) ? Math.min(12, Math.max(-12, requestedBallZ)) : 3);
  const [country, setCountry] = useState(Math.min(COUNTRIES.length - 1, Math.max(0, Number(params.get('country')) || 0)));
  const yaw = (Number(params.get('yaw')) || 0) * Math.PI / 180;
  const close = keys.length === 1;
  const grid = keys.length > 1 && keys.length <= 9 && !!listed?.length;
  const [showNames, setShowNames] = useState(true);
  const numberOfPages = Math.ceil(ANIMAL_KEYS.length / 9);
  const [castPage, setCastPage] = useState(0);
  function browsePage(page: number) {
    const next = (page + numberOfPages) % numberOfPages;
    setCastPage(next);
    // Navigation carries the exact roster keys so a view can be shared and reproduced.
    window.location.href = `/art-lab?cast=${ANIMAL_KEYS.slice(next * 9, next * 9 + 9).join(',')}&country=${country}&yaw=${yaw * 180 / Math.PI}&page=${next}`;
  }
  const requestedPage = Number(params.get('page'));
  const validPage = params.has('page') && Number.isInteger(requestedPage) && requestedPage >= 0 && requestedPage < numberOfPages;
  const currentPage = validPage ? requestedPage : castPage;
  const atlasPage = selection == null && validPage && requestedKeys?.join(',') === ANIMAL_KEYS.slice(currentPage * 9, currentPage * 9 + 9).join(',');
  const title = close ? ANIMALS[keys[0]].name : atlasPage ? `Full cast · ${currentPage + 1}/${numberOfPages}` : requestedKeys ? `Cast · ${keys.length} animals` : !requested && keys.length === 5 ? 'The starting five' : `${keys.length} players`;
  return <main className="h-dvh bg-[#e7ece2] text-[#1c3329]" data-animal-keys={keys.join(',')} data-requested-animal-keys={cast.requested?.join(',')} data-invalid-animal-keys={invalidKeys.join(',')} data-invalid-animal-count={invalidKeys.length} data-requested-model={hero ? 'hero' : 'procedural'} data-actual-models={actualModels.join(',')} data-action={action} data-country={country} data-pose-ms={contactAction && frozen ? poseMs : undefined} data-motion-ms={freezeMotion ? motionMs : undefined} data-preview-speed={freezeMotion ? action === 'running' ? 6 : 0 : undefined} data-appendages-only={freezeMotion && appendagesOnly} data-ball-target={showBall ? `${ballX},${ballZ}` : undefined}>
    <header className="absolute inset-x-6 top-4 z-10 flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-xs tracking-[.3em]">FLUFFA · CHARACTER STUDIO</p>
        <h1 className="mt-1 text-xl font-black">{title}</h1>
        <p className="text-xs">{hero ? 'Hero requested for capybara' : 'Plush game models'} · drag to orbit</p>
        {hero && <p className="text-xs" role="status">{actualModels.filter(model => model === 'hero').length} Blender hero loaded · {actualModels.filter(model => model === 'procedural').length} procedural · {actualModels.filter(model => model === 'fallback').length} asset fallback · {actualModels.filter(model => model === 'pending' || model === 'loading').length} loading</p>}
        {invalidKeys.length > 0 && <p role="alert" className="mt-2 max-w-xl rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">Unknown animal keys: {invalidKeys.map(key => key || '(empty key)').join(', ')}. These animals are not shown; correct the cast URL before accepting this capture.</p>}
        {cast.truncated && <p role="alert" className="mt-2 max-w-xl rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">This preview shows the first 22 of {cast.validCount} valid requested animals.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Animal" className="max-w-44 rounded-lg bg-white/90 p-2 text-sm" value={close ? keys[0] : ''} onChange={event => setSelection([event.target.value])}>
          <option value="" disabled>Choose an animal</option>
          {ANIMAL_KEYS.map(key => <option key={key} value={key}>{ANIMALS[key].name}</option>)}
        </select>
        <select aria-label="National kit" className="max-w-40 rounded-lg bg-white/90 p-2 text-sm" value={country} onChange={event => setCountry(Number(event.target.value))}>
          {COUNTRIES.map((nation, id) => <option key={id} value={id}>{nation.name}</option>)}
        </select>
        <button className="rounded-lg bg-white/90 px-3 text-sm" onClick={() => browsePage(currentPage - 1)}>Previous nine</button>
        <button className="rounded-lg bg-white/90 px-3 text-sm" onClick={() => browsePage(currentPage + 1)}>Next nine</button>
      </div>
    </header>
    <details className="absolute left-6 top-32 z-10 max-w-sm rounded-xl bg-white/95 p-3 text-xs">
      <summary className="cursor-pointer font-semibold">Animation inspection</summary>
      <div className="mt-3 grid gap-3">
        <label className="flex items-center gap-2"><input type="checkbox" checked={freezeMotion} onChange={event => setFreezeMotion(event.target.checked)} /> Freeze animation time</label>
        {freezeMotion && <>
          <label className="flex items-center gap-2"><input aria-label="Animation time in milliseconds" type="range" min={0} max={10000} step={5} value={motionMs} onChange={event => setMotionMs(Number(event.target.value))} /><output>{motionMs} ms</output></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={appendagesOnly} onChange={event => setAppendagesOnly(event.target.checked)} /> Scrub ears and tail only; hold body still</label>
          <p>Uses the game animation at {action === 'running' ? 'running speed 6' : 'speed 0'}. Contact age stays on its separate slider.</p>
        </>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={showBall} onChange={event => setShowBall(event.target.checked)} /> Show fixed ball target</label>
        {showBall && <>
          <label className="flex items-center gap-2">Ball X<input aria-label="Ball target X" type="range" min={-12} max={12} step={.5} value={ballX} onChange={event => setBallX(Number(event.target.value))} /><output>{ballX}</output></label>
          <label className="flex items-center gap-2">Ball Z<input aria-label="Ball target Z" type="range" min={-12} max={12} step={.5} value={ballZ} onChange={event => setBallZ(Number(event.target.value))} /><output>{ballZ}</output></label>
          <p>The marker identifies the same ball position the animal samples for gaze.</p>
        </>}
      </div>
    </details>
    <Canvas key={`${keys.join(',')}:${yaw}`} orthographic camera={{ position: [Math.sin(yaw) * 26, grid ? 18 : 15.6, Math.cos(yaw) * 26], zoom: close ? 115 : grid ? 70 : keys.length > 5 ? 35 : 65, near: .1, far: 150 }}>
      <RenderMetrics />
      <color attach="background" args={['#e7ece2']} />
      <hemisphereLight args={['#ffffff', '#657454', 2]} />
      <directionalLight position={[-5, 10, 8]} intensity={2.6} color="#fff1d8" />
      <directionalLight position={[8, 5, -6]} intensity={1} color="#d8e6ff" />
      <Cast keys={keys} action={action} model={hero ? 'hero' : 'procedural'} compareKits={params.get('compareKits') === '1'} country={country} yaw={yaw} grid={grid} showNames={showNames} contactAtMs={contactAtMs} previewAgeMs={contactAction && frozen ? poseMs : undefined} motionMs={freezeMotion ? motionMs : undefined} appendagesOnly={appendagesOnly} ballTarget={showBall ? [ballX, ballZ] : undefined} onModelStatus={reportModelStatus} />
      {showBall && <Html position={[ballX, .6, ballZ]} center style={{ pointerEvents: 'none' }}><span className="flex flex-col items-center whitespace-nowrap rounded-lg bg-white/90 px-2 py-1"><span aria-hidden="true" className="text-2xl">⚽</span><span className="text-xs">Ball target</span></span></Html>}
      <ContactShadows position={[0, -.015, 0]} opacity={.32} scale={40} blur={2.8} far={5} resolution={512} />
      <OrbitControls target={[0, 1.5, 0]} enablePan={false} minZoom={25} maxZoom={180} />
    </Canvas>
    <footer className="absolute inset-x-6 bottom-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>{keys.length === 1 ? `${ANIMALS[keys[0]].name} · ${ANIMAL_KEYS.indexOf(keys[0]) + 1}/${ANIMAL_KEYS.length}` : `${keys.length} of ${ANIMAL_KEYS.length} animals`}</span>
      <div className="flex flex-wrap items-center gap-2">
        {grid && <label><input type="checkbox" checked={showNames} onChange={event => setShowNames(event.target.checked)} /> Names</label>}
        <select aria-label="Action pose" className="rounded-lg bg-white/90 p-2" value={action} onChange={event => { setAction(event.target.value as Action); setFrozen(true); }}>{ACTIONS.map(value => <option key={value} value={value}>{value}</option>)}</select>
        {contactAction && <>
          <label className="flex items-center gap-1"><input type="checkbox" checked={frozen} onChange={event => { setFrozen(event.target.checked); if (!event.target.checked) setContactAtMs(Date.now()); }} /> Freeze pose</label>
          {frozen && <label className="flex items-center gap-2"><input aria-label="Milliseconds from contact" type="range" min={-90} max={330} step={5} value={poseMs} onChange={event => setPoseMs(Number(event.target.value))} /><output className="w-24">{poseMs === 0 ? 'Contact · 0 ms' : `${poseMs} ms`}</output></label>}
          <button className="rounded-lg bg-white/90 px-3 py-2" onClick={() => { setFrozen(false); setContactAtMs(Date.now()); }}>Replay contact</button>
        </>}
        <button className="rounded-full bg-[#214f39] px-5 py-2 text-white" onClick={() => setAction(action === 'running' ? 'idle' : 'running')}>{action === 'running' ? 'Show idle' : 'Show running'}</button>
      </div>
    </footer>
  </main>;
}
