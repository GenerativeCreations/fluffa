import { ANIMALS } from "@/state/countries";

const DEFAULT_CAST = ["capybara", "fox", "toucan", "elephant", "penguin"];

/** Explicit preview inputs must never silently substitute unrelated animals. */
export function resolveArtLabCast(params: Pick<URLSearchParams, "get" | "has">) {
  const requested = params.has("cast")
    ? params.get("cast")!.split(",").map(key => key.trim())
    : params.has("animal") ? [params.get("animal")!.trim()] : null;
  const invalid = requested?.filter(key => !Object.hasOwn(ANIMALS, key)) ?? [];
  const valid = requested?.filter(key => Object.hasOwn(ANIMALS, key)) ?? [];
  const rawCount = Number(params.get("count"));
  const count = Number.isFinite(rawCount) ? Math.min(22, Math.max(1, Math.floor(rawCount))) : 1;
  const keys = params.has("cast") ? valid.slice(0, 22)
    : requested ? valid.length ? Array.from({ length: count }, () => valid[0]) : []
    : DEFAULT_CAST;
  return { keys, requested, invalid, truncated: params.has("cast") && valid.length > 22, validCount: valid.length };
}
