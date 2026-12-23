import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../i18n/react';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import type { CodaSource } from '../types/music';
import type { AutoTextSource } from '../utils/artistInfo';
import { enrichArtist } from './artistEnrichment';
import type { ArtistInfo } from './artistCache';
import { artistProviderPlan, planUses } from './artistSources';
import { rememberArtistInfo } from './useArtistImages';
import type { ArtistProviderPlan } from './artistSources';

export type ArtistInfoState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'found'; info: ArtistInfo; bioUnavailable?: boolean }
  | { status: 'missing' }
  | { status: 'error' };

/**
 * Lädt die Künstlerinfos (Cache, sonst Provider-Kette: Spotify für Bild/Genres bei Spotify-Künstlern
 * mit verbundener Sitzung, Text aus der gewählten Quelle `textSource`: Wikipedia, Wikidata oder MusicBrainz;
 * `'none'` = keine Textabfrage). Ohne `name` (unbekannter Künstler) passiert nichts. Beim Verlassen, bei
 * Namens- oder Quellenwechsel wird die laufende Anfrage abgebrochen; bis das neue Ergebnis da ist, gilt
 * "lädt" (nie das Ergebnis der vorigen Quelle). `sources` sind die Quellen der Titel des Künstlers
 * (`artistSourcesOf`); `plan` gibt die Provider-Reihenfolge je Feld zurück (z. B. für die Bildauswahl).
 */
export function useArtistInfo(
  name: string | null,
  sources: readonly CodaSource[] = [],
  textSource: AutoTextSource | 'none' = 'wikipedia',
): ArtistInfoState & { retry: () => void; plan: ArtistProviderPlan } {
  const locale = useLocale();
  const spotifyConnected = useSpotifyStore((s) => s.connected);
  const infoEnabled = useProfileStore((s) => s.artistInfo);
  const allowSpotify = useProfileStore((s) => s.artistInfoSpotify);
  const sourcesKey = [...sources].sort().join(',');
  // Stabil über Renders: der Effekt hängt nur an Name, Sprache, Quellen und Verbindungsstatus.
  const stableSources = useMemo(() => (sourcesKey ? (sourcesKey.split(',') as CodaSource[]) : []), [sourcesKey]);
  // Spotify wirkt nur mit verbundener Sitzung und wenn der Nutzer die Quelle im Profil nicht abgeschaltet hat.
  const spotifyActive = spotifyConnected && allowSpotify;
  const plan = useMemo(
    () => artistProviderPlan(stableSources, { connected: spotifyActive ? ['spotify'] : [] }),
    [stableSources, spotifyActive],
  );
  // Künstlerinfos abgeschaltet (Profil): keine Abfrage, die Seite zeigt den Hinweis dazu.
  const off = !infoEnabled;
  // Ohne Textquelle und ohne Spotify gibt es nichts abzufragen.
  const idle = !name || off || (textSource === 'none' && !planUses(plan, 'spotify'));
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const requestKey = `${name ?? ''}|${locale}|${textSource}|${stableSources.join(',')}|${spotifyActive}|${attempt}`;
  const [state, setState] = useState<{ key: string; value: ArtistInfoState }>({
    key: '',
    value: { status: 'loading' },
  });

  useEffect(() => {
    if (!name || idle) {
      return;
    }
    const controller = new AbortController();
    const done = (value: ArtistInfoState) => {
      if (!controller.signal.aborted) {
        setState({ key: requestKey, value });
      }
    };
    enrichArtist(name, locale, {
      signal: controller.signal,
      sources: stableSources,
      textSource,
      allow: { spotify: allowSpotify },
    })
      .then((result) => {
        // Das Bild steht danach auch in Übersicht und Suche (ohne den Cache neu zu lesen).
        if (result.status === 'found' && !controller.signal.aborted) {
          rememberArtistInfo(name, result.info);
        }
        done(
          result.status === 'found'
            ? { status: 'found', info: result.info, ...(result.bioUnavailable ? { bioUnavailable: true } : {}) }
            : result.status === 'missing'
              ? { status: 'missing' }
              : { status: 'error' },
        );
      })
      .catch(() => done({ status: 'error' }));
    return () => controller.abort();
    // `requestKey` bündelt alle Eingaben des Abrufs.
  }, [requestKey]);

  const value: ArtistInfoState = !name || off
    ? { status: 'idle' }
    : idle
      ? { status: 'missing' }
      : state.key === requestKey
        ? state.value
        : { status: 'loading' };
  return { ...value, retry, plan };
}
