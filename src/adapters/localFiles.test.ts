import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { isLocalCoverRef } from './localCovers';
import { LocalFileAdapter } from './localFileAdapter';
import { deleteLocalFile, loadLocalCover, loadLocalFile, saveLocalFile } from './localFileStore';
import { importLocalFiles, parseFileName } from './localImport';
import type { ImportDeps } from './localImport';
import { mapAudioMetadata } from './localTags';
import type { AudioMetadataLike } from './localTags';

describe('parseFileName', () => {
  it('trennt "Artist - Titel"', () => {
    expect(parseFileName('Lena Marrow - Nachtfahrt.mp3')).toEqual({
      artist: 'Lena Marrow',
      title: 'Nachtfahrt',
    });
  });

  it('teilt nur am ersten " - "', () => {
    expect(parseFileName('A - B - C.flac')).toEqual({ artist: 'A', title: 'B - C' });
  });

  it('nutzt sonst den Dateinamen als Titel und ersetzt Unterstriche', () => {
    expect(parseFileName('mein_lied.wav')).toEqual({
      artist: 'Unbekannter Artist',
      title: 'mein lied',
    });
  });

  it('verträgt Bindestriche ohne Leerzeichen und leere Teile', () => {
    expect(parseFileName('Drei-Sekunden.mp3').title).toBe('Drei-Sekunden');
    expect(parseFileName(' - Nur Titel.mp3').artist).toBe('Unbekannter Artist');
  });
});

describe('localFileStore (IndexedDB)', () => {
  it('speichert, lädt und löscht Dateien', async () => {
    const blob = new Blob(['audio'], { type: 'audio/wav' });
    await saveLocalFile('trk-1', blob);
    const loaded = await loadLocalFile('trk-1');
    expect(loaded).not.toBeNull();
    await deleteLocalFile('trk-1');
    expect(await loadLocalFile('trk-1')).toBeNull();
  });

  it('liefert null für unbekannte Tracks', async () => {
    expect(await loadLocalFile('gibt-es-nicht')).toBeNull();
  });
});

describe('LocalFileAdapter', () => {
  it('meldet fehlende Datei mit verständlicher Meldung', async () => {
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(makeTrack('ohne-datei'))).rejects.toThrow(/keine lokale Datei/);
    expect(adapter.getSnapshot().trackId).toBeNull();
  });

  it('spielt nur Tracks mit lokaler Quelle', async () => {
    const adapter = new LocalFileAdapter();
    const spotifyOnly = makeTrack('s', { sources: ['spotify'], activeSource: 'spotify' });
    expect(adapter.canPlay(spotifyOnly)).toBe(false);
    await expect(adapter.play(spotifyOnly)).rejects.toThrow();
  });

  it('clampt die Lautstärke ohne geladene Datei', () => {
    const adapter = new LocalFileAdapter();
    adapter.setVolume(5);
    expect(adapter.getSnapshot().volume).toBe(1);
  });
});

describe('importLocalFiles', () => {
  const state = () => useCodaStore.getState();
  const audio = (name: string) => new File(['audio'], name, { type: 'audio/mpeg' });
  const deps = (common: AudioMetadataLike['common'] | Error, duration: number | Error = 200): ImportDeps => ({
    readTags: async (_blob, fileName) => {
      if (common instanceof Error) {
        throw common;
      }
      return mapAudioMetadata({ common, format: {} }, fileName);
    },
    readDurationSec: async () => {
      if (duration instanceof Error) {
        throw duration;
      }
      return duration;
    },
  });

  beforeEach(() => resetStore());

  it('übernimmt Album, Nummer, Jahr und Album-Künstler aus den Tags', async () => {
    const summary = await importLocalFiles(
      [audio('01.mp3')],
      deps({
        title: 'Nachtfahrt',
        artist: 'Lena Marrow',
        album: 'Nachtfahrt',
        albumArtist: 'Lena Marrow',
        trackNumber: 1,
        year: 2021,
      }),
    );
    expect(summary).toMatchObject({ added: 1, failed: [] });
    expect(state().tracks[0]).toMatchObject({
      title: 'Nachtfahrt',
      artist: 'Lena Marrow',
      album: 'Nachtfahrt',
      albumArtist: 'Lena Marrow',
      trackNumber: 1,
      year: 2021,
      durationSec: 200,
      sources: ['local'],
    });
    expect(await loadLocalFile(state().tracks[0].id)).not.toBeNull();
  });

  it('nutzt den Dateinamen nur als Rückfall, auch wenn die Tags unlesbar sind', async () => {
    await importLocalFiles([audio('Lena Marrow - Nachtfahrt.mp3')], deps(new Error('kaputt')));
    expect(state().tracks[0]).toMatchObject({ title: 'Nachtfahrt', artist: 'Lena Marrow', album: '' });
  });

  it('speichert das Cover als Blob in IndexedDB und setzt einen Verweis statt eines Data-URLs', async () => {
    await importLocalFiles(
      [audio('01.mp3')],
      deps({ title: 'T', artist: 'A', picture: [{ format: 'image/jpeg', data: new Uint8Array([1, 2, 3]) }] }),
    );
    const [track] = state().tracks;
    expect(isLocalCoverRef(track.coverUrl)).toBe(true);
    expect(track.coverUrl).not.toMatch(/^data:/);
    expect(await loadLocalCover(track.id)).not.toBeNull();
  });

  it('setzt die ISRC aus den Tags', async () => {
    await importLocalFiles([audio('01.mp3')], deps({ title: 'T', artist: 'A', isrcs: ['de-abc-24-00001'] }));
    expect(state().tracks[0].isrc).toBe('DEABC2400001');
  });

  it('führt über die ISRC mit einem Spotify-Titel zusammen und legt die Datei unter dessen ID ab', async () => {
    const spotify = makeTrack('imp-sp', {
      isrc: 'DEABC2400001',
      sources: ['spotify'],
      activeSource: 'spotify',
      album: '',
    });
    resetStore([spotify]);
    const summary = await importLocalFiles(
      [audio('01.mp3')],
      deps({ title: 'T', artist: 'A', album: 'Nachtfahrt', trackNumber: 2, isrcs: ['DEABC2400001'] }),
    );
    expect(summary.added).toBe(1);
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0]).toMatchObject({
      id: 'imp-sp',
      sources: ['spotify', 'local'],
      album: 'Nachtfahrt',
      trackNumber: 2,
    });
    expect(await loadLocalFile('imp-sp')).not.toBeNull();
  });

  it('legt bei gleicher ISRC eines lokalen Titels einen eigenen Titel ohne ISRC an', async () => {
    resetStore([makeTrack('imp-loc', { isrc: 'DEABC2400001' })]);
    await importLocalFiles([audio('02.mp3')], deps({ title: 'T', artist: 'A', isrcs: ['DEABC2400001'] }));
    expect(state().tracks).toHaveLength(2);
    expect(state().tracks[0].isrc).toBe('DEABC2400001');
    expect(state().tracks[1].isrc).toBe('');
  });

  it('nutzt die Tag-Dauer, wenn das Audio-Element die Datei nicht lesen kann', async () => {
    const withDuration: ImportDeps = {
      readTags: async (_blob, fileName) =>
        mapAudioMetadata({ common: { title: 'T' }, format: { duration: 12.3 } }, fileName),
      readDurationSec: async () => {
        throw new Error('Zeitüberschreitung');
      },
    };
    await importLocalFiles([audio('a.mp3')], withDuration);
    expect(state().tracks[0].durationSec).toBe(13);
  });

  it('meldet Dateien ohne bestimmbare Dauer und Nicht-Audio als fehlgeschlagen', async () => {
    const summary = await importLocalFiles(
      [audio('kaputt.mp3'), new File(['x'], 'notizen.txt', { type: 'text/plain' })],
      deps({ title: 'T' }, new Error('Nicht lesbar')),
    );
    expect(summary).toMatchObject({ added: 0, failed: ['kaputt.mp3', 'notizen.txt'], trackIds: [] });
    expect(state().tracks).toHaveLength(0);
  });

  it('importiert mehrere Dateien eines Albums nacheinander', async () => {
    const read = vi.fn(async (_blob: Blob, fileName: string) =>
      mapAudioMetadata(
        { common: { title: fileName, artist: 'A', album: 'Album', trackNumber: Number(fileName[0]) }, format: {} },
        fileName,
      ),
    );
    await importLocalFiles([audio('1.mp3'), audio('2.mp3')], {
      readTags: read,
      readDurationSec: async () => 100,
    });
    expect(state().tracks.map((t) => t.trackNumber)).toEqual([1, 2]);
    expect(new Set(state().tracks.map((t) => t.album))).toEqual(new Set(['Album']));
  });
});

describe('importLocalFiles: Platte als Rückfall ("Audiodateien hinzufügen")', () => {
  const state = () => useCodaStore.getState();
  const audio = (name: string) => new File(['audio'], name, { type: 'audio/mpeg' });
  const deps = (common: AudioMetadataLike['common']): ImportDeps => ({
    readTags: async (_blob, fileName) => mapAudioMetadata({ common, format: {} }, fileName),
    readDurationSec: async () => 200,
  });
  const platte = { artist: 'Lena Marrow', album: 'Nachtfahrt' };

  beforeEach(() => resetStore());

  it('ohne Album- und Künstler-Tags gelten Album und Künstler der Platte; die Titel-IDs werden gemeldet', async () => {
    const summary = await importLocalFiles([audio('01 Lied.mp3')], deps({ title: 'Lied' }), platte);
    expect(summary.added).toBe(1);
    expect(summary.trackIds).toEqual([state().tracks[0].id]);
    expect(state().tracks[0]).toMatchObject({ title: 'Lied', artist: 'Lena Marrow', album: 'Nachtfahrt' });
  });

  it('Tags gewinnen: vorhandenes Album und vorhandener Künstler bleiben', async () => {
    await importLocalFiles([audio('a.mp3')], deps({ title: 'Lied', artist: 'Andere', album: 'Anderes Album' }), platte);
    expect(state().tracks[0]).toMatchObject({ artist: 'Andere', album: 'Anderes Album' });
  });

  it('nur fehlendes Album: der Künstler aus den Tags bleibt, das Album kommt von der Platte', async () => {
    await importLocalFiles([audio('a.mp3')], deps({ title: 'Lied', artist: 'Andere' }), platte);
    expect(state().tracks[0]).toMatchObject({ artist: 'Andere', album: 'Nachtfahrt' });
  });

  it('ohne Platte bleibt alles wie bisher (kein Album)', async () => {
    await importLocalFiles([audio('a.mp3')], deps({ title: 'Lied' }));
    expect(state().tracks[0].album).toBe('');
  });
});
