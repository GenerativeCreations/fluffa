import { useMemo } from 'react';
import { useGameStore } from '../state/gameStore';
import { pitchGeometry } from '../state/pitchGeometry';
export function usePitchGeometry() {
  const size = useGameStore(s => s.teamSize);
  const version = useGameStore(s => s.geometryVersion);
  return useMemo(() => pitchGeometry(size,version), [size,version]);
}
