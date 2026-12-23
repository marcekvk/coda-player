/**
 * Künstler-Anreicherung. Die Provider-Kette steht in artistSources.ts (Dienst des Künstlers zuerst,
 * Wikipedia als Auffangnetz); hier läuft sie:
 *  - Text (und Bild als Rückfall): Wikipedia über MusicBrainz und Wikidata, ohne API-Schlüssel
 *    (`enrichFromWikipedia`, Schritte unten),
 *  - Bild und Genres bei Künstlern aus Spotify, nur mit verbundener Sitzung (`fetchSpotifyArtist`);
 *    Spotify liefert keine Biografie. Apple Music (hat Beschreibungen, braucht Entwickler-Token)
 *    ist noch nicht angebunden.
 * Antwortet eine Quelle nicht, gilt die nächste; es bleibt bei dem Hinweis "Infos nicht verfügbar".
 *
 * Textquelle (`textSource`, Standard Wikipedia; Wahl in Profil bzw. je Künstler, ohne API-Schlüssel, nur
 * öffentliche Daten). Jede Quelle fragt nur so weit, wie sie braucht, und hat ihren eigenen Cache-Eintrag
 * (`<Quelle>:<Name>`):
 *  - musicbrainz: 1. MusicBrainz-Suche (Treffer nur mit Score >= 90 und exaktem Namen), Text = Notiz `disambiguation`,
 *  - wikidata: 1. + 2. MusicBrainz-Lookup mit URL-Relationen -> Wikidata-Link, 3. Wikidata -> Kurzbeschreibung
 *    (`description`), Sitelinks und Bild (P18),
 *  - wikipedia: 1.-3. + 4. Wikipedia-Zusammenfassung (Sprache der App zuerst, Fallback Englisch),
 *  - none: keine Abfrage bei MusicBrainz, Wikidata oder Wikipedia (nur eigener Text; Spotify bleibt möglich).
 * Die längeren Ketten kennen die Felder der kürzeren ohnehin und legen sie mit ab (Wikipedia-Ergebnis
 * enthält Wikidata-Beschreibung und MusicBrainz-Notiz): daraus speist sich der Ersatz-Weg der Standardquelle
 * Wikipedia ohne zusätzliche Anfragen.
 * MusicBrainz läuft durch die gemeinsame Drosselung (max. 1 Anfrage/s); Wikidata/Wikipedia
 * nacheinander mit kurzem Abstand. Es werden nur Künstlernamen gesendet, keine Nutzerdaten.
 */
import { createThrottle, musicBrainzThrottle } from '../adapters/musicBrainz';
import type { Throttle } from '../adapters/musicBrainz';
import { isLoggedIn } from '../spotify/auth';
import type { CodaSource } from '../types/music';
import { normalizeArtistName } from '../utils/artists';
import type { AutoTextSource } from '../utils/artistInfo';
import { isFresh, readCachedArtist, writeCachedArtist } from './artistCache';
import type { ArtistInfo, CachedArtist } from './artistCache';
import {
  buildArtistLookupUrl,
  buildArtistSearchUrl,
  buildSummaryUrl,
  buildWikidataUrl,
  extractWikidataId,
  parseWikidataEntity,
  parseWikipediaSummary,
  pickArtistMatch,
  wikiLanguageOrder,
} from './artistLookup';
import type { MbArtistCandidate, WikiLang } from './artistLookup';
import { artistCacheKey, artistProviderPlan, planUses } from './artistSources';
import { fetchSpotifyArtist } from './spotifyArtist';
import type { SpotifyArtistDeps, SpotifyArtistResult } from './spotifyArtist';

/** Abstand zwischen Wikidata-/Wikipedia-Anfragen: moderat, ohne die Anzeige spürbar zu bremsen. */
export const WIKI_REQUEST_INTERVAL_MS = 250;

const wikiThrottle = createThrottle(WIKI_REQUEST_INTERVAL_MS);

export type ArtistEnrichment =
  | {
      status: 'found';
      info: ArtistInfo;
      fromCache: boolean;
      /** Nur Dienstdaten (Spotify) liegen vor, die Wikipedia-Abfrage ist gescheitert: Text "nicht verfügbar". */
      bioUnavailable?: boolean;
    }
  | { status: 'missing'; fromCache: boolean }
  /** Netzfehler, Limit oder unlesbare Antwort: nichts wurde zwischengespeichert. */
  | { status: 'error'; reason: 'offline' | 'busy' | 'http' | 'response' };

export interface ArtistCacheApi {
  read: (key: string) => Promise<CachedArtist | null>;
  write: (key: string, entry: CachedArtist) => Promise<void>;
}

export interface EnrichDeps {
  fetchFn?: typeof fetch;
  mbThrottle?: Throttle;
  wikiThrottle?: Throttle;
  cache?: ArtistCacheApi;
  now?: () => number;
  signal?: AbortSignal;
  /** Besteht eine Netzverbindung? Überschreibbar für Tests. */
  isOnline?: () => boolean;
  /**
   * Quellen der Titel des Künstlers (`artistSourcesOf`). Ohne Angabe wird nur Wikipedia abgefragt;
   * mit Spotify unter den Quellen (und verbundener Sitzung) kommen Bild und Genres von Spotify dazu.
   */
  sources?: readonly CodaSource[];
  /**
   * Quelle des Textes (Standard `wikipedia`). `none` = nichts bei MusicBrainz, Wikidata oder Wikipedia
   * abfragen (eigener Text oder keine Quelle gewählt).
   */
  textSource?: AutoTextSource | 'none';
  /** Besteht eine Spotify-Sitzung? Überschreibbar für Tests. */
  isSpotifyConnected?: () => boolean;
  /**
   * Welche Dienste der Nutzer erlaubt hat (Einstellungen → Künstlerinfos): `spotify: false` fragt Spotify
   * (Bild, Genres) nicht ab; ohne Angabe gilt alles erlaubt. Die Textquelle steht in `textSource`
   * (Wikipedia, Wikidata, MusicBrainz oder keine).
   */
  allow?: { spotify?: boolean };
  /** Abruf der Spotify-Künstlerdaten; überschreibbar für Tests. */
  fetchSpotify?: (name: string, deps: SpotifyArtistDeps) => Promise<SpotifyArtistResult>;
  /** Weitere Einstellungen für den Spotify-Abruf (Cache, fetch, Token) für Tests. */
  spotifyDeps?: SpotifyArtistDeps;
}

class StepError extends Error {
  constructor(readonly reason: 'offline' | 'busy' | 'http' | 'response') {
    super(reason);
  }
}

const defaultCache: ArtistCacheApi = { read: readCachedArtist, write: writeCachedArtist };

async function getJson(
  fetchFn: typeof fetch,
  url: string,
  signal: AbortSignal | undefined,
  { allowNotFound = false }: { allowNotFound?: boolean } = {},
): Promise<unknown | null> {
  if (signal?.aborted) {
    throw new DOMException('Abgebrochen', 'AbortError');
  }
  let response: Response;
  try {
    response = await fetchFn(url, { headers: { Accept: 'application/json' }, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new StepError('offline');
  }
  if (response.status === 503 || response.status === 429) {
    throw new StepError('busy');
  }
  if (allowNotFound && response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new StepError('http');
  }
  try {
    return await response.json();
  } catch {
    throw new StepError('response');
  }
}

/**
 * Text-Teil: liefert die Infos zu einem Künstlernamen für die Quelle `source` aus dem Cache (gültig), sonst aus
 * dem Netz. Treffer und "nicht gefunden" werden unter `<Quelle>:<Name>` gespeichert, Fehler nicht (dann gilt ein
 * abgelaufener Treffer weiter). Wirft nur bei Abbruch (`AbortError`). Der Wikipedia-Eintrag hält die
 * Kurzbiografie in der Sprache des Abrufs; ein Sprachwechsel greift dort nach Ablauf der 30 Tage (die
 * Wikidata-Beschreibung liegt in beiden Sprachen vor und folgt der App-Sprache sofort).
 */
async function enrichFromSource(
  name: string,
  locale: WikiLang,
  source: AutoTextSource,
  {
    fetchFn = (...args) => fetch(...args),
    mbThrottle = musicBrainzThrottle,
    wikiThrottle: wikiLimit = wikiThrottle,
    cache = defaultCache,
    now = Date.now,
    signal,
    isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
  }: Omit<EnrichDeps, 'sources' | 'textSource' | 'allow' | 'isSpotifyConnected' | 'fetchSpotify' | 'spotifyDeps'> = {},
): Promise<ArtistEnrichment> {
  const normalized = normalizeArtistName(name);
  if (!normalized) {
    return { status: 'missing', fromCache: false };
  }
  const key = artistCacheKey(source, normalized);

  const cached = await cache.read(key);
  if (cached && isFresh(cached, now())) {
    return cached.status === 'found'
      ? { status: 'found', info: cached.info, fromCache: true }
      : { status: 'missing', fromCache: true };
  }
  // Ein abgelaufener Treffer ist bei Netzproblemen besser als nichts: dann gilt der alte Stand.
  const stale = (reason: 'offline' | 'busy' | 'http' | 'response'): ArtistEnrichment =>
    cached?.status === 'found'
      ? { status: 'found', info: cached.info, fromCache: true }
      : { status: 'error', reason };
  if (!isOnline()) {
    return stale('offline');
  }

  try {
    // 1. MusicBrainz: Künstler suchen und zuordnen.
    const search = (await mbThrottle(() => getJson(fetchFn, buildArtistSearchUrl(name), signal))) as {
      artists?: MbArtistCandidate[];
    } | null;
    const match = pickArtistMatch(name, search?.artists);
    if (!match) {
      await cache.write(key, { status: 'missing', fetchedAt: now() });
      return { status: 'missing', fromCache: false };
    }

    const base: ArtistInfo = {
      mbid: match.mbid,
      name: match.name,
      ...(match.disambiguation ? { disambiguation: match.disambiguation } : {}),
    };
    if (source === 'musicbrainz') {
      // Die Notiz steht schon in der Suchantwort: eine einzige Anfrage.
      await cache.write(key, { status: 'found', fetchedAt: now(), info: base });
      return { status: 'found', info: base, fromCache: false };
    }
    // Ohne Wikidata-Verweis bleibt höchstens die MusicBrainz-Notiz (Ersatz-Weg), sonst "nicht gefunden".
    const noWikidata = async (): Promise<ArtistEnrichment> => {
      if (base.disambiguation) {
        await cache.write(key, { status: 'found', fetchedAt: now(), info: base });
        return { status: 'found', info: base, fromCache: false };
      }
      await cache.write(key, { status: 'missing', fetchedAt: now() });
      return { status: 'missing', fromCache: false };
    };

    // 2. MusicBrainz: Relationen -> Wikidata-Link.
    const lookup = await mbThrottle(() => getJson(fetchFn, buildArtistLookupUrl(match.mbid), signal));
    const qid = extractWikidataId(lookup);
    if (!qid) {
      return await noWikidata();
    }

    // 3. Wikidata: Beschreibung, Sitelinks und Bild.
    const entity = await wikiLimit(() => getJson(fetchFn, buildWikidataUrl(qid), signal));
    const wikidata = parseWikidataEntity(entity, qid);

    // 4. Wikipedia (nur Quelle Wikipedia): erste verfügbare Zusammenfassung (Sprache der App, dann Englisch).
    let summary: ArtistInfo['summary'];
    for (const lang of source === 'wikipedia' ? wikiLanguageOrder(locale) : []) {
      const title = wikidata.sitelinks[lang];
      if (!title) {
        continue;
      }
      const parsed = parseWikipediaSummary(
        await wikiLimit(() => getJson(fetchFn, buildSummaryUrl(lang, title), signal, { allowNotFound: true })),
        lang,
      );
      if (parsed) {
        summary = { lang: parsed.lang, title: parsed.title || title, extract: parsed.extract, pageUrl: parsed.pageUrl };
        break;
      }
    }

    const info: ArtistInfo = {
      ...base,
      wikidataId: qid,
      ...(Object.keys(wikidata.descriptions).length > 0 ? { descriptions: wikidata.descriptions } : {}),
      ...(summary ? { summary } : {}),
      ...(wikidata.imageFile ? { imageFile: wikidata.imageFile } : {}),
    };
    await cache.write(key, { status: 'found', fetchedAt: now(), info });
    return { status: 'found', info, fromCache: false };
  } catch (error) {
    if (error instanceof StepError) {
      return stale(error.reason);
    }
    throw error;
  }
}

/**
 * Infos zu einem Künstler aus der Provider-Kette (siehe artistSources.ts). Die Textquelle (`textSource`) und der
 * Dienst (Spotify) werden parallel abgefragt und zusammengeführt:
 *  - Dienst (Spotify) gefunden: dessen Bild und Genres kommen dazu; der Text kommt aus der Textquelle.
 *  - Dienst nicht gefunden/Fehler: es gilt das Ergebnis der Textquelle unverändert (Bild-Rückfall Commons).
 *  - Nur der Dienst liefert: `found` ohne Text; ist dabei die Textquelle gescheitert, `bioUnavailable`.
 *  - `textSource: 'none'`: nur der Dienst wird abgefragt; ohne Spotify gibt es keine Abfrage (`missing`).
 * Wirft nur bei Abbruch (`AbortError`).
 */
export async function enrichArtist(
  name: string,
  locale: WikiLang,
  deps: EnrichDeps = {},
): Promise<ArtistEnrichment> {
  const {
    sources,
    textSource = 'wikipedia',
    isSpotifyConnected = isLoggedIn,
    fetchSpotify = fetchSpotifyArtist,
    spotifyDeps,
    allow,
    ...wikiDeps
  } = deps;
  const spotifyAllowed = allow?.spotify !== false;
  const text = (): Promise<ArtistEnrichment> =>
    textSource === 'none'
      ? Promise.resolve({ status: 'missing', fromCache: true })
      : enrichFromSource(name, locale, textSource, wikiDeps);
  const plan = sources
    ? artistProviderPlan(sources, { connected: spotifyAllowed && isSpotifyConnected() ? ['spotify'] : [] })
    : null;
  if (!plan || !planUses(plan, 'spotify')) {
    return text();
  }

  const [wiki, spotify] = await Promise.all([
    text(),
    fetchSpotify(name, {
      now: wikiDeps.now,
      signal: wikiDeps.signal,
      isConnected: isSpotifyConnected,
      ...spotifyDeps,
    }),
  ]);
  if (spotify.status !== 'found') {
    return wiki;
  }
  if (wiki.status === 'found') {
    return {
      status: 'found',
      info: { ...wiki.info, spotify: spotify.artist },
      fromCache: wiki.fromCache && spotify.fromCache,
    };
  }
  return {
    status: 'found',
    info: { name: spotify.artist.name, spotify: spotify.artist },
    fromCache: wiki.status === 'missing' && wiki.fromCache && spotify.fromCache,
    ...(wiki.status === 'error' ? { bioUnavailable: true } : {}),
  };
}
