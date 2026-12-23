import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../i18n';
import { makeTrack, resetStore } from '../test/fixtures';
import { applyBackup, buildBackup, parseBackup, serializeBackup } from './backup';
import { reconcilePersisted, toPersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const tracks = ['a', 'b', 'c', 'd'].map((id) => makeTrack(id));
const favorites = () => state().playlists.find((p) => p.id === state().favoritesPlaylistId);

afterEach(() => setActiveLocale('de'));
beforeEach(() => {
  resetStore(tracks);
});

describe('Like: Playlist "Lieblingslieder"', () => {
  it('legt die Playlist beim ersten Like an (Name der Sprache, ohne Herkunft, im Wurzelordner) und merkt die ID', () => {
    expect(state().playlists).toEqual([]);
    expect(state().toggleLike('a')).toBe(true);
    expect(state().playlists).toHaveLength(1);
    expect(favorites()).toMatchObject({ name: 'Lieblingslieder', trackIds: ['a'] });
    expect(favorites()?.origin).toBeUndefined();
    expect(favorites()?.folderId ?? null).toBeNull();
    expect(state().favoritesPlaylistId).toBe(state().playlists[0].id);
  });

  it('der Name folgt der aktiven Sprache beim Anlegen', () => {
    setActiveLocale('en');
    state().toggleLike('a');
    expect(favorites()?.name).toBe('Favorite songs');
  });

  it('Toggle: zweiter Klick nimmt den Titel wieder heraus, die Playlist bleibt', () => {
    state().toggleLike('a');
    state().toggleLike('b');
    expect(state().toggleLike('a')).toBe(false);
    expect(favorites()?.trackIds).toEqual(['b']);
    expect(state().playlists).toHaveLength(1);
    expect(state().toggleLike('a')).toBe(true);
    expect(favorites()?.trackIds).toEqual(['b', 'a']);
  });

  it('ein unbekannter Titel wird nicht geliked und legt keine Playlist an', () => {
    expect(state().toggleLike('gibt-es-nicht')).toBe(false);
    expect(state().playlists).toEqual([]);
    expect(state().favoritesPlaylistId).toBeNull();
  });

  it('gelöschte Playlist: die ID entfällt, der nächste Like legt sie neu an (neue ID, nur der neue Titel)', () => {
    state().toggleLike('a');
    const first = state().favoritesPlaylistId!;
    state().removePlaylist(first);
    expect(state().favoritesPlaylistId).toBeNull();
    expect(state().toggleLike('b')).toBe(true);
    expect(state().favoritesPlaylistId).not.toBe(first);
    expect(favorites()?.trackIds).toEqual(['b']);
    expect(state().playlists).toHaveLength(1);
  });

  it('veraltete ID (Playlist fehlt, z. B. nach Import) wird beim nächsten Like repariert', () => {
    useCodaStore.setState({ favoritesPlaylistId: 'pl_weg' });
    expect(state().toggleLike('a')).toBe(true);
    expect(state().favoritesPlaylistId).not.toBe('pl_weg');
    expect(favorites()?.trackIds).toEqual(['a']);
  });

  it('Umbenennen ändert nichts: die ID bleibt die Playlist', () => {
    state().toggleLike('a');
    state().renamePlaylist(state().favoritesPlaylistId!, 'Meine Herzen');
    state().toggleLike('b');
    expect(state().playlists).toHaveLength(1);
    expect(favorites()).toMatchObject({ name: 'Meine Herzen', trackIds: ['a', 'b'] });
  });

  it('ist eine normale Playlist: Ordner und Löschen wie jede andere', () => {
    state().toggleLike('a');
    const folder = state().createFolder('Mix');
    state().movePlaylistToFolder(state().favoritesPlaylistId!, folder);
    expect(favorites()?.folderId).toBe(folder);
  });
});

describe('Album-Like = Lieblingsalben (eigene Liste)', () => {
  it('Like am Album legt es in die Liste "Lieblingsalben", nicht in die Playlist "Lieblingslieder"', () => {
    expect(state().toggleFavoriteAlbum('k1')).toBe(true);
    expect(state().favoriteAlbumKeys).toEqual(['k1']);
    expect(state().playlists).toEqual([]);
    expect(state().favoritesPlaylistId).toBeNull();
  });

  it('erneuter Klick nimmt es wieder heraus (Umschalter); die Reihenfolge der übrigen bleibt', () => {
    state().toggleFavoriteAlbum('k1');
    state().toggleFavoriteAlbum('k2');
    state().toggleFavoriteAlbum('k3');
    expect(state().toggleFavoriteAlbum('k2')).toBe(false);
    expect(state().favoriteAlbumKeys).toEqual(['k1', 'k3']);
  });

  it('berührt die Titel-Likes nicht: Lieblingslieder bleiben, wie sie sind', () => {
    state().toggleLike('a');
    state().toggleFavoriteAlbum('k1');
    state().toggleFavoriteAlbum('k1');
    expect(favorites()?.trackIds).toEqual(['a']);
  });

  it('"Ohne Album" und leere Schlüssel werden nicht gemerkt', () => {
    expect(state().toggleFavoriteAlbum('no-album')).toBe(false);
    expect(state().toggleFavoriteAlbum('')).toBe(false);
    expect(state().favoriteAlbumKeys).toEqual([]);
  });
});

describe('favoriteAlbumKeys: Persistenz, Bereinigung und Sicherung', () => {
  it('ist Teil des persistierten Zustands und überlebt Sicherung und Import', () => {
    state().toggleFavoriteAlbum('k1');
    state().toggleFavoriteAlbum('k2');
    expect(toPersistedState(state()).favoriteAlbumKeys).toEqual(['k1', 'k2']);
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.favoriteAlbumKeys).toEqual(['k1', 'k2']);
      useCodaStore.setState({ favoriteAlbumKeys: [] });
      applyBackup(parsed.state);
      expect(state().favoriteAlbumKeys).toEqual(['k1', 'k2']);
    }
  });

  it('wird beim Laden bereinigt: fehlend = leer, kaputte Einträge und Dubletten fallen weg', () => {
    expect(reconcilePersisted({}).favoriteAlbumKeys).toEqual([]);
    expect(reconcilePersisted({ favoriteAlbumKeys: 'x' }).favoriteAlbumKeys).toEqual([]);
    expect(reconcilePersisted({ favoriteAlbumKeys: ['a', 'a', '', 5, null, 'no-album', 'b'] }).favoriteAlbumKeys).toEqual(['a', 'b']);
  });

  it('eine Sicherung ohne das Feld (älterer Stand) ergibt eine leere Liste', () => {
    const backup = buildBackup();
    const { favoriteAlbumKeys: _gone, ...rest } = backup.state;
    const parsed = parseBackup(JSON.stringify({ ...backup, state: rest }));
    expect(parsed.ok && parsed.state.favoriteAlbumKeys).toEqual([]);
  });
});

describe('Like: nichts geht an Quellen', () => {
  it('weder fetch noch Spotify-Aufrufe (Netz ist in Tests gesperrt; hier wird zusätzlich gezählt)', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const spotify = makeTrack('sp', { sources: ['spotify'], activeSource: 'spotify', sourceIds: { spotify: 'sp1' } });
    useCodaStore.setState({ tracks: [...tracks, spotify] });
    state().toggleLike('sp');
    state().toggleFavoriteAlbum('k1');
    state().toggleLike('sp');
    expect(fetchMock).not.toHaveBeenCalled();
    // Die Playlist ist rein lokal: keine Herkunft, kein Quellbezug.
    expect(favorites()?.origin).toBeUndefined();
  });
});

describe('favoritesPlaylistId: Persistenz und Sicherung', () => {
  it('ist Teil des persistierten Zustands und der Sicherung (Roundtrip)', () => {
    state().toggleLike('a');
    const id = state().favoritesPlaylistId;
    expect(toPersistedState(state()).favoritesPlaylistId).toBe(id);
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.favoritesPlaylistId).toBe(id);
      useCodaStore.setState({ favoritesPlaylistId: null, playlists: [] });
      applyBackup(parsed.state);
      expect(state().favoritesPlaylistId).toBe(id);
      expect(favorites()?.trackIds).toEqual(['a']);
    }
  });

  it('eine Sicherung ohne das Feld (älterer Stand) ergibt null; ungültige Werte werden verworfen', () => {
    expect(reconcilePersisted({}).favoritesPlaylistId).toBeNull();
    expect(reconcilePersisted({ favoritesPlaylistId: 42 }).favoritesPlaylistId).toBeNull();
    expect(reconcilePersisted({ favoritesPlaylistId: '' }).favoritesPlaylistId).toBeNull();
    expect(reconcilePersisted({ favoritesPlaylistId: 'pl_1' }).favoritesPlaylistId).toBe('pl_1');
  });

  it('kein Versionssprung: das Feld ist optional', async () => {
    const { STORE_VERSION } = await import('./useCodaStore');
    expect(STORE_VERSION).toBe(6);
  });
});
