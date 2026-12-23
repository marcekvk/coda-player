import { beforeEach, describe, expect, it } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { fakeBridge } from '../test/localSources';
import { resetStore } from '../test/fixtures';
import type { ImportItem } from './tauriLocal';
import { importAudioFiles } from './importFiles';
import { setLocalBridge } from './scanService';
import type { ScannedTrack } from './tauriLocal';

const scanned = (path: string, overrides: Partial<ScannedTrack> = {}): ScannedTrack => ({
  path,
  size: 10,
  mtimeMs: 1,
  title: 'Song',
  artist: 'Band',
  album: 'Record',
  durationSec: 120,
  ...overrides,
});

let bridge: ReturnType<typeof fakeBridge>;

beforeEach(() => {
  resetStore([]);
  useProfileStore.setState({ libraryPath: '' });
  bridge = fakeBridge();
  setLocalBridge(bridge);
});

describe('importAudioFiles', () => {
  it('verbinden: der Titel bekommt nur den Pfad, keine Ordner-Quelle', async () => {
    const path = '/Music/Downloads/song.mp3';
    bridge.importFiles.mockResolvedValue([{ sourcePath: path, path, track: scanned(path) }]);

    const report = await importAudioFiles([path], 'link');

    expect(report).toMatchObject({ added: 1, updated: 0, failed: [] });
    expect(bridge.importFiles).toHaveBeenCalledWith([path], 'link', null);
    const track = useCodaStore.getState().tracks[0];
    expect(track.localPath).toBe(path);
    expect(track.localSourceId).toBeUndefined();
    expect(useCodaStore.getState().localSources).toHaveLength(0);
  });

  it('kopieren ohne Musikordner wird abgelehnt und ruft die Brücke nicht auf', async () => {
    const report = await importAudioFiles(['/a/x.mp3'], 'copy');
    expect(report).toEqual({ added: 0, updated: 0, failed: ['x.mp3'], noLibrary: true });
    expect(bridge.importFiles).not.toHaveBeenCalled();
  });

  it('kopieren mit Musikordner: die Titel gehören zur Ordner-Quelle des Musikordners', async () => {
    useProfileStore.setState({ libraryPath: '/Users/me/Musik' });
    const target = '/Users/me/Musik/Band/Record/song.mp3';
    bridge.importFiles.mockResolvedValue([
      { sourcePath: '/Downloads/song.mp3', path: target, track: scanned(target) },
      { sourcePath: '/Downloads/broken.mp3', error: 'unreadable' } satisfies ImportItem,
    ]);

    const report = await importAudioFiles(['/Downloads/song.mp3', '/Downloads/broken.mp3'], 'copy');

    expect(bridge.importFiles).toHaveBeenCalledWith(expect.any(Array), 'copy', '/Users/me/Musik');
    expect(report.added).toBe(1);
    expect(report.failed).toEqual(['broken.mp3']);
    const source = useCodaStore.getState().localSources[0];
    expect(source.path).toBe('/Users/me/Musik');
    expect(useCodaStore.getState().tracks[0].localSourceId).toBe(source.id);
  });
});

describe('importAudioFiles: Platte als Rückfall', () => {
  const platte = { artist: 'Lena Marrow', album: 'Nachtfahrt' };

  it('fehlen Album und Künstler in den Tags, gelten die der Platte; die Pfade stehen im Bericht', async () => {
    const path = '/Music/lied.mp3';
    bridge.importFiles.mockResolvedValue([
      { sourcePath: path, path, track: scanned(path, { album: undefined, artist: undefined, albumArtist: undefined }) },
    ]);
    const report = await importAudioFiles([path], 'link', platte);
    expect(report.paths).toEqual([path]);
    expect(useCodaStore.getState().tracks[0]).toMatchObject({ artist: 'Lena Marrow', album: 'Nachtfahrt' });
  });

  it('Tags gewinnen: vorhandene Angaben werden nicht überschrieben', async () => {
    const path = '/Music/lied.mp3';
    bridge.importFiles.mockResolvedValue([{ sourcePath: path, path, track: scanned(path, { album: 'Record', artist: 'Band' }) }]);
    await importAudioFiles([path], 'link', platte);
    expect(useCodaStore.getState().tracks[0]).toMatchObject({ artist: 'Band', album: 'Record' });
  });

  it('nur der Album-Künstler vorhanden: der Künstler wird nicht ersetzt', async () => {
    const path = '/Music/lied.mp3';
    bridge.importFiles.mockResolvedValue([
      { sourcePath: path, path, track: scanned(path, { album: undefined, artist: undefined, albumArtist: 'Sampler' }) },
    ]);
    await importAudioFiles([path], 'link', platte);
    expect(useCodaStore.getState().tracks[0]).toMatchObject({ album: 'Nachtfahrt', albumArtist: 'Sampler' });
  });
});
