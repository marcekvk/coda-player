import { describe, expect, it } from 'vitest';
import type { CodaPlaylist, CodaPlaylistFolder } from '../types/music';
import { playlistCountByFolder, playlistsInFolder, topLevelFolders, visibleFolderId } from './playlistFolders';

const folder = (id: string, parentId?: string | null): CodaPlaylistFolder => ({
  id,
  name: id,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...(parentId !== undefined ? { parentId } : {}),
});
const playlist = (id: string, folderId?: string | null): CodaPlaylist => ({
  id,
  name: id,
  trackIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...(folderId !== undefined ? { folderId } : {}),
});

describe('topLevelFolders', () => {
  it('liefert Ordner ohne Elternordner und solche mit unbekanntem Elternordner', () => {
    const folders = [folder('f1'), folder('f2', null), folder('f3', 'f1'), folder('f4', 'fld_weg')];
    expect(topLevelFolders(folders).map((f) => f.id)).toEqual(['f1', 'f2', 'f4']);
  });
});

describe('visibleFolderId', () => {
  const folders = [folder('f1'), folder('f2', 'f1')];
  it('kennt nur Ordner der obersten Ebene', () => {
    expect(visibleFolderId(playlist('p', 'f1'), folders)).toBe('f1');
    expect(visibleFolderId(playlist('p', 'f2'), folders)).toBeNull();
  });
  it('behandelt fehlende, null und unbekannte Ordner als Wurzel', () => {
    expect(visibleFolderId(playlist('p'), folders)).toBeNull();
    expect(visibleFolderId(playlist('p', null), folders)).toBeNull();
    expect(visibleFolderId(playlist('p', 'fld_weg'), folders)).toBeNull();
  });
});

describe('playlistsInFolder / playlistCountByFolder', () => {
  const folders = [folder('f1'), folder('f2')];
  const playlists = [playlist('a', 'f1'), playlist('b'), playlist('c', 'f1'), playlist('d', 'fld_weg')];

  it('trennt Wurzel und Ordner', () => {
    expect(playlistsInFolder(playlists, folders, null).map((p) => p.id)).toEqual(['b', 'd']);
    expect(playlistsInFolder(playlists, folders, 'f1').map((p) => p.id)).toEqual(['a', 'c']);
    expect(playlistsInFolder(playlists, folders, 'f2')).toEqual([]);
  });

  it('zählt je Ordner, auch leere', () => {
    expect([...playlistCountByFolder(playlists, folders)]).toEqual([
      ['f1', 2],
      ['f2', 0],
    ]);
  });
});
