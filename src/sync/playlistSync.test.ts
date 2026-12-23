import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderAuthError } from '../providers/types';
import type { ExternalPlaylist, ExternalPlaylistTracks, MusicProvider } from '../providers/types';
import { useCodaStore } from '../store/useCodaStore';
import type { AddTrackInput } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { mergeMirroredTrackIds } from './mergeTrackIds';
import { formatSyncSummary, syncPlaylists } from './playlistSync';
import type { PlaylistSyncProgress } from './playlistSync';

const input = (id: string): AddTrackInput => ({
  isrc: `ISRC${id.toUpperCase().padEnd(8, '0')}`,
  title: `Song ${id}`,
  artist: 'Band',
  album: 'Album',
  durationSec: 180,
  coverUrl: '',
  source: 'spotify',
  sourceId: id,
});

const meta = (externalId: string, name = `Playlist ${externalId}`): ExternalPlaylist => ({
  externalId,
  name,
  trackCount: null,
  isOwn: true,
});

type Content = ExternalPlaylistTracks | Error;

function fakeProvider(playlists: ExternalPlaylist[], contents: Record<string, Content>): MusicProvider {
  return {
    source: 'spotify',
    listPlaylists: async () => playlists,
    getPlaylistTracks: async (id) => {
      const content = contents[id];
      if (content instanceof Error) {
        throw content;
      }
      return content;
    },
  };
}

const ids = (...names: string[]): ExternalPlaylistTracks => ({ tracks: names.map(input), skipped: 0 });
const state = () => useCodaStore.getState();
const sourceIdsOf = (playlistId: string) =>
  state()
    .playlists.find((p) => p.id === playlistId)!
    .trackIds.map((id) => state().tracks.find((t) => t.id === id)!.sourceIds?.spotify ?? state().tracks.find((t) => t.id === id)!.title);

describe('mergeMirroredTrackIds', () => {
  const tracks = [
    makeTrack('s1', { sources: ['spotify'] }),
    makeTrack('s2', { sources: ['spotify'] }),
    makeTrack('both', { sources: ['local', 'spotify'] }),
    makeTrack('loc', { sources: ['local'] }),
  ];

  it('nimmt die Quellreihenfolge ohne Doppelte, entfernt Quelltitel und behält lokale am Ende', () => {
    expect(mergeMirroredTrackIds(['loc', 's1', 'both', 's2'], ['s2', 's2', 's3'], tracks, 'spotify')).toEqual([
      's2',
      's3',
      'loc',
    ]);
  });

  it('ignoriert unbekannte IDs der alten Liste', () => {
    expect(mergeMirroredTrackIds(['weg'], ['s1'], tracks, 'spotify')).toEqual(['s1']);
  });
});

describe('syncPlaylists', () => {
  beforeEach(() => resetStore());

  it('legt Playlists mit Herkunft, Metadaten und Quellreihenfolge an', async () => {
    const provider = fakeProvider(
      [{ ...meta('p1', 'Roadtrip'), description: 'Autofahrt' }, meta('p2')],
      { p1: ids('c', 'a', 'b'), p2: ids('a') },
    );
    const summary = await syncPlaylists(provider, { now: () => new Date('2026-12-01T10:00:00.000Z') });
    expect(summary).toMatchObject({ total: 2, created: 2, updated: 0, failed: 0 });

    const [first, second] = state().playlists;
    expect(first).toMatchObject({
      name: 'Roadtrip',
      description: 'Autofahrt',
      origin: { source: 'spotify', externalId: 'p1', lastSyncedAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(sourceIdsOf(first.id)).toEqual(['c', 'a', 'b']);
    expect(second.origin?.externalId).toBe('p2');
    // Titel "a" ist in beiden Playlists derselbe Coda-Titel.
    expect(state().tracks).toHaveLength(3);
  });

  it('aktualisiert beim erneuten Sync dieselbe Playlist, ohne Duplikate', async () => {
    await syncPlaylists(fakeProvider([meta('p1', 'Alt')], { p1: ids('a', 'b') }));
    const playlistId = state().playlists[0].id;
    const summary = await syncPlaylists(
      fakeProvider([{ ...meta('p1', 'Neu'), description: 'jetzt mit Text' }], { p1: ids('a', 'b', 'c') }),
      { now: () => new Date('2026-12-02T00:00:00.000Z') },
    );
    expect(summary).toMatchObject({ created: 0, updated: 1 });
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0]).toMatchObject({
      id: playlistId,
      name: 'Neu',
      description: 'jetzt mit Text',
      origin: { lastSyncedAt: '2026-12-02T00:00:00.000Z' },
    });
    expect(state().tracks).toHaveLength(3);
  });

  it('entfernt in der Quelle gelöschte Titel aus der Playlist, nicht aus der Bibliothek, und übernimmt neue Reihenfolge', async () => {
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('a', 'b', 'c') }));
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('c', 'a') }));
    expect(sourceIdsOf(state().playlists[0].id)).toEqual(['c', 'a']);
    expect(state().tracks.map((t) => t.sourceIds?.spotify).sort()).toEqual(['a', 'b', 'c']);
  });

  it('lässt lokale Titel in der gespiegelten Playlist und lokale Dateien in der Bibliothek unberührt', async () => {
    resetStore([makeTrack('loc', { sources: ['local'] })]);
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('a', 'b') }));
    const playlistId = state().playlists[0].id;
    state().addTrackToPlaylist(playlistId, 'loc');
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('b') }));
    expect(state().playlists[0].trackIds).toHaveLength(2);
    expect(sourceIdsOf(playlistId)).toEqual(['b', 'Titel loc']);
    expect(state().tracks.find((t) => t.id === 'loc')).toMatchObject({ sources: ['local'] });
  });

  it('führt Titel per ISRC mit vorhandenen Titeln anderer Quellen zusammen', async () => {
    resetStore([makeTrack('x', { isrc: input('a').isrc, sources: ['local'] })]);
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('a') }));
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0].sources).toEqual(['local', 'spotify']);
    expect(state().playlists[0].trackIds).toEqual(['x']);
  });

  it('legt eine eigene Coda-Playlist gleichen Namens nicht an und verändert sie nicht', async () => {
    const ownId = state().createPlaylist('Roadtrip');
    await syncPlaylists(fakeProvider([meta('p1', 'Roadtrip')], { p1: ids('a') }));
    expect(state().playlists).toHaveLength(2);
    expect(state().playlists.find((p) => p.id === ownId)).toMatchObject({ trackIds: [] });
    expect(state().playlists.find((p) => p.id === ownId)?.origin).toBeUndefined();
  });

  it('ordnet nach Quelle und externer ID zu', async () => {
    useCodaStore.getState().upsertMirroredPlaylist({ source: 'apple', externalId: 'p1', name: 'Apple', trackIds: [] });
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('a') }));
    expect(state().playlists).toHaveLength(2);
  });

  it('zählt fehlgeschlagene Playlists, macht weiter und lässt deren Spiegelung unverändert', async () => {
    await syncPlaylists(fakeProvider([meta('p1'), meta('p2')], { p1: ids('a', 'b'), p2: ids('c') }));
    const before = state().playlists.map((p) => p.trackIds);

    const summary = await syncPlaylists(
      fakeProvider([meta('p1', 'P1'), meta('p2', 'P2'), meta('p3', 'P3')], {
        p1: new Error('gesperrt'),
        p2: ids('c', 'a'),
        p3: new Error('gelöscht'),
      }),
    );
    expect(summary).toMatchObject({ total: 3, created: 0, updated: 1, failed: 2 });
    expect(summary.failures.map((f) => [f.externalId, f.name, f.message])).toEqual([
      ['p1', 'P1', 'gesperrt'],
      ['p3', 'P3', 'gelöscht'],
    ]);
    expect(state().playlists).toHaveLength(2);
    expect(state().playlists[0].trackIds).toEqual(before[0]);
    expect(state().playlists[0].name).toBe('Playlist p1');
  });

  it('bricht bei ungültiger Sitzung ab und behält bereits Synchronisiertes', async () => {
    const provider = fakeProvider([meta('p1'), meta('p2')], {
      p1: ids('a'),
      p2: new ProviderAuthError('Sitzung abgelaufen'),
    });
    await expect(syncPlaylists(provider)).rejects.toBeInstanceOf(ProviderAuthError);
    expect(state().playlists).toHaveLength(1);
  });

  it('reicht Fehler beim Laden der Playlist-Liste durch', async () => {
    const provider: MusicProvider = {
      source: 'spotify',
      listPlaylists: async () => {
        throw new Error('Liste nicht ladbar');
      },
      getPlaylistTracks: vi.fn(),
    };
    await expect(syncPlaylists(provider)).rejects.toThrow(/Liste nicht ladbar/);
    expect(state().playlists).toHaveLength(0);
  });

  it('übernimmt Doppelte der Quelle nur einmal und zählt übersprungene Einträge', async () => {
    const summary = await syncPlaylists(
      fakeProvider([meta('p1')], { p1: { tracks: [input('a'), input('a'), input('b')], skipped: 2 } }),
    );
    expect(summary.skippedTracks).toBe(2);
    expect(sourceIdsOf(state().playlists[0].id)).toEqual(['a', 'b']);
  });

  it('spiegelt eine leere Quellplaylist als leere Playlist', async () => {
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids('a') }));
    await syncPlaylists(fakeProvider([meta('p1')], { p1: ids() }));
    expect(state().playlists[0].trackIds).toEqual([]);
  });

  it('meldet den Fortschritt je Playlist', async () => {
    const seen: PlaylistSyncProgress[] = [];
    await syncPlaylists(fakeProvider([meta('p1', 'Eins'), meta('p2', 'Zwei')], { p1: ids('a'), p2: ids('b') }), {
      onProgress: (p) => seen.push(p),
    });
    expect(seen).toEqual([
      { done: 0, total: 2, current: 'Eins' },
      { done: 1, total: 2, current: 'Zwei' },
      { done: 2, total: 2, current: null },
    ]);
  });
});

describe('formatSyncSummary', () => {
  const base = { total: 3, created: 2, updated: 1, failed: 0, failures: [], skippedTracks: 0 };

  it('formuliert das Ergebnis', () => {
    expect(formatSyncSummary(base)).toBe('3 Playlists synchronisiert: 2 neu, 1 aktualisiert, 0 fehlgeschlagen.');
  });

  it('beachtet den Singular und nennt übersprungene Einträge', () => {
    expect(formatSyncSummary({ ...base, created: 1, updated: 0, failed: 1, skippedTracks: 4 })).toBe(
      '1 Playlist synchronisiert: 1 neu, 0 aktualisiert, 1 fehlgeschlagen (4 Einträge ohne Titel übersprungen).',
    );
  });
});
