import { useId } from "react";
import type { Kit } from "@/state/countries";
import { crestArt, FLAG_BOX } from "../crestArt";

/** Team badge: the nation's flag on a shield, or a paw in kit colours for a custom club. */
export function Crest({ kit, size = 28 }: { kit: Kit; size?: number }) {
  const clip = useId(), art = crestArt(kit);
  return <svg aria-hidden="true" width={size} height={size * 1.15} viewBox="-1 -1 42 48" className="shrink-0">
    <clipPath id={clip}><path d={art.shield} /></clipPath>
    <g clipPath={`url(#${clip})`}>
      <rect width="40" height="46" fill={kit.jersey} />
      {art.flag ? <image href={art.flag} x={FLAG_BOX.x} y={FLAG_BOX.y} width={FLAG_BOX.size} height={FLAG_BOX.size} /> : <>
        <path d={art.second} fill={kit.shorts} />
        <path d={art.third} fill={kit.accent} />
      </>}
    </g>
    <path d={art.shield} fill="none" stroke="#141b2b" strokeWidth="4.6" strokeLinejoin="round" />
    <path d={art.shield} fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
    {!art.flag && <g strokeLinejoin="round" strokeLinecap="round" stroke="#141b2b">
      <path d={art.emblem} strokeWidth="3.4" fill="none" />
      <path d={art.emblem} fill="#fff" stroke="none" />
    </g>}
  </svg>;
}
