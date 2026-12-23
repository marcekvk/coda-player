import { beforeEach, describe, expect, it } from 'vitest';
import type { ExternalPlaylist, MusicProvider } from '../providers/types';
import { syncPlaylists } from '../sync/playlistSync';
import { makeTrack, resetStore } from '../test/fixtures';
import { buildBackup, parseBackup, serializeBackup } from './backup';
import { STORE_VERSION, reconcilePersisted, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const playlist = (id: string) => state().playlists.find((p) => p.id === id)!;
const SYNC = 'https://i.scdn.co/sync';

function provider(cover: string | undefined): MusicProvider {
  const meta: ExternalPlaylist = { externalId: 'p1', name: 'Roadtrip', trackCount: null, isOwn: true, ...(cover ? { coverUrl: cover } : {}) };
  return {
    source: 'spotify',
    listPlaylists: async () => [meta],
    getPlaylistTracks: async () => ({ tracks: [], skipped: 0 }),
  };
}

const mirror = (coverUrl?: string) =>
  state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'p1', name: 'Roadtrip', trackIds: [], ...(coverUrl ? { coverUrl } : {}) });

describe('Playlist-Cover im Store', () => {
  beforeEach(() => resetStore([makeTrack('a')]));

  it('der Sync setzt das Cover des Dienstes und aktualisiert es', () => {
    const { playlistId } = mirror(SYNC);
    expect(playlist(playlistId).coverUrl).toBe(SYNC);
    expect(playlist(playlistId).customCover).toBeUndefined();
    mirror('https://i.scdn.co/neu');
    expect(playlist(playlistId).coverUrl).toBe('https://i.scdn.co/neu');
    mirror(undefined);
    expect(playlist(playlistId).coverUrl).toBeUndefined();
  });

  it('der Sync überschreibt ein eigenes Cover nicht, merkt sich aber das Sync-Cover', () => {
    const { playlistId } = mirror(SYNC);
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v1`);
    expect(playlist(playlistId)).toMatchObject({ coverUrl: `coda-cover:${playlistId}#v1`, customCover: true, syncCoverUrl: SYNC });

    mirror('https://i.scdn.co/neu');
    expect(playlist(playlistId)).toMatchObject({
      coverUrl: `coda-cover:${playlistId}#v1`,
      customCover: true,
      syncCoverUrl: 'https://i.scdn.co/neu',
    });
  });

  it('"Sync-Cover wiederherstellen": das Cover des Dienstes gilt wieder und der Sync darf es erneuern', () => {
    const { playlistId } = mirror(SYNC);
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v1`);
    state().clearPlaylistCover(playlistId);
    expect(playlist(playlistId)).toMatchObject({ coverUrl: SYNC });
    expect(playlist(playlistId).customCover).toBeUndefined();
    expect(playlist(playlistId).syncCoverUrl).toBeUndefined();
    mirror('https://i.scdn.co/neu');
    expect(playlist(playlistId).coverUrl).toBe('https://i.scdn.co/neu');
  });

  it('eine eigene Playlist: Cover setzen und entfernen (dann Mosaik/Platzhalter)', () => {
    const id = state().createPlaylist('Mix');
    state().setPlaylistCover(id, `coda-cover:${id}#v1`);
    expect(playlist(id)).toMatchObject({ coverUrl: `coda-cover:${id}#v1`, customCover: true });
    expect(playlist(id).syncCoverUrl).toBeUndefined();
    state().clearPlaylistCover(id);
    expect(playlist(id).coverUrl).toBeUndefined();
    expect(playlist(id).customCover).toBeUndefined();
  });

  it('ungültige Verweise werden ignoriert', () => {
    const id = state().createPlaylist('Mix');
    state().setPlaylistCover(id, 'javascript:alert(1)');
    state().setPlaylistCover(id, 'coda-cover:anderer#v1');
    expect(playlist(id).coverUrl).toBeUndefined();
    expect(playlist(id).customCover).toBeUndefined();
  });

  it('eine zweite Wahl behält das Sync-Cover als Rückfallebene', () => {
    const { playlistId } = mirror(SYNC);
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v1`);
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v2`);
    expect(playlist(playlistId)).toMatchObject({ coverUrl: `coda-cover:${playlistId}#v2`, syncCoverUrl: SYNC });
  });
});

describe('Playlist-Cover und Sync (ganzer Lauf)', () => {
  beforeEach(() => resetStore());

  it('syncPlaylists übernimmt das Cover und überschreibt ein eigenes beim zweiten Lauf nicht', async () => {
    await syncPlaylists(provider(SYNC));
    const id = state().playlists[0].id;
    expect(state().playlists[0].coverUrl).toBe(SYNC);

    state().setPlaylistCover(id, `coda-cover:${id}#v1`);
    await syncPlaylists(provider('https://i.scdn.co/neu'));
    expect(playlist(id)).toMatchObject({ coverUrl: `coda-cover:${id}#v1`, customCover: true, syncCoverUrl: 'https://i.scdn.co/neu' });
  });
});

describe('Playlist-Cover: Laden und Sicherung', () => {
  beforeEach(() => resetStore());

  it('die Felder sind optional: die Store-Version bleibt 6', () => {
    expect(STORE_VERSION).toBe(6);
  });

  it('die Sicherung enthält die Cover-Felder und gibt sie beim Einlesen unverändert zurück', () => {
    const { playlistId } = mirror(SYNC);
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v1`);
    const text = serializeBackup(buildBackup());
    expect(text).toContain('"customCover": true');
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.playlists.find((p) => p.id === playlistId)).toMatchObject({
        coverUrl: `coda-cover:${playlistId}#v1`,
        customCover: true,
        syncCoverUrl: SYNC,
      });
    }
  });

  it('beim Laden und Einlesen werden kaputte Cover-Felder bereinigt; ohne Playlists bleibt das Feld fehlen', () => {
    const raw = {
      playlists: [
        { id: 'pl_a', name: 'A', trackIds: [], createdAt: '', coverUrl: 'javascript:x', customCover: true },
        { id: 'pl_b', name: 'B', trackIds: [], createdAt: '', coverUrl: 'https://i.scdn.co/b' },
      ],
    };
    const cleaned = reconcilePersisted(raw).playlists!;
    expect(cleaned[0]).toEqual({ id: 'pl_a', name: 'A', trackIds: [], createdAt: '' });
    expect(cleaned[1].coverUrl).toBe('https://i.scdn.co/b');
    expect('playlists' in reconcilePersisted({})).toBe(false);
  });
});
