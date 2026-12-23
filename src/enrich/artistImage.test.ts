import { describe, expect, it } from 'vitest';
import type { CachedArtist, CachedSpotifyArtist } from './artistCache';
import { artistImageFor } from './artistImage';
import type { ArtistImageCache } from './artistImage';
import { commonsImageUrl } from './artistLookup';

const wiki = (imageFile?: string): CachedArtist => ({
  status: 'found',
  fetchedAt: 1,
  info: { mbid: 'm1', name: 'X', ...(imageFile ? { imageFile } : {}) },
});
const spotify = (imageUrl?: string): CachedSpotifyArtist => ({
  status: 'found',
  fetchedAt: 1,
  artist: { id: 's1', name: 'X', genres: [], ...(imageUrl ? { imageUrl } : {}) },
});
const cacheOf = (entries: Record<string, CachedArtist | CachedSpotifyArtist>): ArtistImageCache =>
  new Map(Object.entries(entries));

describe('artistImageFor', () => {
  it('liefert das Commons-Bild aus dem Wikipedia- oder Wikidata-Eintrag', () => {
    expect(artistImageFor('Adele', cacheOf({ 'wikipedia:adele': wiki('Adele.jpg') }))).toBe(commonsImageUrl('Adele.jpg'));
    expect(artistImageFor('Adele', cacheOf({ 'wikidata:adele': wiki('Adele 2.jpg') }))).toBe(commonsImageUrl('Adele 2.jpg'));
  });

  it('bevorzugt das Spotify-Bild vor Wikipedia', () => {
    const cache = cacheOf({ 'wikipedia:adele': wiki('Adele.jpg'), 'spotify:adele': spotify('https://i.scdn.co/a') });
    expect(artistImageFor('Adele', cache)).toBe('https://i.scdn.co/a');
  });

  it('ohne Spotify-Freigabe gilt Wikipedia; ohne Bild im Spotify-Eintrag ebenso', () => {
    const cache = cacheOf({ 'wikipedia:adele': wiki('Adele.jpg'), 'spotify:adele': spotify('https://i.scdn.co/a') });
    expect(artistImageFor('Adele', cache, { spotify: false })).toBe(commonsImageUrl('Adele.jpg'));
    expect(artistImageFor('Adele', cacheOf({ 'wikipedia:adele': wiki('Adele.jpg'), 'spotify:adele': spotify() }))).toBe(
      commonsImageUrl('Adele.jpg'),
    );
  });

  it('normalisiert den Namen wie der Cache-Schlüssel (Groß-/Kleinschreibung, Akzente, Leerraum)', () => {
    const cache = cacheOf({ 'wikipedia:beyonce knowles': wiki('B.jpg') });
    expect(artistImageFor('  BEYONCÉ   Knowles ', cache)).toBe(commonsImageUrl('B.jpg'));
  });

  it('kein Bild: unbekannter Name, „nicht gefunden“, Eintrag ohne Bild, leerer Name', () => {
    expect(artistImageFor('Unbekannt', cacheOf({}))).toBeNull();
    expect(artistImageFor('Adele', cacheOf({ 'wikipedia:adele': { status: 'missing', fetchedAt: 1 } }))).toBeNull();
    expect(artistImageFor('Adele', cacheOf({ 'wikipedia:adele': wiki() }))).toBeNull();
    expect(artistImageFor('', cacheOf({ 'wikipedia:': wiki('X.jpg') }))).toBeNull();
  });

  it('der Eintrag einer anderen Quelle zählt nicht für den Schlüssel einer anderen Person', () => {
    expect(artistImageFor('Adele Dazeem', cacheOf({ 'wikipedia:adele': wiki('Adele.jpg') }))).toBeNull();
  });
});
