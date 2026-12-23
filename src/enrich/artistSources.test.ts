import { describe, expect, it } from 'vitest';
import {
  IMPLEMENTED_PROVIDERS,
  PROVIDER_FIELDS,
  artistCacheKey,
  artistProviderPlan,
  artistSourcesOf,
  pickArtistImage,
  planUses,
} from './artistSources';

const connected = ['spotify'] as const;

describe('artistProviderPlan: Provider-Reihenfolge je Quelle', () => {
  it('nur Spotify (verbunden): Bild und Genres zuerst von Spotify, Bild-Rückfall und Text Wikipedia; Spotify hat keine Biografie', () => {
    expect(artistProviderPlan(['spotify'], { connected })).toEqual({
      image: ['spotify', 'wikipedia'],
      genres: ['spotify'],
      bio: ['wikipedia'],
    });
  });

  it('nur lokal: ausschließlich Wikipedia für Bild und Text, keine Genres', () => {
    expect(artistProviderPlan(['local'], { connected })).toEqual({ image: ['wikipedia'], genres: [], bio: ['wikipedia'] });
    expect(artistProviderPlan([], { connected })).toEqual({ image: ['wikipedia'], genres: [], bio: ['wikipedia'] });
  });

  it('gemischt (Spotify + lokal): Spotify-Bild und -Genres bevorzugt, Text Wikipedia', () => {
    const plan = artistProviderPlan(['local', 'spotify'], { connected });
    expect(plan.image[0]).toBe('spotify');
    expect(plan.genres).toEqual(['spotify']);
    expect(plan.bio).toEqual(['wikipedia']);
  });

  it('Spotify ohne verbundene Sitzung entfällt still: es bleibt Wikipedia', () => {
    const plan = artistProviderPlan(['spotify']);
    expect(plan).toEqual({ image: ['wikipedia'], genres: [], bio: ['wikipedia'] });
    expect(planUses(plan, 'spotify')).toBe(false);
    expect(planUses(artistProviderPlan(['spotify'], { connected }), 'spotify')).toBe(true);
  });

  it('Apple Music ist vorbereitet, aber noch nicht umgesetzt: taucht in keinem Plan auf', () => {
    expect(IMPLEMENTED_PROVIDERS).not.toContain('appleMusic');
    const plan = artistProviderPlan(['apple'], { connected: ['spotify', 'appleMusic'] });
    expect(plan).toEqual({ image: ['wikipedia'], genres: [], bio: ['wikipedia'] });
  });

  it('Sobald Apple Music umgesetzt und verbunden ist: eigener Text zuerst (hat Beschreibungen), Wikipedia dahinter', () => {
    const plan = artistProviderPlan(['apple', 'spotify'], {
      connected: ['spotify', 'appleMusic'],
      implemented: ['spotify', 'appleMusic', 'wikipedia'],
    });
    expect(PROVIDER_FIELDS.appleMusic).toContain('bio');
    expect(plan.bio).toEqual(['appleMusic', 'wikipedia']);
    expect(plan.image).toEqual(['spotify', 'appleMusic', 'wikipedia']);
    expect(plan.genres).toEqual(['spotify', 'appleMusic']);
  });

  it('Spotify liefert nach den Fakten keine Biografie', () => {
    expect(PROVIDER_FIELDS.spotify).not.toContain('bio');
    expect(PROVIDER_FIELDS.spotify).toEqual(expect.arrayContaining(['image', 'genres']));
  });
});

describe('artistSourcesOf', () => {
  it('sammelt die Quellen aller Titel; Spotify zählt nur mit Spotify-ID', () => {
    expect(
      artistSourcesOf([
        { sources: ['local'], sourceIds: undefined },
        { sources: ['spotify'], sourceIds: { spotify: 'abc' } },
      ]).sort(),
    ).toEqual(['local', 'spotify']);
    expect(artistSourcesOf([{ sources: ['spotify'], sourceIds: {} }])).toEqual([]);
    expect(artistSourcesOf([{ sources: ['spotify', 'local'], sourceIds: undefined }])).toEqual(['local']);
    expect(artistSourcesOf([])).toEqual([]);
  });
});

describe('pickArtistImage', () => {
  it('folgt der Reihenfolge und fällt zum nächsten zurück, wenn ein Bild fehlt', () => {
    const both = { spotifyUrl: 'https://i.scdn.co/a', commonsUrl: 'https://commons/b' };
    expect(pickArtistImage(['spotify', 'wikipedia'], both)).toEqual({ provider: 'spotify', url: 'https://i.scdn.co/a' });
    expect(pickArtistImage(['spotify', 'wikipedia'], { commonsUrl: 'https://commons/b' })).toEqual({
      provider: 'wikipedia',
      url: 'https://commons/b',
    });
    expect(pickArtistImage(['wikipedia'], both)).toEqual({ provider: 'wikipedia', url: 'https://commons/b' });
    expect(pickArtistImage(['spotify', 'wikipedia'], {})).toBeNull();
    expect(pickArtistImage([], both)).toBeNull();
  });
});

describe('artistCacheKey: Cache-Schlüssel je Künstler und Quelle', () => {
  it('jede Quelle hat ihr Präfix, auch Wikipedia (kein Überschreiben beim Quellenwechsel)', () => {
    expect(artistCacheKey('wikipedia', 'black eyed peas')).toBe('wikipedia:black eyed peas');
    expect(artistCacheKey('wikidata', 'black eyed peas')).toBe('wikidata:black eyed peas');
    expect(artistCacheKey('musicbrainz', 'black eyed peas')).toBe('musicbrainz:black eyed peas');
    expect(artistCacheKey('spotify', 'black eyed peas')).toBe('spotify:black eyed peas');
    expect(artistCacheKey('appleMusic', 'black eyed peas')).toBe('appleMusic:black eyed peas');
  });

  it('verschiedene Künstler und Quellen ergeben verschiedene Schlüssel', () => {
    const keys = new Set(
      (['wikipedia', 'wikidata', 'musicbrainz', 'spotify'] as const).flatMap((source) => [
        artistCacheKey(source, 'adele'),
        artistCacheKey(source, 'lena'),
      ]),
    );
    expect(keys.size).toBe(8);
  });

  it('ein Doppelpunkt im Namen kollidiert nicht mit dem Präfix einer anderen Quelle', () => {
    expect(artistCacheKey('wikipedia', 'spotify:x')).not.toBe(artistCacheKey('spotify', 'x'));
  });
});
