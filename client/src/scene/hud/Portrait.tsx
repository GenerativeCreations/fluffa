import { ANIMAL_KEYS, ANIMALS, type AnimalDef } from "@/state/countries";

const KEY_BY_NAME = new Map(ANIMAL_KEYS.map(key => [ANIMALS[key].name, key]));

export function portraitUrl(animal: Pick<AnimalDef, "name">) {
  const key = KEY_BY_NAME.get(animal.name);
  return key ? `/portraits/${key}.webp` : null;
}

/** Head shot of an athlete on its shirt colour. Rendered from the match models; see scripts/portraits. */
export function Portrait({ animal, color, size = 44, lazy = false }: { animal: Pick<AnimalDef, "name">; color: string; size?: number; lazy?: boolean }) {
  const url = portraitUrl(animal);
  return <span aria-hidden="true" className="fluffa-portrait" style={{ width: size, height: size, ["--shirt" as string]: color }}>
    {/* Decorative and already sized for its slot, so the image optimiser would add nothing. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {url && <img src={url} alt="" width={size} height={size} loading={lazy ? "lazy" : undefined} decoding="async" draggable={false} />}
  </span>;
}
