import { useEffect, useMemo } from 'react';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useTidalStore } from '../tidal/useTidalStore';
import { useCodaStore } from '../store/useCodaStore';
import type { SourceFilter } from '../types/music';
import { availableSourceFilters, resolveSourceFilter } from '../utils/sourceFilters';

/**
 * Angebotene Quellen-Filter (nur hinzugefügte Quellen) und der wirksame Filter. Wird der gewählte Filter
 * nicht mehr angeboten (z. B. letzter lokaler Titel entfernt), gilt sofort "Alle" und der Store wird
 * zurückgesetzt.
 */
export function useSourceFilter(): { available: SourceFilter[]; effective: SourceFilter } {
  const tracks = useCodaStore((s) => s.tracks);
  const selected = useCodaStore((s) => s.sourceFilter);
  const setSourceFilter = useCodaStore((s) => s.setSourceFilter);
  const spotifyConnected = useSpotifyStore((s) => s.connected);
  const tidalConnected = useTidalStore((s) => s.connected);

  const available = useMemo(
    () => availableSourceFilters(tracks, { spotify: spotifyConnected, tidal: tidalConnected }),
    [tracks, spotifyConnected, tidalConnected],
  );
  const effective = resolveSourceFilter(selected, available);

  useEffect(() => {
    if (effective !== selected) {
      setSourceFilter(effective);
    }
  }, [effective, selected, setSourceFilter]);

  return { available, effective };
}
