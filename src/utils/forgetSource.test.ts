import { describe, expect, it } from 'vitest';
import type { CodaPlaylist, CodaTrack } from '../types/music';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { planSourceForget } from './forgetSource';

const track = (id: string, sources: CodaTrack['sources'], extra: Partial<CodaTrack> = {}): CodaTrack =>
  ({
    id,
    title: id,
    artist: 'A',
    album: 'B',
    durationSec: 60,
    coverUrl: '',
    sources,
    activeSource: sources[0],
    addedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  }) as CodaTrack;

const playlist = (id: string, trackIds: string[], origin?: CodaPlaylist['origin']): CodaPlaylist =>
  ({ id, name: id, trackIds, createdAt: '2026-01-01T00:00:00.000Z', ...(origin ? { origin } : {}) }) as CodaPlaylist;

describe('planSourceForget', () => {
  it('entfernt Titel, die nur aus der Quelle stammen', () => {
    const plan = planSourceForget([track('s1', ['spotify'])], [], 'spotify');
    expect([...plan.removedTrackIds]).toEqual(['s1']);
    expect(plan.tracks).toEqual([]);
  });

  it('behält Titel mit weiteren Quellen und nimmt nur die Quelle samt ihrer ID weg', () => {
    const shared = track('x', ['local', 'spotify'], { activeSource: 'spotify', sourceIds: { spotify: 'sp1' } });
    const plan = planSourceForget([shared], [], 'spotify');
    expect(plan.removedTrackIds.size).toBe(0);
    expect(plan.tracks[0]).toMatchObject({ sources: ['local'], activeSource: 'local', sourceIds: undefined });
  });

  it('Lokal vergessen: ein Titel mit weiterer Quelle verliert auch Pfad, Ordner und „Datei fehlt“', () => {
    const shared = track('x', ['local', 'spotify'], {
      localPath: '/m/x.mp3',
      localSourceId: 'src_1',
      fileSize: 1,
      fileMtimeMs: 2,
      missing: true,
    });
    const [kept] = planSourceForget([shared], [], 'local').tracks;
    expect(kept).toMatchObject({ sources: ['spotify'], activeSource: 'spotify' });
    for (const key of ['localPath', 'localSourceId', 'fileSize', 'fileMtimeMs', 'missing']) {
      expect(kept).not.toHaveProperty(key);
    }
  });

  it('lässt lokale Titel unverändert', () => {
    const local = track('l1', ['local']);
    const plan = planSourceForget([local], [], 'spotify');
    expect(plan.tracks[0]).toBe(local);
  });

  it('entfernt gespiegelte Playlists der Quelle, behält eigene und bereinigt sie um entfernte Titel', () => {
    const tracks = [track('s1', ['spotify']), track('l1', ['local'])];
    const mirrored = playlist('p-spotify', ['s1', 'l1'], { source: 'spotify', externalId: 'ext', lastSyncedAt: '2026-01-01T00:00:00.000Z' });
    const own = playlist('mine', ['s1', 'l1']);
    const plan = planSourceForget(tracks, [mirrored, own], 'spotify');
    expect([...plan.removedPlaylistIds]).toEqual(['p-spotify']);
    expect(plan.playlists.map((p) => p.id)).toEqual(['mine']);
    expect(plan.playlists[0].trackIds).toEqual(['l1']);
  });
});

describe('forgetSource im Store', () => {
  it('der laufende Titel wechselt auf die verbleibende Quelle (sonst spielt Coda weiter über die vergessene)', () => {
    const shared = track('x', ['local', 'spotify'], { activeSource: 'spotify', sourceIds: { spotify: 'sp1' } });
    resetStore([shared]);
    useCodaStore.getState().play(shared, ['x']);
    useCodaStore.getState().forgetSource('spotify');
    expect(useCodaStore.getState().currentTrack).toMatchObject({ id: 'x', sources: ['local'], activeSource: 'local' });
    expect(useCodaStore.getState().currentTrack).toBe(useCodaStore.getState().tracks[0]);
  });
});
