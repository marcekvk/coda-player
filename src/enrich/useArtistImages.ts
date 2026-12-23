import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { normalizeArtistName } from '../utils/artists';
import { readAllCachedArtistImages } from './artistCache';
import type { ArtistInfo } from './artistCache';
import { artistImageFor } from './artistImage';
import type { ArtistImageCache } from './artistImage';
import { artistCacheKey } from './artistSources';

/**
 * Gemeinsamer Bild-Index aller Künstlernamen (ein Lesevorgang aus `coda-enrich`, geteilt von Übersicht, Suche
 * und Künstlerseite). Rendern liest nur diesen Index; Netzabrufe laufen allein über die Künstlerseite
 * (`useArtistInfo`) und "Bilder laden" und tragen ihr Ergebnis hier ein (`rememberArtistInfo`).
 */
let current: ArtistImageCache = new Map();
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

const publish = (next: ArtistImageCache) => {
  current = next;
  listeners.forEach((listener) => listener());
};

/** Liest den Index neu aus dem Cache und führt ihn mit bereits gemerkten Einträgen zusammen. */
export function refreshArtistImages(): Promise<void> {
  pending ??= readAllCachedArtistImages()
    .then((loaded) => {
      if (loaded.size > 0) {
        publish(new Map([...current, ...loaded]));
      }
    })
    .catch(() => undefined)
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Merkt die Bilder eines frisch abgerufenen Künstlers, ohne den Cache neu zu lesen. */
export function rememberArtistInfo(name: string, info: ArtistInfo): void {
  const normalized = normalizeArtistName(name);
  if (!normalized) {
    return;
  }
  const next = new Map(current);
  const fetchedAt = Date.now();
  let changed = false;
  if (info.imageFile) {
    next.set(artistCacheKey('wikipedia', normalized), {
      status: 'found',
      fetchedAt,
      info: { mbid: info.mbid, name: info.name, imageFile: info.imageFile },
    });
    changed = true;
  }
  if (info.spotify?.imageUrl) {
    next.set(artistCacheKey('spotify', normalized), {
      status: 'found',
      fetchedAt,
      artist: { id: info.spotify.id, name: info.spotify.name, genres: [], imageUrl: info.spotify.imageUrl },
    });
    changed = true;
  }
  if (changed) {
    publish(next);
  }
}

/** "Spotify vergessen": nimmt die Spotify-Bilder auch aus dem Index im Speicher (sonst blieben sie bis zum Neustart sichtbar). */
export function forgetSpotifyArtistImages(): void {
  publish(new Map([...current].filter(([key]) => !key.startsWith('spotify:'))));
}

/** Setzt den Index zurück (für Tests). */
export function resetArtistImages(): void {
  pending = null;
  publish(new Map());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Bild je Künstlername für Kacheln, Listen und Suche: eigenes Bild (Künstlerseite, "Info bearbeiten") vor dem
 * gecachten Bild; `null` = Platzhalter mit Initialen. Liest beim Einhängen den Cache einmal (kein Netz). Sind
 * die Künstlerinfos im Profil abgeschaltet, zeigt es nur eigene Bilder; ohne Spotify-Freigabe keine Spotify-Bilder.
 */
export function useArtistImageLookup(): (name: string) => string | null {
  const cache = useSyncExternalStore(subscribe, () => current);
  const edits = useCodaStore((s) => s.artistEdits);
  const infoEnabled = useProfileStore((s) => s.artistInfo);
  const allowSpotify = useProfileStore((s) => s.artistInfoSpotify);

  useEffect(() => {
    if (infoEnabled) {
      void refreshArtistImages();
    }
  }, [infoEnabled]);

  return useCallback(
    (name: string) => {
      const own = edits[normalizeArtistName(name)]?.imageUrl;
      if (own) {
        return own;
      }
      return infoEnabled ? artistImageFor(name, cache, { spotify: allowSpotify }) : null;
    },
    [cache, edits, infoEnabled, allowSpotify],
  );
}
