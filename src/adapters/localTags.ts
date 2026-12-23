import { normalizeIsrc } from '../store/useCodaStore';
import { parseFileName } from './localFileName';

/** Der von uns genutzte Ausschnitt von `IAudioMetadata` (music-metadata); Fixtures in Tests sind einfache Objekte. */
export interface AudioMetadataLike {
  common: {
    compilation?: boolean;
    title?: string;
    artist?: string;
    album?: string;
    albumArtist?: string;
    trackNumber?: number;
    discNumber?: number;
    year?: number;
    originalYear?: number;
    date?: string;
    isrcs?: string[];
    picture?: { format: string; data: Uint8Array }[];
  };
  format: { duration?: number };
}

export interface LocalCover {
  data: Uint8Array;
  mimeType: string;
}

/** Aus Tags (mit Dateiname als Rückfall) gewonnene Metadaten einer lokalen Datei. */
export interface LocalTrackInfo {
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  /** Aufgerundete Dauer in Sekunden, falls die Tags/der Container sie liefern. */
  durationSec?: number;
  /** Gültige, normalisierte ISRC oder ''. */
  isrc: string;
  cover: LocalCover | null;
  /** Welche Felder wirklich aus Tags stammen (und nicht aus dem Dateinamen). */
  fromTags: { title: boolean; artist: boolean; album: boolean };
}

const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

const cleanText = (value: string | undefined): string => value?.trim() ?? '';

const positiveInt = (value: number | undefined): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

function pickYear(common: AudioMetadataLike['common']): number | undefined {
  const fromDate = common.date ? Number.parseInt(common.date.slice(0, 4), 10) : undefined;
  for (const candidate of [common.year, fromDate, common.originalYear]) {
    if (typeof candidate === 'number' && candidate >= MIN_YEAR && candidate <= MAX_YEAR) {
      return candidate;
    }
  }
  return undefined;
}

/** Erste gültige ISRC; ungültige Tag-Werte werden verworfen, damit sie keine falschen Treffer erzeugen. */
function pickIsrc(isrcs: string[] | undefined): string {
  for (const raw of isrcs ?? []) {
    const isrc = normalizeIsrc(raw);
    if (ISRC_PATTERN.test(isrc)) {
      return isrc;
    }
  }
  return '';
}

/** Erstes nicht leeres eingebettetes Bild. */
function pickCover(pictures: AudioMetadataLike['common']['picture']): LocalCover | null {
  const picture = pictures?.find((p) => p.data.byteLength > 0);
  if (!picture) {
    return null;
  }
  return { data: picture.data, mimeType: picture.format || 'image/jpeg' };
}

/**
 * Bildet Tag-Daten auf Coda-Felder ab. Der Dateiname dient nur als Rückfall für fehlenden Titel
 * bzw. Künstler; der Künstler fällt zuerst auf den Album-Künstler zurück.
 */
export function mapAudioMetadata(meta: AudioMetadataLike, fileName: string): LocalTrackInfo {
  const { common, format } = meta;
  const fallback = parseFileName(fileName);
  const tagTitle = cleanText(common.title);
  const tagArtist = cleanText(common.artist);
  const tagAlbum = cleanText(common.album);
  // Sampler ohne Album-Künstler-Tag: "Various Artists", damit das Album zusammenbleibt.
  const albumArtist = cleanText(common.albumArtist) || (common.compilation ? 'Various Artists' : '');
  const trackNumber = positiveInt(common.trackNumber);
  const discNumber = positiveInt(common.discNumber);
  const year = pickYear(common);
  const duration = format.duration;
  const durationSec =
    typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? Math.ceil(duration)
      : undefined;

  return {
    title: tagTitle || fallback.title,
    artist: tagArtist || albumArtist || fallback.artist,
    album: tagAlbum,
    ...(albumArtist ? { albumArtist } : {}),
    ...(trackNumber !== undefined ? { trackNumber } : {}),
    ...(discNumber !== undefined ? { discNumber } : {}),
    ...(year !== undefined ? { year } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    isrc: pickIsrc(common.isrcs),
    cover: pickCover(common.picture),
    fromTags: {
      title: tagTitle !== '',
      artist: tagArtist !== '' || albumArtist !== '',
      album: tagAlbum !== '',
    },
  };
}

/** Liest die Tags einer Datei (Blob). music-metadata wird erst bei Bedarf nachgeladen. */
export type TagReader = (blob: Blob, fileName: string) => Promise<LocalTrackInfo>;

export const readLocalTags: TagReader = async (blob, fileName) => {
  const { parseBlob } = await import('music-metadata');
  const metadata = await parseBlob(blob);
  return mapAudioMetadata(metadata, fileName);
};

/** Tag-Rückfall bei unlesbaren/unbekannten Dateien: nur Dateiname-Metadaten. */
export function infoFromFileName(fileName: string): LocalTrackInfo {
  return mapAudioMetadata({ common: {}, format: {} }, fileName);
}
