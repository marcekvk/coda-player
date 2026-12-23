/**
 * Cover der Plattensammlung. Bilder liegen als Blob in IndexedDB (Schlüssel = Platten-ID, derselbe Speicher wie die
 * Cover lokaler Titel); im Store steht nur der kurze Verweis `coda-cover:<Platten-ID>#<Version>`, nie eine Data-URL.
 * Hochgeladene und gefundene Bilder werden auf höchstens 600 px Kantenlänge verkleinert.
 */
import { coverArtUrl } from './musicBrainz';
import { searchReleases } from './musicBrainzReleases';
import type { MusicBrainzReleaseDeps } from './musicBrainzReleases';
import { saveCoverForTrack } from './localCovers';
import { deleteLocalCover } from './localFileStore';

export const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const COVER_MAX_PX = 600;
const ACCEPTED_TYPES: readonly string[] = ['image/jpeg', 'image/png'];

export type CoverFileError = 'type' | 'size';

/** Prüft eine gewählte Bilddatei: nur JPEG und PNG, höchstens 5 MB. `null` = in Ordnung. */
export function checkCoverFile(file: Pick<Blob, 'type' | 'size'>): CoverFileError | null {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    return 'type';
  }
  return file.size > MAX_COVER_BYTES ? 'size' : null;
}

export interface DecodedImage {
  width: number;
  height: number;
  /** Zeichnet das Bild skaliert in einen Canvas und gibt ihn als Blob zurück. */
  render: (width: number, height: number) => Promise<Blob>;
  close: () => void;
}

/** Bild im Browser dekodieren (ImageBitmap, sonst Image-Element). Überschreibbar für Tests. */
async function decodeInBrowser(blob: Blob): Promise<DecodedImage> {
  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let close: () => void;
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    source = bitmap;
    width = bitmap.width;
    height = bitmap.height;
    close = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(blob);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('decode'));
      element.src = url;
    }).catch((error) => {
      URL.revokeObjectURL(url);
      throw error;
    });
    source = image;
    width = image.naturalWidth;
    height = image.naturalHeight;
    close = () => URL.revokeObjectURL(url);
  }
  return {
    width,
    height,
    close,
    render: (targetWidth, targetHeight) =>
      new Promise<Blob>((resolve, reject) => {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('canvas'));
          return;
        }
        context.drawImage(source, 0, 0, targetWidth, targetHeight);
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('encode'))), 'image/jpeg', 0.88);
      }),
  };
}

/**
 * Verkleinert ein Bild auf höchstens `maxPx` Kantenlänge (Seitenverhältnis bleibt). Ist es schon klein genug,
 * bleibt es unverändert. Wirft, wenn das Bild nicht lesbar ist.
 */
export async function resizeCoverImage(
  blob: Blob,
  maxPx: number = COVER_MAX_PX,
  decode: (blob: Blob) => Promise<DecodedImage> = decodeInBrowser,
): Promise<Blob> {
  const image = await decode(blob);
  try {
    const longest = Math.max(image.width, image.height);
    if (!(longest > 0)) {
      throw new Error('decode');
    }
    if (longest <= maxPx) {
      return blob;
    }
    const scale = maxPx / longest;
    return await image.render(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  } finally {
    image.close();
  }
}

/** Speichert das Cover der Platte in IndexedDB und gibt den Verweis für `coverUrl` zurück. */
export const saveRecordCover = (recordId: string, blob: Blob): Promise<string> => saveCoverForTrack(recordId, blob);

/** Löscht das gespeicherte Cover der Platte (still bei Fehlern). */
export async function deleteRecordCover(recordId: string): Promise<void> {
  try {
    await deleteLocalCover(recordId);
  } catch {
    // Das Cover ist nur ein Zusatz; ein Fehler darf das Löschen der Platte nicht aufhalten.
  }
}

export type CoverSearchResult =
  | { status: 'found'; releaseId: string; blob: Blob; title: string; artist: string; year?: number }
  /** Ein Release wurde zugeordnet, das Cover Art Archive hat aber kein Titelbild (404). */
  | { status: 'no-cover'; releaseId: string }
  | { status: 'none' };

/**
 * Cover suchen: MusicBrainz-Release zu Künstler + Album (Score-Schwelle wie bei Künstlern, gleicher Name), dann das
 * Titelbild `front-500` aus dem Cover Art Archive. Von den passenden Releases (höchstens drei) gilt das erste mit
 * Bild. 404 und andere Fehler beim Bild sind still: kein Cover. Fehler der MusicBrainz-Suche (offline, überlastet)
 * wirft `MusicBrainzError`.
 */
export async function searchRecordCover(
  input: { artist: string; album: string },
  deps: MusicBrainzReleaseDeps = {},
): Promise<CoverSearchResult> {
  const matches = await searchReleases(input, deps);
  if (matches.length === 0) {
    return { status: 'none' };
  }
  const fetchFn = deps.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  for (const match of matches) {
    try {
      const response = await fetchFn(coverArtUrl(match.releaseId, 'front-500'), { signal: deps.signal });
      if (!response.ok) {
        continue; // 404: dieses Release hat kein Cover
      }
      const blob = await response.blob();
      if (blob.size > 0 && blob.type.startsWith('image/')) {
        return {
          status: 'found',
          releaseId: match.releaseId,
          blob,
          title: match.title,
          artist: match.artist,
          ...(match.year !== undefined ? { year: match.year } : {}),
        };
      }
    } catch {
      return { status: 'no-cover', releaseId: matches[0].releaseId };
    }
  }
  return { status: 'no-cover', releaseId: matches[0].releaseId };
}

/**
 * Cover einer Playlist: derselbe Speicher und dieselbe Form wie bei Platten (Blob in IndexedDB, Schlüssel = Playlist-ID,
 * Verweis `coda-cover:<Playlist-ID>#<Version>`). Playlist-IDs (`pl_…`) und Titel-/Platten-IDs kollidieren nicht.
 */
export const savePlaylistCover = (playlistId: string, blob: Blob): Promise<string> => saveCoverForTrack(playlistId, blob);

/** Löscht das gespeicherte Cover der Playlist (still bei Fehlern). */
export const deletePlaylistCover = (playlistId: string): Promise<void> => deleteRecordCover(playlistId);
