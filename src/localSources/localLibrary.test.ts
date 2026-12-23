import { beforeEach, describe, expect, it } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ROOT, makeSource, resetLocalSources, scanned } from '../test/localSources';
import {
  addLocalSource,
  applyScanBatch,
  buildKnownFiles,
  isInsidePath,
  localSourceStats,
  markFilesMissing,
  markFilesRestored,
  normalizeFolderPath,
  removeLocalSource,
  touchLocalSourceScan,
} from './localLibrary';

const state = () => useCodaStore.getState();
const SRC = 'src_1';

beforeEach(() => {
  resetStore();
  resetLocalSources([makeSource()]);
});

describe('Pfade', () => {
  it('normalisiert abschließende Schrägstriche', () => {
    expect(normalizeFolderPath('/Users/a/Musik/')).toBe('/Users/a/Musik');
    expect(normalizeFolderPath('/')).toBe('/');
  });

  it('prüft Enthalten-Sein pro Pfadteil', () => {
    expect(isInsidePath('/a/Musik/iTunes', '/a/Musik')).toBe(true);
    expect(isInsidePath('/a/Musik', '/a/Musik')).toBe(true);
    expect(isInsidePath('/a/Musik2', '/a/Musik')).toBe(false);
    expect(isInsidePath('/a/x', '/')).toBe(true);
  });
});

describe('addLocalSource', () => {
  beforeEach(() => resetLocalSources([]));

  it('legt eine Quelle mit Ordnernamen als Anzeigename an', () => {
    const result = addLocalSource({ path: '/Volumes/Archiv/Musik/' });
    expect(result.status).toBe('added');
    expect(state().localSources).toHaveLength(1);
    expect(state().localSources[0]).toMatchObject({ path: '/Volumes/Archiv/Musik', name: 'Musik', lastScanAt: null });
    expect(state().localSources[0].id).toMatch(/^src_/);
  });

  it('legt denselben Ordner nicht doppelt an', () => {
    addLocalSource({ path: '/a/Musik' });
    const again = addLocalSource({ path: '/a/Musik/' });
    expect(again.status).toBe('exists');
    expect(state().localSources).toHaveLength(1);
  });

  it('erlaubt mehrere Quellen (iTunes-Ordner und externe Festplatte)', () => {
    addLocalSource({ path: '/Users/a/Music/iTunes' });
    addLocalSource({ path: '/Volumes/Extern/Musik' });
    expect(state().localSources.map((s) => s.name)).toEqual(['iTunes', 'Musik']);
  });

  it('lehnt verschachtelte Quellen in beiden Richtungen ab', () => {
    addLocalSource({ path: '/a/Musik', name: 'Alles' });
    const inside = addLocalSource({ path: '/a/Musik/Rock' });
    expect(inside).toMatchObject({ status: 'inside', other: { name: 'Alles' } });
    const contains = addLocalSource({ path: '/a' });
    expect(contains).toMatchObject({ status: 'contains', other: { name: 'Alles' } });
    expect(state().localSources).toHaveLength(1);
    // Ein Ordner mit ähnlichem Namen ist keine Verschachtelung.
    expect(addLocalSource({ path: '/a/Musik2' }).status).toBe('added');
  });
});

describe('applyScanBatch', () => {
  it('legt Titel mit allen Feldern an und merkt Pfad, Größe und Datum', () => {
    const result = applyScanBatch(
      SRC,
      [
        scanned(`${ROOT}/Band/Album/01 Eins.mp3`, {
          title: 'Eins',
          artist: 'Band',
          album: 'Album',
          albumArtist: 'Band',
          trackNumber: 1,
          discNumber: 1,
          year: 1999,
          cover: 'abc.jpg',
          size: 4242,
          mtimeMs: 1234,
        }),
      ],
      '2026-12-04T10:00:00.000Z',
    );
    expect(result).toEqual({ added: 1, updated: 0, merged: 0 });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0]).toMatchObject({
      title: 'Eins',
      artist: 'Band',
      album: 'Album',
      albumArtist: 'Band',
      trackNumber: 1,
      discNumber: 1,
      year: 1999,
      durationSec: 200,
      coverUrl: 'coda-file-cover:abc.jpg',
      sources: ['local'],
      activeSource: 'local',
      localPath: `${ROOT}/Band/Album/01 Eins.mp3`,
      localSourceId: SRC,
      fileSize: 4242,
      fileMtimeMs: 1234,
      isrc: '',
      addedAt: '2026-12-04T10:00:00.000Z',
    });
    expect(state().tracks[0].id).toMatch(/^trk_/);
    expect(state().tracks[0].missing).toBeUndefined();
  });

  it('nutzt den Dateinamen als Rückfall für fehlende Tags', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/Lena Marrow - Nachtfahrt.m4a`)]);
    expect(state().tracks[0]).toMatchObject({ title: 'Nachtfahrt', artist: 'Lena Marrow', album: '', coverUrl: '' });
  });

  it('nutzt den Album-Künstler, wenn der Künstler fehlt', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/x.mp3`, { title: 'T', albumArtist: 'Sampler' })]);
    expect(state().tracks[0].artist).toBe('Sampler');
  });

  it('legt denselben Pfad nicht doppelt an (Dedupe, auch über Batches hinweg)', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'A' }), scanned(`${ROOT}/b.mp3`, { title: 'B' })]);
    const idOfA = state().tracks[0].id;
    const second = applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'A neu', size: 2000 })]);
    expect(second).toEqual({ added: 0, updated: 1, merged: 0 });
    expect(state().tracks).toHaveLength(2);
    expect(state().tracks[0]).toMatchObject({ id: idOfA, title: 'A neu', fileSize: 2000 });
  });

  it('dedupliziert auch innerhalb eines Batches', () => {
    const result = applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`), scanned(`${ROOT}/a.mp3`, { title: 'Zweite' })]);
    expect(result.added).toBe(1);
    expect(result.updated).toBe(1);
    expect(state().tracks).toHaveLength(1);
  });

  it('behandelt identische Tags an verschiedenen Pfaden als eigene Titel', () => {
    const tags = { title: 'Lied', artist: 'Band', album: 'Album' };
    applyScanBatch(SRC, [scanned(`${ROOT}/A/lied.mp3`, tags), scanned(`${ROOT}/B/lied.mp3`, tags)]);
    expect(state().tracks).toHaveLength(2);
    expect(new Set(state().tracks.map((t) => t.localPath)).size).toBe(2);
  });

  it('aktualisiert Tags einer geänderten Datei und hebt "fehlt" auf', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Alt', year: 1990, durationSec: 100 })]);
    markFilesMissing([`${ROOT}/a.mp3`]);
    expect(state().tracks[0].missing).toBe(true);
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Neu', durationSec: 250, size: 77 })]);
    expect(state().tracks[0]).toMatchObject({ title: 'Neu', year: 1990, durationSec: 250, fileSize: 77 });
    expect(state().tracks[0].missing).toBeUndefined();
  });

  it('lässt vom Nutzer bearbeitete Felder bei einem erneuten Scan unangetastet', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Original', artist: 'Band', cover: 'c1.jpg' })]);
    const id = state().tracks[0].id;
    state().updateTrackMetadata(id, { title: 'Mein Titel', coverUrl: 'coda-cover:x#1' }, { userEdit: true });
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Original 2', artist: 'Band 2', cover: 'c2.jpg', size: 5 })]);
    expect(state().tracks[0]).toMatchObject({ title: 'Mein Titel', artist: 'Band 2', coverUrl: 'coda-cover:x#1' });
  });

  it('behält bestehende Werte, wenn ein Tag nach der Änderung fehlt', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'T', album: 'Album', year: 2001 })]);
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { size: 9 })]);
    expect(state().tracks[0]).toMatchObject({ title: 'T', album: 'Album', year: 2001 });
  });

  it('übernimmt die ISRC, wenn sie frei ist, und lässt sie bei Konflikt mit einem lokalen Titel weg', () => {
    applyScanBatch(SRC, [
      scanned(`${ROOT}/a.mp3`, { title: 'A', isrc: 'USABC1234567' }),
      scanned(`${ROOT}/b.mp3`, { title: 'B', isrc: 'USABC1234567' }),
    ]);
    expect(state().tracks).toHaveLength(2);
    expect(state().tracks[0].isrc).toBe('USABC1234567');
    expect(state().tracks[1].isrc).toBe('');
  });

  it('führt über die ISRC mit einem Spotify-Titel zusammen und ergänzt die Datei', () => {
    resetStore([
      makeTrack('sp', { isrc: 'USABC1234567', sources: ['spotify'], activeSource: 'spotify', album: '', coverUrl: '' }),
    ]);
    resetLocalSources([makeSource()]);
    const result = applyScanBatch(SRC, [
      scanned(`${ROOT}/a.mp3`, { title: 'A', album: 'Album', trackNumber: 4, isrc: 'USABC1234567', cover: 'c.jpg' }),
    ]);
    expect(result).toEqual({ added: 0, updated: 0, merged: 1 });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0]).toMatchObject({
      id: 'sp',
      sources: ['spotify', 'local'],
      activeSource: 'spotify',
      album: 'Album',
      trackNumber: 4,
      localPath: `${ROOT}/a.mp3`,
      localSourceId: SRC,
      coverUrl: 'coda-file-cover:c.jpg',
    });
    // Ein zweiter Scan derselben Datei findet den zusammengeführten Titel über den Pfad.
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { isrc: 'USABC1234567', size: 3 })]);
    expect(state().tracks).toHaveLength(1);
  });

  it('hält den laufenden Titel (currentTrack) aktuell', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Alt' })]);
    state().play(state().tracks[0]);
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'Neu', size: 5 })]);
    expect(state().currentTrack?.title).toBe('Neu');
    markFilesMissing([`${ROOT}/a.mp3`]);
    expect(state().currentTrack?.missing).toBe(true);
  });

  it('schreibt einen Batch von 500 Titeln mit genau einer Store-Änderung', () => {
    let writes = 0;
    const unsubscribe = useCodaStore.subscribe(() => {
      writes += 1;
    });
    const batch = Array.from({ length: 500 }, (_, i) => scanned(`${ROOT}/${i}.mp3`, { title: `T${i}` }));
    applyScanBatch(SRC, batch);
    unsubscribe();
    expect(writes).toBe(1);
    expect(state().tracks).toHaveLength(500);
  });

  it('ignoriert einen leeren Batch', () => {
    let writes = 0;
    const unsubscribe = useCodaStore.subscribe(() => {
      writes += 1;
    });
    expect(applyScanBatch(SRC, [])).toEqual({ added: 0, updated: 0, merged: 0 });
    unsubscribe();
    expect(writes).toBe(0);
  });
});

describe('fehlende Dateien', () => {
  beforeEach(() => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'A' }), scanned(`${ROOT}/b.mp3`, { title: 'B' })]);
  });

  it('markiert Titel als fehlend, ohne sie zu löschen', () => {
    expect(markFilesMissing([`${ROOT}/a.mp3`])).toBe(1);
    expect(state().tracks).toHaveLength(2);
    expect(state().tracks.find((t) => t.title === 'A')?.missing).toBe(true);
    expect(state().tracks.find((t) => t.title === 'B')?.missing).toBeUndefined();
    // erneutes Markieren ändert nichts
    expect(markFilesMissing([`${ROOT}/a.mp3`])).toBe(0);
  });

  it('hebt die Markierung auf, wenn die Datei wieder da ist', () => {
    markFilesMissing([`${ROOT}/a.mp3`, `${ROOT}/b.mp3`]);
    expect(markFilesRestored([`${ROOT}/a.mp3`])).toBe(1);
    expect(localSourceStats(state().tracks, SRC)).toEqual({ total: 2, missing: 1 });
  });

  it('kennt unbekannte Pfade nicht und schreibt dann nicht', () => {
    let writes = 0;
    const unsubscribe = useCodaStore.subscribe(() => {
      writes += 1;
    });
    expect(markFilesMissing(['/gibt/es/nicht.mp3'])).toBe(0);
    expect(markFilesMissing([])).toBe(0);
    unsubscribe();
    expect(writes).toBe(0);
  });

  it('liefert die bekannten Dateien für die Änderungserkennung', () => {
    markFilesMissing([`${ROOT}/b.mp3`]);
    expect(buildKnownFiles(SRC)).toEqual([
      { path: `${ROOT}/a.mp3`, size: 1000, mtimeMs: 1_700_000_000_000, missing: false },
      { path: `${ROOT}/b.mp3`, size: 1000, mtimeMs: 1_700_000_000_000, missing: true },
    ]);
    expect(buildKnownFiles('anderer')).toEqual([]);
  });
});

describe('removeLocalSource', () => {
  it('entfernt die Quelle und ihre Titel samt Verweisen und meldet die Zahl', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'A' }), scanned(`${ROOT}/b.mp3`, { title: 'B' })]);
    const [a, b] = state().tracks;
    const browserImport = makeTrack('imp'); // Datei aus dem Browser-Import, gehört nicht zur Quelle
    useCodaStore.setState((s) => ({ tracks: [...s.tracks, browserImport] }));
    const playlistId = state().createPlaylist('Liste');
    state().addTracksToPlaylist(playlistId, [a.id, b.id, 'imp']);
    state().addToQueue(a.id);
    state().play(b);

    expect(localSourceStats(state().tracks, SRC).total).toBe(2);
    const result = removeLocalSource(SRC);
    expect(result).toEqual({ removed: 2, detached: 0 });
    expect(state().localSources).toHaveLength(0);
    expect(state().tracks.map((t) => t.id)).toEqual(['imp']);
    expect(state().playlists[0].trackIds).toEqual(['imp']);
    expect(state().queue).toEqual([]);
    expect(state().contextIds).not.toContain(b.id);
    expect(state().currentTrack).toBeNull();
    expect(state().isPlaying).toBe(false);
  });

  it('zählt auch fehlende Titel mit und lässt Titel anderer Quellen unberührt', () => {
    resetLocalSources([makeSource(), makeSource({ id: 'src_2', path: '/Volumes/X', name: 'X' })]);
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`)]);
    applyScanBatch('src_2', [scanned('/Volumes/X/z.mp3')]);
    markFilesMissing([`${ROOT}/a.mp3`]);
    expect(removeLocalSource(SRC)).toEqual({ removed: 1, detached: 0 });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0].localSourceId).toBe('src_2');
    expect(state().localSources.map((s) => s.id)).toEqual(['src_2']);
  });

  it('lässt zusammengeführte Titel (z. B. Spotify) bestehen und entfernt nur die Datei', () => {
    resetStore([makeTrack('sp', { isrc: 'USABC1234567', sources: ['spotify'], activeSource: 'spotify' })]);
    resetLocalSources([makeSource()]);
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { isrc: 'USABC1234567', cover: 'c.jpg' })]);
    state().setActiveSource('sp', 'local');
    const result = removeLocalSource(SRC);
    expect(result).toEqual({ removed: 0, detached: 1 });
    expect(state().tracks).toHaveLength(1);
    const track = state().tracks[0];
    expect(track.sources).toEqual(['spotify']);
    expect(track.activeSource).toBe('spotify');
    expect(track.localPath).toBeUndefined();
    expect(track.localSourceId).toBeUndefined();
    expect(track.fileSize).toBeUndefined();
  });

  it('gibt null für eine unbekannte Quelle zurück und ändert nichts', () => {
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`)]);
    expect(removeLocalSource('nope')).toBeNull();
    expect(state().tracks).toHaveLength(1);
    expect(state().localSources).toHaveLength(1);
  });
});

describe('touchLocalSourceScan', () => {
  it('setzt den Zeitpunkt des letzten Scans', () => {
    touchLocalSourceScan(SRC, new Date('2026-12-04T08:00:00.000Z'));
    expect(state().localSources[0].lastScanAt).toBe('2026-12-04T08:00:00.000Z');
  });
});

describe('Zusammenspiel mit "Metadaten aus Dateien lesen"', () => {
  it('liest Titel aus Ordner-Quellen nicht aus IndexedDB (dafür gibt es den Scan)', async () => {
    const { rereadLocalMetadata } = await import('../adapters/localMetadata');
    applyScanBatch(SRC, [scanned(`${ROOT}/a.mp3`, { title: 'A' })]);
    useCodaStore.setState((s) => ({ tracks: [...s.tracks, makeTrack('imp', { title: 'Import' })] }));
    const summary = await rereadLocalMetadata({
      readTags: async () => {
        throw new Error('darf nicht aufgerufen werden');
      },
    });
    // Nur der Browser-Import wird geprüft (ohne Blob: "fehlt in diesem Browser"); der Ordner-Titel zählt nicht mit.
    expect(summary.total).toBe(1);
    expect(summary.missingFile).toBe(1);
  });
});
