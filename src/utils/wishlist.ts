import { t } from '../i18n';
import type { CodaTrack, CollectionRecord, WishlistEntry } from '../types/music';
import { recordMatchKey, sanitizeCoverUrl } from './records';
import { toCsv } from './recordsCsv';

export const MAX_WISHLIST_TEXT = 200;
export const WISHLIST_CSV_FILE = 'coda-wunschliste.csv';

export type WishlistInput = Pick<WishlistEntry, 'artist' | 'album' | 'title' | 'year' | 'coverUrl'>;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, MAX_WISHLIST_TEXT) : '');

/** Bereinigte Angaben; `null` ohne Künstler oder ohne Album und Titel. */
export function normalizeWish(input: { [K in keyof WishlistInput]?: unknown }): WishlistInput | null {
  const artist = text(input.artist);
  const album = text(input.album);
  const title = text(input.title);
  if (artist === '' || (album === '' && title === '')) {
    return null;
  }
  const coverUrl = sanitizeCoverUrl(input.coverUrl);
  const { year } = input;
  return {
    artist,
    album,
    ...(title ? { title } : {}),
    ...(typeof year === 'number' && Number.isInteger(year) && year > 0 && year <= 9999 ? { year } : {}),
    ...(coverUrl ? { coverUrl } : {}),
  };
}

type WishName = Pick<WishlistEntry, 'artist' | 'album' | 'title'>;

const trackKey = (artist: string, title: string): string => `track\u0000${recordMatchKey(artist, title)}`;

/** Ein Titel ist derselbe Wunsch, egal auf welchem Album er steht. */
export const wishKey = (wish: WishName): string =>
  wish.title ? trackKey(wish.artist, wish.title) : recordMatchKey(wish.artist, wish.album);

const indexes = new WeakMap<readonly WishlistEntry[], ReadonlyMap<string, string>>();

/** Schlüssel → ID der Wünsche, je Array gemerkt (jede Titelzeile fragt danach). */
export function wishIndex(wishlist: readonly WishlistEntry[]): ReadonlyMap<string, string> {
  let index = indexes.get(wishlist);
  if (!index) {
    index = new Map(wishlist.map((wish) => [wishKey(wish), wish.id] as const));
    indexes.set(wishlist, index);
  }
  return index;
}

export const wishName = (wish: WishName): string => wish.title || wish.album;

/** Ein Titel als Wunsch; `null` ohne Künstler oder Titelnamen. */
export const trackWish = (track: CodaTrack): WishlistInput | null =>
  normalizeWish(track.title.trim() === '' ? {} : { artist: track.artist, album: track.album, title: track.title, year: track.year, coverUrl: track.coverUrl });

/** Übernimmt beim Laden nur gültige Einträge, je Album bzw. Titel einen. */
export function sanitizeWishlist(value: unknown): WishlistEntry[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((entry: Partial<WishlistEntry> | null) => {
    const wish = typeof entry === 'object' && entry !== null ? normalizeWish(entry) : null;
    if (!wish || typeof entry?.id !== 'string' || seen.has(wishKey(wish))) {
      return [];
    }
    seen.add(wishKey(wish));
    return [{ ...wish, id: entry.id, addedAt: typeof entry.addedAt === 'string' ? entry.addedAt : '' }];
  });
}

/** Suche in Shops. Übergeben werden nur Künstler und Album bzw. Titel, und erst beim Klick auf den Link. */
export const WISHLIST_SHOPS: readonly { name: string; url: (query: string, track: boolean) => string }[] = [
  { name: 'Bandcamp', url: (query, track) => `https://bandcamp.com/search?q=${query}&item_type=${track ? 't' : 'a'}` },
  { name: 'Qobuz', url: (query, track) => `https://www.qobuz.com/us-en/search/${track ? 'tracks' : 'albums'}/${query}` },
  { name: 'Discogs', url: (query) => `https://www.discogs.com/search/?q=${query}&type=release` },
];

export const wishQuery = (wish: WishName): string => encodeURIComponent(`${wish.artist} ${wishName(wish)}`);

export interface OwnedMusic {
  files: ReadonlySet<string>;
  records: ReadonlySet<string>;
}

/** Schlüssel (`wishKey`) der Titel und Alben, die es als Datei bzw. der Alben, die es in der Plattensammlung gibt. */
export function ownedMusic(tracks: readonly CodaTrack[], records: readonly CollectionRecord[]): OwnedMusic {
  // Viele Titel teilen sich ein Album: erst die Paare sammeln, dann normalisieren.
  const albums = new Map<string, [string, string]>();
  const files = new Set<string>();
  for (const track of tracks) {
    if (!track.sources.includes('local')) {
      continue;
    }
    files.add(trackKey(track.artist, track.title));
    if (track.album !== '') {
      const artist = track.albumArtist || track.artist;
      albums.set(`${artist}\u0000${track.album}`, [artist, track.album]);
    }
  }
  for (const [artist, album] of albums.values()) {
    files.add(recordMatchKey(artist, album));
  }
  return {
    files,
    records: new Set(records.map((record) => recordMatchKey(record.artist, record.album))),
  };
}

export function wishlistToCsv(wishlist: readonly WishlistEntry[]): string {
  return toCsv([
    [t('recordsCsv.col.artist'), t('tracks.col.title'), t('playlistsCsv.album'), t('playlistsCsv.year'), t('wishlist.addedAt')],
    ...wishlist.map((wish) => [wish.artist, wish.title ?? '', wish.album, wish.year ? String(wish.year) : '', wish.addedAt.slice(0, 10)]),
  ]);
}
