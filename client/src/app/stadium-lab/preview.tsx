"use client";

import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useSearchParams, useRouter } from "next/navigation";
import { useMemo } from "react";
import { STADIUM_ARCHETYPES } from "@/state/stadiumArchetypes";
import type { LandmarkKind, StadiumArchetype } from "@/state/stadiums";
import { stadiumSpec } from "@/state/stadiums";
import { COUNTRIES } from "@/state/countries";
import { LANDMARK_KINDS } from "@/scene/stadium/landmarks";
import { RegionalStadium } from "@/scene/stadium/RegionalStadium";
import { Stadium } from "@/scene/stadium/Stadium";
import { RenderMetrics } from "@/scene/stadium/RenderMetrics";

const archetypes = Object.keys(STADIUM_ARCHETYPES) as StadiumArchetype[];

export default function StadiumLab() {
  const search = useSearchParams(), router = useRouter();
  const requested = search.get("archetype") as StadiumArchetype;
  const archetype = archetypes.includes(requested) ? requested : "jungle";
  const requestedLandmark = search.get("landmark") as LandmarkKind;
  const landmark = LANDMARK_KINDS.includes(requestedLandmark) ? requestedLandmark : undefined;
  const requestedCountry = search.get("country");
  const countryId = requestedCountry != null && /^\d+$/.test(requestedCountry) && Number(requestedCountry) < COUNTRIES.length ? Number(requestedCountry) : null;
  const spec = useMemo(() => countryId == null ? { ...STADIUM_ARCHETYPES[archetype], landmark } : stadiumSpec(countryId), [archetype, landmark, countryId]);
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(search.toString());
    if (value) next.set(key, value); else next.delete(key);
    router.replace(`/stadium-lab?${next}`, { scroll: false });
  };
  return <main className="h-dvh bg-[#e7ece2] text-[#1c3329]">
    <header className="absolute inset-x-6 top-5 z-10 flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-[#e7ece2]/90 p-4">
      <div><p className="text-xs tracking-[.3em]">FLUFFA · STADIUM STUDIO</p><h1 className="mt-1 text-2xl font-black">{countryId == null ? "Shared stadium kit" : `${COUNTRIES[countryId].name} stadium`}</h1><p className="text-sm">Drag to orbit · right-drag to pan · scroll to inspect details</p></div>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">Stadium<select aria-label="Stadium" value={countryId ?? ""} onChange={event => change("country", event.target.value)} className="ml-2 rounded-lg border border-emerald-900/20 bg-white p-2"><option value="">Shared kit</option>{COUNTRIES.map((country, id) => <option key={id} value={id}>{country.name}</option>)}</select></label>
        {countryId == null && <>
        <label className="text-sm">Architecture<select aria-label="Architecture" value={archetype} onChange={event => change("archetype", event.target.value)} className="ml-2 rounded-lg border border-emerald-900/20 bg-white p-2">{archetypes.map(key => <option key={key} value={key}>{key}</option>)}</select></label>
        <label className="text-sm">Landmark<select aria-label="Landmark" value={landmark ?? ""} onChange={event => change("landmark", event.target.value)} className="ml-2 rounded-lg border border-emerald-900/20 bg-white p-2"><option value="">None</option>{LANDMARK_KINDS.map(key => <option key={key} value={key}>{key}</option>)}</select></label>
        </>}
      </div>
    </header>
    <Canvas orthographic camera={{ position: [320, 250, 380], zoom: 1.7, near: .1, far: 2400 }}>
      <RenderMetrics />
      {countryId === 0 ? <Stadium spec={spec} away="#80a8d0" furs="#b59470|#e0caaa|#685747" /> : <RegionalStadium spec={spec} away="#80a8d0" furs="#b59470|#e0caaa|#685747" />}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .015, 0]}><planeGeometry args={[160, 100]} /><meshStandardMaterial color="#35754a" /></mesh>
      <OrbitControls target={[0, 8, -60]} minZoom={.8} maxZoom={14} maxPolarAngle={Math.PI / 2.1} />
    </Canvas>
  </main>;
}
