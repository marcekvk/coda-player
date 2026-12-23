import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { isLocalCoverRef, parseLocalCoverRef } from './localCovers';
import { loadLocalCover, loadLocalFile, saveLocalFile } from './localFileStore';
import { resolveLocalIsrc, rereadLocalMetadata } from './localMetadata';
import { mapAudioMetadata } from './localTags';
import type { AudioMetadataLike, LocalTrackInfo } from './localTags';

const state = () => useCodaStore.getState();

const tags = (common: AudioMetadataLike['common'], fileName = 'datei.mp3'): LocalTrackInfo =>
  mapAudioMetadata({ common, format: { duration: 200 } }, fileName);

/** Reader, der die vorbereiteten Ergebnisse der Reihe nach liefert (Blob-Inhalte überstehen fake-indexeddb nicht). */
const queueReader = (...results: (LocalTrackInfo | Error)[]) => {
  const queue = [...results];
  return vi.fn(async () => {
    const next = queue.shift();
    if (!next) {
      throw new Error('kein Ergebnis vorbereitet');
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
};

const localTrack = (id: string, overrides = {}) =>
  makeTrack(id, {
    isrc: '',
    album: '',
    title: 'Dateiname',
    artist: 'Unbekannter Artist',
    ...overrides,
  });

const withFile = async (id: string) => saveLocalFile(id, new Blob(['audio']));

const albumTags = (n: number, extra: AudioMetadataLike['common'] = {}) =>
  tags({
    title: `Lied ${n}`,
    artist: 'Lena Marrow',
    album: 'Nachtfahrt',
    albumArtist: 'Lena Marrow',
    trackNumber: n,
    year: 2021,
    ...extra,
  });

describe('resolveLocalIsrc', () => {
  const spotify = makeTrack('s', { isrc: 'DEABC2400001', sources: ['spotify'], activeSource: 'spotify' });
  const local = makeTrack('l', { isrc: 'DEABC2400002' });

  it('unterscheidet leer, frei, Zusammenführen und Konflikt', () => {
    expect(resolveLocalIsrc('', [spotify])).toEqual({ kind: 'none' });
    expect(resolveLocalIsrc('USXYZ2400003', [spotify, local])).toEqual({ kind: 'free', isrc: 'USXYZ2400003' });
    expect(resolveLocalIsrc('DEABC2400001', [spotify, local])).toEqual({
      kind: 'merge',
      isrc: 'DEABC2400001',
      target: spotify,
    });
    expect(resolveLocalIsrc('DEABC2400002', [spotify, local])).toEqual({
      kind: 'conflict',
      isrc: 'DEABC2400002',
    });
  });

  it('ignoriert den Titel selbst', () => {
    expect(resolveLocalIsrc('DEABC2400002', [local], 'l')).toEqual({ kind: 'free', isrc: 'DEABC2400002' });
  });

  it('führt nicht mit einem Titel zusammen, der schon eine lokale Quelle hat', () => {
    const both = makeTrack('b', { isrc: 'DEABC2400004', sources: ['spotify', 'local'] });
    expect(resolveLocalIsrc('DEABC2400004', [both]).kind).toBe('conflict');
  });
});

describe('rereadLocalMetadata', () => {
  beforeEach(() => resetStore());

  it('liest Tags neu, behält die ID und die Playlist-Zuordnung und gruppiert das Album', async () => {
    const tracks = [localTrack('rr-1'), localTrack('rr-2')];
    resetStore(tracks);
    await Promise.all(tracks.map((t) => withFile(t.id)));
    const playlistId = state().createPlaylist('Mix');
    state().addTrackToPlaylist(playlistId, 'rr-1');
    useCodaStore.setState({ queue: ['rr-2'] });

    const summary = await rereadLocalMetadata({ readTags: queueReader(albumTags(1), albumTags(2)) });

    expect(summary).toEqual({ total: 2, updated: 2, unchanged: 0, missingFile: 0, merged: 0, failed: [] });
    expect(state().tracks.map((t) => t.id)).toEqual(['rr-1', 'rr-2']);
    expect(state().tracks[0]).toMatchObject({
      title: 'Lied 1',
      artist: 'Lena Marrow',
      album: 'Nachtfahrt',
      albumArtist: 'Lena Marrow',
      trackNumber: 1,
      year: 2021,
    });
    expect(state().playlists[0].trackIds).toEqual(['rr-1']);
    expect(state().queue).toEqual(['rr-2']);
  });

  it('meldet unveränderte Titel beim zweiten Lauf', async () => {
    resetStore([localTrack('rr-3')]);
    await withFile('rr-3');
    await rereadLocalMetadata({ readTags: queueReader(albumTags(1)) });
    const second = await rereadLocalMetadata({ readTags: queueReader(albumTags(1)) });
    expect(second).toMatchObject({ updated: 0, unchanged: 1 });
  });

  it('lässt bisherige Werte stehen, wenn ein Tag fehlt', async () => {
    resetStore([localTrack('rr-4', { title: 'Alt', artist: 'Alt-Artist' })]);
    await withFile('rr-4');
    await rereadLocalMetadata({
      readTags: queueReader(mapAudioMetadata({ common: { album: 'Nur Album' }, format: {} }, 'Neu - Dateiname.mp3')),
    });
    expect(state().tracks[0]).toMatchObject({ title: 'Alt', artist: 'Alt-Artist', album: 'Nur Album' });
  });

  it('ergänzt bei Titeln mit weiterer Quelle nur leere Felder', async () => {
    resetStore([
      localTrack('rr-5', {
        title: 'Spotify-Titel',
        artist: 'Spotify-Artist',
        album: '',
        isrc: 'DEABC2400010',
        sources: ['spotify', 'local'],
        activeSource: 'spotify',
        coverUrl: 'https://example.test/c.jpg',
      }),
    ]);
    await withFile('rr-5');
    await rereadLocalMetadata({
      readTags: queueReader(albumTags(7, { isrcs: ['DEABC2400010'] })),
    });
    expect(state().tracks[0]).toMatchObject({
      title: 'Spotify-Titel',
      artist: 'Spotify-Artist',
      album: 'Nachtfahrt',
      trackNumber: 7,
      coverUrl: 'https://example.test/c.jpg',
    });
  });

  it('zählt fehlende Dateien und unlesbare Tags und läuft weiter', async () => {
    resetStore([localTrack('rr-6'), localTrack('rr-7', { title: 'Kaputt' }), localTrack('rr-8')]);
    await withFile('rr-7');
    await withFile('rr-8');
    const summary = await rereadLocalMetadata({
      readTags: queueReader(new Error('Format'), albumTags(3)),
    });
    expect(summary).toMatchObject({ total: 3, missingFile: 1, failed: ['Kaputt'], updated: 1 });
    expect(state().tracks[2].title).toBe('Lied 3');
  });

  it('prüft nur lokale Titel bzw. die angegebenen IDs und meldet den Fortschritt', async () => {
    resetStore([
      localTrack('rr-9'),
      localTrack('rr-10'),
      makeTrack('sp-only', { sources: ['spotify'], activeSource: 'spotify' }),
    ]);
    await withFile('rr-9');
    await withFile('rr-10');
    const reader = queueReader(albumTags(2));
    const onProgress = vi.fn();
    const summary = await rereadLocalMetadata({ trackIds: ['rr-10', 'sp-only'], readTags: reader, onProgress });
    expect(summary.total).toBe(1);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(state().tracks.find((t) => t.id === 'rr-9')?.album).toBe('');
    expect(onProgress).toHaveBeenLastCalledWith(1, 1);
  });

  it('speichert das eingebettete Cover als Blob und verweist darauf', async () => {
    resetStore([localTrack('rr-11')]);
    await withFile('rr-11');
    const cover = { format: 'image/png', data: new Uint8Array([1, 2, 3]) };
    await rereadLocalMetadata({ readTags: queueReader(albumTags(1, { picture: [cover] })) });
    const { coverUrl } = state().tracks[0];
    expect(isLocalCoverRef(coverUrl)).toBe(true);
    expect(parseLocalCoverRef(coverUrl)).toBe('rr-11');
    expect(await loadLocalCover('rr-11')).not.toBeNull();
  });

  it('überschreibt ein fremdes Cover (Spotify) nicht', async () => {
    resetStore([
      localTrack('rr-12', {
        sources: ['spotify', 'local'],
        activeSource: 'spotify',
        coverUrl: 'https://example.test/c.jpg',
      }),
    ]);
    await withFile('rr-12');
    const cover = { format: 'image/png', data: new Uint8Array([1]) };
    await rereadLocalMetadata({ readTags: queueReader(albumTags(1, { picture: [cover] })) });
    expect(state().tracks[0].coverUrl).toBe('https://example.test/c.jpg');
    expect(await loadLocalCover('rr-12')).toBeNull();
  });

  it('setzt eine unbelegte ISRC aus den Tags', async () => {
    resetStore([localTrack('rr-13')]);
    await withFile('rr-13');
    await rereadLocalMetadata({ readTags: queueReader(albumTags(1, { isrcs: ['de-abc-24-00020'] })) });
    expect(state().tracks[0].isrc).toBe('DEABC2400020');
  });

  it('setzt die ISRC nicht, wenn sie schon einem anderen lokalen Titel gehört', async () => {
    resetStore([localTrack('rr-14', { isrc: 'DEABC2400021' }), localTrack('rr-15')]);
    await withFile('rr-15');
    const summary = await rereadLocalMetadata({
      trackIds: ['rr-15'],
      readTags: queueReader(albumTags(1, { isrcs: ['DEABC2400021'] })),
    });
    expect(state().tracks.find((t) => t.id === 'rr-15')).toMatchObject({ isrc: '', title: 'Lied 1' });
    expect(state().tracks).toHaveLength(2);
    expect(summary.merged).toBe(0);
  });

  describe('Zusammenführen über ISRC', () => {
    const spotify = () =>
      makeTrack('rr-sp', {
        isrc: 'DEABC2400030',
        title: 'Lied 1',
        artist: 'Lena Marrow',
        album: 'Nachtfahrt',
        sources: ['spotify'],
        activeSource: 'spotify',
        sourceIds: { spotify: 'sp-id' },
        coverUrl: 'https://example.test/c.jpg',
      });

    it('hängt die Datei an den Spotify-Titel und löst den lokalen Titel samt Verweisen auf', async () => {
      resetStore([localTrack('rr-loc'), spotify()]);
      await withFile('rr-loc');
      const playlistId = state().createPlaylist('Mix');
      state().addTrackToPlaylist(playlistId, 'rr-loc');
      state().addTrackToPlaylist(playlistId, 'rr-sp'); // beide schon enthalten: keine Dublette danach
      useCodaStore.setState({ queue: ['rr-loc'], contextIds: ['rr-loc', 'rr-sp'], anchorId: 'rr-loc' });

      const summary = await rereadLocalMetadata({
        readTags: queueReader(albumTags(1, { isrcs: ['DEABC2400030'] })),
      });

      expect(summary).toMatchObject({ updated: 1, merged: 1 });
      expect(state().tracks.map((t) => t.id)).toEqual(['rr-sp']);
      expect(state().tracks[0]).toMatchObject({
        sources: ['spotify', 'local'],
        activeSource: 'spotify',
        sourceIds: { spotify: 'sp-id' },
        trackNumber: 1,
        coverUrl: 'https://example.test/c.jpg',
      });
      expect(state().playlists[0].trackIds).toEqual(['rr-sp']);
      expect(state().queue).toEqual(['rr-sp']);
      expect(state().contextIds).toEqual(['rr-sp']);
      expect(state().anchorId).toBe('rr-sp');
      expect(await loadLocalFile('rr-sp')).not.toBeNull();
      expect(await loadLocalFile('rr-loc')).toBeNull();
    });

    it('führt den gerade laufenden Titel nicht zusammen', async () => {
      resetStore([localTrack('rr-loc2'), spotify()]);
      await withFile('rr-loc2');
      state().play(state().tracks[0], ['rr-loc2']);
      const summary = await rereadLocalMetadata({
        readTags: queueReader(albumTags(1, { isrcs: ['DEABC2400030'] })),
      });
      expect(summary.merged).toBe(0);
      expect(state().tracks.map((t) => t.id)).toEqual(['rr-loc2', 'rr-sp']);
      expect(state().tracks[0].isrc).toBe('');
      expect(state().currentTrack?.id).toBe('rr-loc2');
    });
  });
});
