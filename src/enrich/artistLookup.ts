/**
 * Reine Funktionen für die Künstler-Anreicherung aus öffentlichen Daten (ohne API-Schlüssel):
 * MusicBrainz (Zuordnung, Wikidata-Link) -> Wikidata (Sitelinks, Bild) -> Wikipedia (Kurzbiografie)
 * -> Wikimedia Commons (Bild). Hier steht nur URL-Bau, Treffer-Auswahl und Parsing; die Anfragen
 * selbst liegen in artistEnrichment.ts.
 */
import { escapeLucenePhrase } from '../adapters/musicBrainz';
import { normalizeSearchText } from '../store/useCodaStore';

/** Mindest-Score der MusicBrainz-Suche (0–100), ab dem ein Treffer als Zuordnung gilt. */
export const MIN_MATCH_SCORE = 90;

const MB_ARTIST_URL = 'https://musicbrainz.org/ws/2/artist/';

export const buildArtistSearchUrl = (name: string, limit = 5): string =>
  `${MB_ARTIST_URL}?query=${encodeURIComponent(`artist:"${escapeLucenePhrase(name)}"`)}&fmt=json&limit=${limit}`;

export const buildArtistLookupUrl = (mbid: string): string =>
  `${MB_ARTIST_URL}${encodeURIComponent(mbid)}?inc=url-rels&fmt=json`;

export const buildWikidataUrl = (qid: string): string =>
  `https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(qid)}.json`;

export type WikiLang = 'de' | 'en';

export const buildSummaryUrl = (lang: WikiLang, title: string): string =>
  `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.trim().replace(/ /g, '_'))}`;

/** Bild-URL über Commons (`Special:FilePath` leitet auf die skalierte Datei um); als `img-src` nutzbar. */
export const commonsImageUrl = (fileName: string, width = 400): string =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=${width}`;

/** Seite der Datei auf Commons (Urheber und Lizenz des Bildes). */
export const commonsFilePageUrl = (fileName: string): string =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, '_'))}`;

// ---------------------------------------------------------------------------
// MusicBrainz: Treffer-Auswahl
// ---------------------------------------------------------------------------

export interface MbArtistCandidate {
  id?: string;
  name?: string;
  score?: number | string;
  /** MusicBrainz-Notiz zur Unterscheidung gleichnamiger Künstler (z. B. "UK rock band"). */
  disambiguation?: string;
}

export interface MbArtistMatch {
  mbid: string;
  name: string;
  score: number;
  /** Notiz (`disambiguation`), getrimmt; fehlt, wenn leer. */
  disambiguation?: string;
}

/** Vergleichsform eines Künstlernamens: normalisiert und ohne führenden Artikel "the". */
export function comparableArtistName(name: string): string {
  return normalizeSearchText(name)
    .replace(/\s+/g, ' ')
    .replace(/^the /, '');
}

const scoreOf = (value: number | string | undefined): number => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/**
 * Wählt aus den Suchtreffern den Künstler: Score >= `minScore` UND exakt derselbe Name (ohne
 * Groß-/Kleinschreibung, Akzente und führendes "The"). Bei mehreren Kandidaten gewinnt der höchste
 * Score, bei Gleichstand der erste (MusicBrainz liefert nach Relevanz). Kein Treffer -> `null`:
 * lieber keine Zuordnung als eine falsche.
 */
export function pickArtistMatch(
  name: string,
  candidates: readonly MbArtistCandidate[] | undefined,
  minScore: number = MIN_MATCH_SCORE,
): MbArtistMatch | null {
  const wanted = comparableArtistName(name);
  if (!wanted || !Array.isArray(candidates)) {
    return null;
  }
  let best: MbArtistMatch | null = null;
  for (const candidate of candidates) {
    const score = scoreOf(candidate.score);
    if (!candidate.id || !candidate.name || score < minScore) {
      continue;
    }
    if (comparableArtistName(candidate.name) !== wanted) {
      continue;
    }
    if (!best || score > best.score) {
      const note = typeof candidate.disambiguation === 'string' ? candidate.disambiguation.trim() : '';
      best = { mbid: candidate.id, name: candidate.name, score, ...(note ? { disambiguation: note } : {}) };
    }
  }
  return best;
}

/** `Q123` aus den Relationen eines MusicBrainz-Künstlers (Typ "wikidata"), sonst `null`. */
export function extractWikidataId(lookup: unknown): string | null {
  const relations = (lookup as { relations?: unknown } | null)?.relations;
  if (!Array.isArray(relations)) {
    return null;
  }
  for (const relation of relations as { type?: string; url?: { resource?: string } }[]) {
    if (relation?.type !== 'wikidata') {
      continue;
    }
    const match = /\/(?:wiki|entity)\/(Q\d+)(?:[/?#]|$)/.exec(relation.url?.resource ?? '');
    if (match) {
      return match[1];
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Wikidata: Sitelinks und Bild
// ---------------------------------------------------------------------------

export interface WikidataInfo {
  /** Artikeltitel je Wikipedia-Sprache. */
  sitelinks: Partial<Record<WikiLang, string>>;
  /** Commons-Dateiname des Bildes (P18), z. B. "Black Eyed Peas 2011.jpg". */
  imageFile?: string;
  /** Kurzbeschreibung (Feld `description`) je Sprache. */
  descriptions: Partial<Record<WikiLang, string>>;
}

/** Liest Sitelinks (dewiki, enwiki) und Bild (P18, bevorzugter Rang zuerst) aus `Special:EntityData`. */
export function parseWikidataEntity(json: unknown, qid: string): WikidataInfo {
  const entities = (json as { entities?: Record<string, unknown> } | null)?.entities;
  // Bei einer umgeleiteten Q-ID steht die Entität unter der neuen ID: dann die erste nehmen.
  const entity = (entities?.[qid] ?? (entities ? Object.values(entities)[0] : undefined)) as
    | {
        sitelinks?: Record<string, { title?: string }>;
        descriptions?: Record<string, { value?: unknown }>;
        claims?: { P18?: { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }[] };
      }
    | undefined;
  const sitelinks: WikidataInfo['sitelinks'] = {};
  const descriptions: WikidataInfo['descriptions'] = {};
  for (const lang of ['de', 'en'] as const) {
    const value = (entity as { descriptions?: Record<string, { value?: unknown }> } | undefined)?.descriptions?.[lang]?.value;
    if (typeof value === 'string' && value.trim()) {
      descriptions[lang] = value.trim();
    }
  }
  const de = entity?.sitelinks?.dewiki?.title;
  const en = entity?.sitelinks?.enwiki?.title;
  if (typeof de === 'string' && de.trim()) {
    sitelinks.de = de.trim();
  }
  if (typeof en === 'string' && en.trim()) {
    sitelinks.en = en.trim();
  }
  const claims = (entity?.claims?.P18 ?? []).filter((claim) => claim?.rank !== 'deprecated');
  const ordered = [...claims.filter((c) => c.rank === 'preferred'), ...claims.filter((c) => c.rank !== 'preferred')];
  const file = ordered
    .map((claim) => claim.mainsnak?.datavalue?.value)
    .find((value): value is string => typeof value === 'string' && value.trim() !== '');
  return { sitelinks, descriptions, ...(file ? { imageFile: file.trim() } : {}) };
}

// ---------------------------------------------------------------------------
// Wikipedia: Zusammenfassung
// ---------------------------------------------------------------------------

export interface WikipediaSummary {
  lang: WikiLang;
  title: string;
  extract: string;
  /** Link zum Artikel (für "Auf Wikipedia lesen"). */
  pageUrl: string;
}

/** Liest die REST-Zusammenfassung; Begriffsklärungsseiten und leere Texte ergeben `null`. */
export function parseWikipediaSummary(json: unknown, lang: WikiLang): WikipediaSummary | null {
  const data = json as {
    type?: string;
    title?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  } | null;
  const extract = typeof data?.extract === 'string' ? data.extract.trim() : '';
  if (!data || !extract || data.type === 'disambiguation') {
    return null;
  }
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '';
  const pageUrl =
    data.content_urls?.desktop?.page ??
    `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  return { lang, title, extract, pageUrl };
}

/** Sprachen in Abfragereihenfolge: die der App zuerst, dann Englisch. */
export const wikiLanguageOrder = (appLocale: WikiLang): WikiLang[] =>
  appLocale === 'en' ? ['en'] : [appLocale, 'en'];
