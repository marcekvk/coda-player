import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import type { CodaPlaylist } from '../types/music';
import {
  applySyncedCover,
  playlistBackdropCover,
  sanitizePlaylistCover,
  sanitizePlaylistCovers,
  withoutCustomCover,
} from './playlistCover';

const base = (overrides: Partial<CodaPlaylist> = {}): CodaPlaylist => ({
  id: 'pl_1',
  name: 'Mix',
  trackIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('applySyncedCover', () => {
  it('ohne eigenes Cover gilt das Cover des Dienstes; fehlt es dort, fällt es weg', () => {
    expect(applySyncedCover({}, 'https://i.scdn.co/a')).toEqual({ coverUrl: 'https://i.scdn.co/a' });
    expect(applySyncedCover({ coverUrl: 'https://i.scdn.co/alt' }, 'https://i.scdn.co/neu')).toEqual({ coverUrl: 'https://i.scdn.co/neu' });
    expect(applySyncedCover({ coverUrl: 'https://i.scdn.co/alt' }, undefined)).toEqual({});
  });

  it('ein eigenes Cover bleibt; nur die Rückfallebene wird aktualisiert', () => {
    const own = { coverUrl: 'coda-cover:pl_1#v1', customCover: true as const, syncCoverUrl: 'https://i.scdn.co/alt' };
    expect(applySyncedCover(own, 'https://i.scdn.co/neu')).toEqual({
      coverUrl: 'coda-cover:pl_1#v1',
      customCover: true,
      syncCoverUrl: 'https://i.scdn.co/neu',
    });
    expect(applySyncedCover(own, undefined)).toEqual({ coverUrl: 'coda-cover:pl_1#v1', customCover: true });
  });
});

describe('withoutCustomCover', () => {
  it('gibt das Sync-Cover zurück, falls bekannt, sonst kein Cover', () => {
    expect(withoutCustomCover({ coverUrl: 'coda-cover:pl_1#v1', customCover: true, syncCoverUrl: 'https://i.scdn.co/a' })).toEqual({
      coverUrl: 'https://i.scdn.co/a',
    });
    expect(withoutCustomCover({ coverUrl: 'coda-cover:pl_1#v1', customCover: true })).toEqual({});
  });
});

describe('sanitizePlaylistCover', () => {
  it('lässt gültige Playlists unverändert (dieselbe Referenz)', () => {
    const plain = base();
    expect(sanitizePlaylistCover(plain)).toBe(plain);
    const synced = base({ coverUrl: 'https://i.scdn.co/a' });
    expect(sanitizePlaylistCover(synced)).toBe(synced);
    const own = base({ coverUrl: 'coda-cover:pl_1#v2', customCover: true, syncCoverUrl: 'https://i.scdn.co/a' });
    expect(sanitizePlaylistCover(own)).toBe(own);
  });

  it('verwirft ungültige Adressen und fremde Verweise', () => {
    expect(sanitizePlaylistCover(base({ coverUrl: 'javascript:alert(1)' })).coverUrl).toBeUndefined();
    expect(sanitizePlaylistCover(base({ coverUrl: 'data:image/png;base64,AAAA' })).coverUrl).toBeUndefined();
    // Der Verweis einer anderen Playlist bzw. eines Titels ist kein eigenes Cover dieser Playlist.
    expect(sanitizePlaylistCover(base({ coverUrl: 'coda-cover:pl_2#v1', customCover: true })).customCover).toBeUndefined();
    expect(sanitizePlaylistCover(base({ coverUrl: 'coda-cover:pl_2#v1', customCover: true })).coverUrl).toBeUndefined();
  });

  it('customCover gilt nur mit Cover; der eigene Verweis nur mit customCover', () => {
    expect(sanitizePlaylistCover(base({ customCover: true }))).toEqual(base());
    expect(sanitizePlaylistCover(base({ coverUrl: 'coda-cover:pl_1#v1' })).coverUrl).toBeUndefined();
    expect(sanitizePlaylistCover(base({ customCover: false, coverUrl: 'https://i.scdn.co/a' }))).toEqual(base({ coverUrl: 'https://i.scdn.co/a' }));
  });

  it('syncCoverUrl bleibt nur bei customCover und nur als http(s)-Adresse', () => {
    expect(sanitizePlaylistCover(base({ syncCoverUrl: 'https://i.scdn.co/a' })).syncCoverUrl).toBeUndefined();
    expect(
      sanitizePlaylistCover(base({ coverUrl: 'coda-cover:pl_1#v1', customCover: true, syncCoverUrl: 'ftp://x' })).syncCoverUrl,
    ).toBeUndefined();
  });

  it('übergeht Einträge, die keine Objekte sind', () => {
    expect(sanitizePlaylistCovers([null as never, base()])).toEqual([null, base()]);
  });
});

describe('playlistBackdropCover', () => {
  const tracks = [makeTrack('a', { coverUrl: 'https://x/a.jpg' }), makeTrack('b', { coverUrl: 'https://x/b.jpg' })];

  it('bevorzugt das gesetzte Cover, sonst das erste Titel-Cover, sonst nichts', () => {
    expect(playlistBackdropCover({ coverUrl: 'https://i.scdn.co/a' }, tracks)).toBe('https://i.scdn.co/a');
    expect(playlistBackdropCover({}, tracks)).toBe('https://x/a.jpg');
    expect(playlistBackdropCover({}, [makeTrack('c', { coverUrl: '' })])).toBe('');
  });
});
