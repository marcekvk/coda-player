/**
 * Welcher Text steht auf der Künstlerseite? Reine Funktionen, ohne Netz und ohne Store.
 *
 * Priorität (`resolveArtistText`):
 *  1. eigener Text (`source === 'custom'`, oder Text gesetzt und keine andere Wahl getroffen),
 *  2. die Quelle, die der Nutzer für diesen Künstler gewählt hat,
 *  3. die Standardquelle aus dem Profil,
 *  4. keine.
 * Hat die gewählte Quelle nichts, wird NICHT still auf eine andere umgeschaltet: Die Seite sagt, dass die
 * Quelle nichts hat. Einzige Ausnahme: Die Standardquelle Wikipedia (der Nutzer hat für diesen Künstler
 * nichts gewählt) fällt auf Wikidata und dann MusicBrainz zurück; das steht als Hinweis dabei.
 */
import type { ArtistInfo } from './artistCache';
import { wikiLanguageOrder } from './artistLookup';
import type { WikiLang } from './artistLookup';
import type { ArtistInfoOverride, AutoTextSource, DefaultTextSource } from '../utils/artistInfo';

/** Ergebnis einer Quelle für einen Künstler. */
export type TextSourceResult =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'missing' }
  | {
      status: 'found';
      text: string;
      /** Sprache des Textes (Wikipedia, Wikidata); MusicBrainz-Notizen haben keine. */
      lang?: WikiLang;
      /** Seite der Quelle zum Weiterlesen (Artikel, Wikidata-Eintrag, MusicBrainz-Künstler). */
      url?: string;
    };

/** Ergebnisse je Quelle; eine fehlende Quelle wurde nicht abgefragt. */
export type TextSourceResults = Partial<Record<AutoTextSource, TextSourceResult>>;

export type TextLicense = 'CC BY-SA 4.0' | 'CC0';

export interface TextAttribution {
  license: TextLicense;
  url?: string;
  lang?: WikiLang;
}

/** Reihenfolge des Ersatz-Wegs der Standardquelle Wikipedia. */
export const FALLBACK_ORDER: readonly AutoTextSource[] = ['wikidata', 'musicbrainz'];

export const LICENSE_BY_SOURCE: Record<AutoTextSource, TextLicense> = {
  wikipedia: 'CC BY-SA 4.0',
  wikidata: 'CC0',
  musicbrainz: 'CC0',
};

export type ResolvedArtistText =
  /** Text vorhanden; `source` sagt, woher er stammt. `fallbackFrom` gesetzt = Ersatzquelle der Standardquelle. */
  | {
      status: 'text';
      text: string;
      source: 'custom' | AutoTextSource;
      attribution: TextAttribution | null;
      lang?: WikiLang;
      fallbackFrom?: AutoTextSource;
    }
  | { status: 'loading'; source: AutoTextSource }
  | { status: 'error'; source: AutoTextSource }
  /** Die gewählte Quelle (oder bei Wikipedia auch der Ersatz-Weg) hat nichts zu diesem Künstler. */
  | { status: 'unavailable'; source: AutoTextSource }
  /** Keine Quelle gewählt (Standard "keine") und kein eigener Text. */
  | { status: 'none' };

const resultOf = (results: TextSourceResults, source: AutoTextSource): TextSourceResult =>
  results[source] ?? { status: 'missing' };

function fromResult(source: AutoTextSource, result: TextSourceResult): ResolvedArtistText | null {
  if (result.status === 'found') {
    return {
      status: 'text',
      text: result.text,
      source,
      attribution: {
        license: LICENSE_BY_SOURCE[source],
        ...(result.url ? { url: result.url } : {}),
        ...(result.lang ? { lang: result.lang } : {}),
      },
      ...(result.lang ? { lang: result.lang } : {}),
    };
  }
  if (result.status === 'loading' || result.status === 'error') {
    return { status: result.status, source };
  }
  return null;
}

/** Gibt es einen eigenen Text, der gilt? (Wahl "eigener Text", oder Text ohne andere Wahl, etwa nach einem Import.) */
export function activeCustomText(override: ArtistInfoOverride | undefined): string | null {
  const text = override?.customText?.trim();
  if (!text) {
    return null;
  }
  return override?.source === 'custom' || override?.source === undefined ? text : null;
}

/** Quelle, die für diesen Künstler automatisch abgefragt werden soll; `'none'` = keine Abfrage nötig. */
export function effectiveFetchSource(
  override: ArtistInfoOverride | undefined,
  defaultSource: DefaultTextSource,
): AutoTextSource | 'none' {
  if (activeCustomText(override)) {
    return 'none';
  }
  const chosen = override?.source;
  if (chosen && chosen !== 'default' && chosen !== 'custom') {
    return chosen;
  }
  return defaultSource;
}

export function resolveArtistText(
  override: ArtistInfoOverride | undefined,
  defaultSource: DefaultTextSource,
  results: TextSourceResults,
): ResolvedArtistText {
  const custom = activeCustomText(override);
  if (custom) {
    return { status: 'text', text: custom, source: 'custom', attribution: null };
  }

  const chosen = override?.source;
  if (chosen && chosen !== 'default' && chosen !== 'custom') {
    // Eigene Wahl: keine stille Ersatzquelle.
    return fromResult(chosen, resultOf(results, chosen)) ?? { status: 'unavailable', source: chosen };
  }

  if (defaultSource === 'none') {
    return { status: 'none' };
  }
  const primary = fromResult(defaultSource, resultOf(results, defaultSource));
  if (primary) {
    return primary;
  }
  if (defaultSource === 'wikipedia') {
    for (const source of FALLBACK_ORDER) {
      const fallback = fromResult(source, resultOf(results, source));
      if (fallback?.status === 'text') {
        return { ...fallback, fallbackFrom: 'wikipedia' };
      }
    }
  }
  return { status: 'unavailable', source: defaultSource };
}

/**
 * Welche Quellen ein Abruf mit `fetched` abdeckt: Die Wikipedia-Kette läuft über MusicBrainz und Wikidata
 * und kennt deren Felder ohnehin; die Wikidata-Kette kennt auch die MusicBrainz-Notiz.
 */
const COVERED: Record<AutoTextSource, readonly AutoTextSource[]> = {
  wikipedia: ['wikipedia', 'wikidata', 'musicbrainz'],
  wikidata: ['wikidata', 'musicbrainz'],
  musicbrainz: ['musicbrainz'],
};

export interface EnrichmentView {
  status: 'idle' | 'loading' | 'found' | 'missing' | 'error';
  info?: ArtistInfo;
  /** Nur Dienstdaten (Spotify) liegen vor, die Textabfrage ist gescheitert. */
  bioUnavailable?: boolean;
}

/**
 * Ergebnisse je Quelle aus dem Abruf der Quelle `fetched` (`'none'` = es wurde nichts abgefragt).
 * Die Sprache der App gilt zuerst, dann Englisch (`wikiLanguageOrder`).
 */
export function textResultsFromEnrichment(
  view: EnrichmentView,
  fetched: AutoTextSource | 'none',
  locale: WikiLang,
): TextSourceResults {
  if (fetched === 'none') {
    return {};
  }
  const results: TextSourceResults = {};
  const covered = COVERED[fetched];
  if (view.status === 'loading') {
    for (const source of covered) {
      results[source] = { status: 'loading' };
    }
    return results;
  }
  if (view.status === 'error' || (view.status === 'found' && view.bioUnavailable)) {
    for (const source of covered) {
      results[source] = { status: 'error' };
    }
    return results;
  }
  const info = view.status === 'found' ? view.info : undefined;
  for (const source of covered) {
    results[source] = (info && textFromInfo(info, source, locale)) || { status: 'missing' };
  }
  return results;
}

function textFromInfo(info: ArtistInfo, source: AutoTextSource, locale: WikiLang): TextSourceResult | null {
  if (source === 'wikipedia') {
    const summary = info.summary;
    const text = typeof summary?.extract === 'string' ? summary.extract.trim() : '';
    return text
      ? {
          status: 'found',
          text,
          lang: summary?.lang,
          ...(typeof summary?.pageUrl === 'string' && summary.pageUrl ? { url: summary.pageUrl } : {}),
        }
      : null;
  }
  if (source === 'wikidata') {
    for (const lang of wikiLanguageOrder(locale)) {
      const text = info.descriptions?.[lang];
      if (typeof text === 'string' && text.trim()) {
        return {
          status: 'found',
          text: text.trim(),
          lang,
          ...(typeof info.wikidataId === 'string' && info.wikidataId
            ? { url: `https://www.wikidata.org/wiki/${encodeURIComponent(info.wikidataId)}` }
            : {}),
        };
      }
    }
    return null;
  }
  const note = typeof info.disambiguation === 'string' ? info.disambiguation.trim() : '';
  return note
    ? {
        status: 'found',
        text: note,
        ...(typeof info.mbid === 'string' && info.mbid
          ? { url: `https://musicbrainz.org/artist/${encodeURIComponent(info.mbid)}` }
          : {}),
      }
    : null;
}
