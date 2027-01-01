import { useSyncExternalStore } from "react";
import { getQuality, subscribeQuality, type Quality } from "@/state/quality";

export function useQuality(): Quality {
  return useSyncExternalStore(subscribeQuality, getQuality, () => "high" as Quality);
}
