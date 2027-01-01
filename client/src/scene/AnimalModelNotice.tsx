import { useLayoutEffect } from "react";

export type AnimalModelStatus = "procedural" | "loading" | "hero" | "fallback";
export type AnimalModelReporter = (id: number, status: AnimalModelStatus) => void;

/** Optional studio reporting happens on model mounts, never in the render loop. */
export function AnimalModelNotice({ id, status, report }: { id: number; status: AnimalModelStatus; report?: AnimalModelReporter }) {
  useLayoutEffect(() => { report?.(id, status); }, [id, status, report]);
  return null;
}
