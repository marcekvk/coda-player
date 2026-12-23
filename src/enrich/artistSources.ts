/**
 * Provider-Kette der Künstlerinfos: WER liefert WAS, in welcher Reihenfolge. Reine Funktionen, ohne
 * Netz und ohne Store; die Ausführung steht in artistEnrichment.ts.
 *
 * Vorgabe: Die Künstlerinfo folgt dem Dienst, aus dem der Künstler stammt; bei lokalen Dateien
 * liefern Wikipedia (MusicBrainz -> Wikidata -> Wikipedia) bzw. andere offene Quellen.
 *
 * Faktenlage (nicht geraten):
 *  - Spotify-Web-API (Künstler-Objekt): liefert Bilder, Genres (und je nach App-Modus Kennzahlen),
 *    aber KEINE Biografie. Spotify taugt hier also für Bild und Genres, der Text kommt aus Wikipedia.
 *  - Apple Music (MusicKit-API): hat Künstlerbeschreibungen, braucht aber einen Entwickler-Token.
 *    Apple ist in Coda noch nicht angebunden; der Provider ist hier nur VORBEREITET (Fähigkeiten
 *    stehen in `PROVIDER_FIELDS`, `IMPLEMENTED_PROVIDERS` führt ihn noch nicht). Wird er angebunden,
 *    genügt es, ihn dort einzutragen und seinen Abruf in artistEnrichment.ts zu ergänzen.
 *  - Lokale Dateien haben keinen Quellendienst: Wikipedia (über MusicBrainz und Wikidata) ist die
 *    verlässliche, offene Quelle für Text und Bild.
 *
 * Regeln:
 *  - Je Feld (Bild, Genres, Text) kommen zuerst die Dienste, aus denen die Titel des Künstlers stammen
 *    (in der Reihenfolge `SERVICE_ORDER`), dann Wikipedia als Auffangnetz (soweit es das Feld kann).
 *  - Ein Dienst zählt nur, wenn er verbunden ist und er umgesetzt ist; sonst entfällt er still.
 *  - Spotify zählt für einen Künstler nur, wenn mindestens ein Titel eine Spotify-ID hat.
 *  - Ein Künstler mit Spotify- und lokalen Titeln: Bild und Genres von Spotify, Text aus Wikipedia.
 */
import type { CodaSource, CodaTrack } from '../types/music';

export type ArtistProvider = 'spotify' | 'appleMusic' | 'wikipedia';
export type ArtistField = 'image' | 'genres' | 'bio';

/** Welche Felder ein Provider grundsätzlich liefern kann. */
export const PROVIDER_FIELDS: Record<ArtistProvider, readonly ArtistField[]> = {
  // Künstler-Objekt der Web-API: images, genres. Keine Biografie.
  spotify: ['image', 'genres'],
  // MusicKit: Beschreibung, Artwork, Genres (benötigt Entwickler-Token; noch nicht angebunden).
  appleMusic: ['bio', 'image', 'genres'],
  // Wikidata (P18 -> Commons) für das Bild, Wikipedia-Zusammenfassung für den Text.
  wikipedia: ['bio', 'image'],
};

/** Provider, die in Coda tatsächlich abgerufen werden. Apple Music folgt (Entwickler-Token nötig). */
export const IMPLEMENTED_PROVIDERS: readonly ArtistProvider[] = ['spotify', 'wikipedia'];

/** Dienst-Provider in fester Rangfolge, falls ein Künstler Titel aus mehreren Diensten hat. */
const SERVICE_ORDER: readonly ArtistProvider[] = ['spotify', 'appleMusic'];

/** Auffangnetz hinter den Diensten. */
const FALLBACK_PROVIDER: ArtistProvider = 'wikipedia';

const SOURCE_PROVIDER: Partial<Record<CodaSource, ArtistProvider>> = {
  spotify: 'spotify',
  apple: 'appleMusic',
};

export type ArtistProviderPlan = Record<ArtistField, ArtistProvider[]>;

export interface PlanOptions {
  /** Dienst-Provider, die gerade nutzbar sind (verbundene Sitzung). Wikipedia braucht keine Verbindung. */
  connected?: readonly ArtistProvider[];
  /** Überschreibbar für Tests; Standard: `IMPLEMENTED_PROVIDERS`. */
  implemented?: readonly ArtistProvider[];
}

/**
 * Quellen, aus denen ein Künstler stammt, ermittelt aus seinen Titeln. Spotify zählt nur mit
 * Spotify-ID am Titel (ohne sie ließe sich der Künstler dort nicht zuordnen).
 */
export function artistSourcesOf(tracks: readonly Pick<CodaTrack, 'sources' | 'sourceIds'>[]): CodaSource[] {
  const found = new Set<CodaSource>();
  for (const track of tracks) {
    for (const source of track.sources) {
      if (source === 'spotify' && !track.sourceIds?.spotify) {
        continue;
      }
      found.add(source);
    }
  }
  return [...found];
}

/** Provider-Reihenfolge je Feld für einen Künstler mit diesen Quellen. */
export function artistProviderPlan(
  sources: readonly CodaSource[],
  { connected = [], implemented = IMPLEMENTED_PROVIDERS }: PlanOptions = {},
): ArtistProviderPlan {
  const fromServices = new Set(
    sources.flatMap((source) => {
      const provider = SOURCE_PROVIDER[source];
      return provider ? [provider] : [];
    }),
  );
  const usable = SERVICE_ORDER.filter(
    (provider) => fromServices.has(provider) && connected.includes(provider) && implemented.includes(provider),
  );
  const chain: ArtistProvider[] = [...usable, ...(implemented.includes(FALLBACK_PROVIDER) ? [FALLBACK_PROVIDER] : [])];
  const forField = (field: ArtistField) => chain.filter((provider) => PROVIDER_FIELDS[provider].includes(field));
  return { image: forField('image'), genres: forField('genres'), bio: forField('bio') };
}

/** Wird der Dienst für dieses Bild/diese Genres abgefragt? */
export const planUses = (plan: ArtistProviderPlan, provider: ArtistProvider): boolean =>
  (Object.values(plan) as ArtistProvider[][]).some((list) => list.includes(provider));

export interface ImageCandidates {
  /** Bild-URL des Diensts (z. B. Spotify), falls vorhanden. */
  spotifyUrl?: string;
  /** Bild-URL aus Wikimedia Commons, falls vorhanden. */
  commonsUrl?: string;
}

/**
 * Wählt das Bild nach der Provider-Reihenfolge; fehlt es beim ersten, gilt das nächste.
 * `provider` sagt, woher es stammt (für die Quellenangabe).
 */
export function pickArtistImage(
  order: readonly ArtistProvider[],
  candidates: ImageCandidates,
): { provider: 'spotify' | 'wikipedia'; url: string } | null {
  for (const provider of order) {
    if (provider === 'spotify' && candidates.spotifyUrl) {
      return { provider, url: candidates.spotifyUrl };
    }
    if (provider === 'wikipedia' && candidates.commonsUrl) {
      return { provider, url: candidates.commonsUrl };
    }
  }
  return null;
}

/**
 * Cache-Schlüssel je Künstler und Quelle im Store `artists` der Datenbank `coda-enrich`:
 * immer `<Quelle>:<normalisierter Name>`. Die Quelle gehört in den Schlüssel, damit ein Quellenwechsel
 * (Wikipedia, Wikidata, MusicBrainz, Spotify) nie das Ergebnis einer anderen Quelle zeigt oder überschreibt.
 * Das Präfix endet am ersten Doppelpunkt, ein Doppelpunkt im Künstlernamen ist daher eindeutig.
 * Frühere Einträge ohne Präfix (nur der Name, damals Wikipedia) werden nicht mehr gelesen: Sie enthalten
 * weder Wikidata-Beschreibung noch MusicBrainz-Notiz, die der Ersatz-Weg braucht; sie werden neu geladen.
 * `normalizedName` kommt aus `normalizeArtistName`.
 */
export function artistCacheKey(source: ArtistProvider | 'wikidata' | 'musicbrainz', normalizedName: string): string {
  return `${source}:${normalizedName}`;
}
