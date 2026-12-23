/**
 * Künstlerbild aus dem Cache `coda-enrich`, rein und ohne Netz: Grundlage für Übersicht, Suche und Listen.
 * Die Übersichten rufen nie etwas ab; sie zeigen nur, was Künstlerseite oder "Bilder laden" bereits abgelegt haben.
 */
import { normalizeArtistName } from '../utils/artists';
import type { CachedArtist, CachedSpotifyArtist } from './artistCache';
import { commonsImageUrl } from './artistLookup';
import { artistCacheKey } from './artistSources';

/** Cache-Einträge je Schlüssel (`<Quelle>:<normalisierter Name>`, siehe `artistCacheKey`). */
export type ArtistImageCache = ReadonlyMap<string, CachedArtist | CachedSpotifyArtist>;

export interface ArtistImageOptions {
  /** Spotify-Bilder verwenden (Standard ja); aus, wenn der Nutzer Spotify für Künstlerinfos abgeschaltet hat. */
  spotify?: boolean;
}

/**
 * Bild-URL des Künstlers aus dem Cache oder `null`. Reihenfolge wie auf der Künstlerseite: das Bild des Dienstes
 * (Spotify), sonst das Commons-Bild aus Wikidata (Wikipedia-Eintrag vor Wikidata-Eintrag). Der Name wird wie
 * überall normalisiert (Groß-/Kleinschreibung, Akzente, Leerraum); ein leerer Name hat kein Bild.
 */
export function artistImageFor(
  name: string,
  cache: ArtistImageCache,
  { spotify = true }: ArtistImageOptions = {},
): string | null {
  const normalized = normalizeArtistName(name);
  if (!normalized) {
    return null;
  }
  if (spotify) {
    const entry = cache.get(artistCacheKey('spotify', normalized));
    if (entry?.status === 'found' && 'artist' in entry && entry.artist.imageUrl) {
      return entry.artist.imageUrl;
    }
  }
  for (const source of ['wikipedia', 'wikidata'] as const) {
    const entry = cache.get(artistCacheKey(source, normalized));
    if (entry?.status === 'found' && 'info' in entry && entry.info.imageFile) {
      return commonsImageUrl(entry.info.imageFile);
    }
  }
  return null;
}
