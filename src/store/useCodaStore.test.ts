import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { readPersistedState, waitForHydration } from '../test/persist';
import {
  filterTracks,
  migratePersistedState,
  normalizeIsrc,
  normalizeSearchText,
  selectPlaylistTracks,
  STORE_VERSION,
  useCodaStore,
} from './useCodaStore';

const a = makeTrack('a');
const b = makeTrack('b');
const c = makeTrack('c');
const state = () => useCodaStore.getState();

describe('Hilfsfunktionen', () => {
  it('normalizeIsrc entfernt Bindestriche und Leerzeichen', () => {
    expect(normalizeIsrc(' de-abc 24 00001 ')).toBe('DEABC2400001');
  });

  it('normalizeSearchText ignoriert Groß-/Kleinschreibung und Diakritika', () => {
    expect(normalizeSearchText('  Étienne ')).toBe('etienne');
  });

  it('filterTracks filtert nach Suche und Quelle', () => {
    const spotify = makeTrack('s', { title: 'Café', sources: ['spotify'], activeSource: 'spotify' });
    const list = [a, spotify];
    expect(filterTracks(list, 'cafe', 'all')).toEqual([spotify]);
    expect(filterTracks(list, '', 'spotify')).toEqual([spotify]);
    expect(filterTracks(list, '', 'all')).toEqual(list);
    expect(filterTracks(list, 'nichts', 'all')).toEqual([]);
  });
});

describe('Bibliothek', () => {
  beforeEach(() => resetStore());

  it('legt neue Tracks an', () => {
    const result = state().addTrackToCoda({
      isrc: 'de-abc-24-00001',
      title: ' Neu ',
      artist: 'X',
      album: '',
      durationSec: 100,
      coverUrl: '',
      source: 'local',
    });
    expect(result.status).toBe('created');
    expect(state().tracks[0]).toMatchObject({ isrc: 'DEABC2400001', title: 'Neu' });
  });

  it('führt gleiche ISRCs über Quellen hinweg zusammen', () => {
    const input = {
      isrc: 'DEABC2400001',
      title: 'T',
      artist: 'A',
      album: '',
      durationSec: 10,
      coverUrl: '',
    };
    const first = state().addTrackToCoda({ ...input, source: 'local' });
    const second = state().addTrackToCoda({ ...input, source: 'spotify' });
    expect(second).toEqual({ status: 'merged', trackId: first.trackId });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0].sources).toEqual(['local', 'spotify']);
  });

  it('speichert Quell-IDs und ergänzt sie beim Zusammenführen', () => {
    const input = {
      isrc: 'DEABC2400001',
      title: 'T',
      artist: 'A',
      album: '',
      durationSec: 10,
      coverUrl: '',
    };
    state().addTrackToCoda({ ...input, source: 'local' });
    state().addTrackToCoda({ ...input, source: 'spotify', sourceId: 'sp1', coverUrl: 'http://c/1.jpg' });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0]).toMatchObject({
      sources: ['local', 'spotify'],
      sourceIds: { spotify: 'sp1' },
      coverUrl: 'http://c/1.jpg',
    });
  });

  it('erkennt denselben Titel ohne ISRC an der Quell-ID wieder (erneuter Import)', () => {
    const input = {
      isrc: '',
      title: 'T',
      artist: 'A',
      album: '',
      durationSec: 10,
      coverUrl: '',
      source: 'spotify' as const,
      sourceId: 'sp9',
    };
    const first = state().addTrackToCoda(input);
    const second = state().addTrackToCoda(input);
    expect(first.status).toBe('created');
    expect(second).toEqual({ status: 'merged', trackId: first.trackId });
    expect(state().tracks).toHaveLength(1);
  });

  it('überschreibt ein vorhandenes Cover nicht', () => {
    const input = { isrc: 'DEABC2400002', title: 'T', artist: 'A', album: '', durationSec: 1 };
    state().addTrackToCoda({ ...input, coverUrl: 'http://c/a.jpg', source: 'local' });
    state().addTrackToCoda({ ...input, coverUrl: 'http://c/b.jpg', source: 'spotify' });
    expect(state().tracks[0].coverUrl).toBe('http://c/a.jpg');
  });

  it('gleicht Tracks ohne ISRC nicht ab', () => {
    const input = { isrc: '', title: 'T', artist: 'A', album: '', durationSec: 10, coverUrl: '' };
    state().addTrackToCoda({ ...input, source: 'local' });
    state().addTrackToCoda({ ...input, source: 'local' });
    expect(state().tracks).toHaveLength(2);
  });

  it('wechselt die aktive Quelle nur auf vorhandene Quellen', () => {
    const multi = makeTrack('m', { sources: ['local', 'spotify'] });
    resetStore([multi]);
    state().setActiveSource('m', 'apple');
    expect(state().tracks[0].activeSource).toBe('local');
    state().setActiveSource('m', 'spotify');
    expect(state().tracks[0].activeSource).toBe('spotify');
  });

  it('removeTrack räumt Playlists, Warteschlange und Wiedergabe auf', () => {
    resetStore([a, b]);
    const pl = state().createPlaylist('P');
    state().addTrackToPlaylist(pl, 'a');
    state().addToQueue('a');
    state().play(a);
    state().removeTrack('a');
    expect(state().tracks.map((t) => t.id)).toEqual(['b']);
    expect(state().playlists[0].trackIds).toEqual([]);
    expect(state().queue).toEqual([]);
    expect(state().currentTrack).toBeNull();
    expect(state().isPlaying).toBe(false);
  });
});

describe('Playlists', () => {
  beforeEach(() => resetStore([a, b, c]));

  it('erstellt Playlists mit getrimmtem Namen', () => {
    const id = state().createPlaylist('  Mix  ', '  Beschreibung ');
    expect(state().playlists.find((p) => p.id === id)).toMatchObject({
      name: 'Mix',
      description: 'Beschreibung',
      trackIds: [],
    });
  });

  it('fügt Tracks ohne Dubletten und nur bekannte Tracks hinzu', () => {
    const id = state().createPlaylist('P');
    state().addTrackToPlaylist(id, 'a');
    state().addTrackToPlaylist(id, 'a');
    state().addTrackToPlaylist(id, 'gibt-es-nicht');
    state().addTrackToPlaylist('gibt-es-nicht', 'b');
    expect(state().playlists[0].trackIds).toEqual(['a']);
  });

  it('benennt um, ignoriert leere Namen und entfernt leere Beschreibungen', () => {
    const id = state().createPlaylist('Alt', 'Text');
    state().renamePlaylist(id, '  Neu ', '');
    expect(state().playlists[0].name).toBe('Neu');
    expect(state().playlists[0].description).toBeUndefined();
    state().renamePlaylist(id, '   ');
    expect(state().playlists[0].name).toBe('Neu');
  });

  it('entfernt Tracks aus der Playlist, nicht aus der Bibliothek', () => {
    const id = state().createPlaylist('P');
    state().addTrackToPlaylist(id, 'a');
    state().addTrackToPlaylist(id, 'b');
    state().removeTrackFromPlaylist(id, 'a');
    expect(state().playlists[0].trackIds).toEqual(['b']);
    expect(state().tracks).toHaveLength(3);
  });

  it('löscht Playlists', () => {
    const id = state().createPlaylist('P');
    state().removePlaylist(id);
    expect(state().playlists).toEqual([]);
  });

  it('selectPlaylistTracks liefert Playlist-Reihenfolge und überspringt unbekannte IDs', () => {
    const id = state().createPlaylist('P');
    state().addTrackToPlaylist(id, 'c');
    state().addTrackToPlaylist(id, 'a');
    useCodaStore.setState((s) => ({
      playlists: s.playlists.map((p) => ({ ...p, trackIds: [...p.trackIds, 'weg'] })),
    }));
    expect(selectPlaylistTracks(state(), id).map((t) => t.id)).toEqual(['c', 'a']);
  });
});

describe('Wiedergabe-Zustand', () => {
  beforeEach(() => resetStore([a, b, c]));

  it('clampt Fortschritt und Lautstärke', () => {
    state().play(a);
    state().seek(999);
    expect(state().progressSec).toBe(a.durationSec);
    state().seek(-5);
    expect(state().progressSec).toBe(0);
    state().setVolume(2);
    expect(state().volume).toBe(1);
    state().setVolume(-1);
    expect(state().volume).toBe(0);
  });

  it('play setzt den Fortschritt nur bei einem anderen Titel zurück', () => {
    state().play(a);
    state().setProgress(1);
    state().play(a);
    expect(state().progressSec).toBe(1);
    state().play(b);
    expect(state().progressSec).toBe(0);
  });

  it('togglePlay ohne Titel ändert nichts', () => {
    state().togglePlay();
    expect(state().isPlaying).toBe(false);
  });

  it('play löscht einen alten Wiedergabefehler', () => {
    state().setPlaybackError('kaputt');
    state().play(a);
    expect(state().playbackError).toBeNull();
  });
});

describe('Warteschlange, Weiter und Zurück', () => {
  beforeEach(() => resetStore([a, b, c]));
  const ids = ['a', 'b', 'c'];

  it('geht mit next() durch den Kontext und endet am Ende', () => {
    state().play(a, ids);
    expect(state().next()).toBe(true);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().next()).toBe(true);
    expect(state().currentTrack?.id).toBe('c');
    expect(state().next()).toBe(false);
    expect(state().currentTrack?.id).toBe('c');
  });

  it('pausiert beim automatischen Ende ohne Nachfolger', () => {
    state().play(c, ids);
    expect(state().next(true)).toBe(false);
    expect(state().isPlaying).toBe(false);
  });

  it('wiederholt bei "alle" von vorn', () => {
    useCodaStore.setState({ repeat: 'all' });
    state().play(c, ids);
    state().next();
    expect(state().currentTrack?.id).toBe('a');
  });

  it('wiederholt bei "Titel" nur automatisch denselben Titel', () => {
    useCodaStore.setState({ repeat: 'one' });
    state().play(a, ids);
    state().setProgress(2);
    expect(state().next(true)).toBe(true);
    expect(state().currentTrack?.id).toBe('a');
    expect(state().progressSec).toBe(0);
    state().next(); // manuell geht es trotzdem weiter
    expect(state().currentTrack?.id).toBe('b');
  });

  it('spielt Warteschlange zuerst und setzt danach den Kontext fort', () => {
    state().play(a, ids);
    state().addToQueue('c');
    state().next();
    expect(state().currentTrack?.id).toBe('c');
    expect(state().queue).toEqual([]);
    // Fortsetzung nach dem Kontext-Titel "a", nicht nach "c"
    state().next();
    expect(state().currentTrack?.id).toBe('b');
  });

  it('playNextInQueue stellt vor, addToQueue hängt an, removeFromQueue/clearQueue entfernen', () => {
    state().addToQueue('a');
    state().addToQueue('b');
    state().playNextInQueue('c');
    expect(state().queue).toEqual(['c', 'a', 'b']);
    state().removeFromQueue(1);
    expect(state().queue).toEqual(['c', 'b']);
    state().clearQueue();
    expect(state().queue).toEqual([]);
    state().addToQueue('unbekannt');
    expect(state().queue).toEqual([]);
  });

  it('überspringt Warteschlangen-Einträge, deren Track gelöscht wurde', () => {
    state().play(a, ids);
    useCodaStore.setState({ queue: ['weg', 'c'] });
    state().next();
    expect(state().currentTrack?.id).toBe('c');
  });

  it('previous: nach mehr als 3 s an den Anfang, sonst zum vorherigen Titel', () => {
    state().play(a, ids);
    state().next();
    state().setProgress(2);
    state().previous();
    expect(state().currentTrack?.id).toBe('a');
  });

  it('previous startet den Titel neu, wenn schon weit gespielt', () => {
    const long = makeTrack('long', { durationSec: 100 });
    resetStore([a, long]);
    state().play(a, ['a', 'long']);
    state().next();
    state().setProgress(50);
    state().previous();
    expect(state().currentTrack?.id).toBe('long');
    expect(state().progressSec).toBe(0);
  });

  it('previous am Listenanfang startet den Titel neu', () => {
    state().play(a, ids);
    state().setProgress(1);
    state().previous();
    expect(state().currentTrack?.id).toBe('a');
    expect(state().progressSec).toBe(0);
  });

  it('previous nutzt im Shuffle die Verlaufs-Liste', () => {
    useCodaStore.setState({ shuffle: true });
    state().play(a, ids);
    state().next();
    const second = state().currentTrack?.id;
    expect(second).not.toBe('a');
    state().previous();
    expect(state().currentTrack?.id).toBe('a');
  });

  it('toggleShuffle und cycleRepeat schalten durch', () => {
    state().toggleShuffle();
    expect(state().shuffle).toBe(true);
    state().cycleRepeat();
    expect(state().repeat).toBe('all');
    state().cycleRepeat();
    expect(state().repeat).toBe('one');
    state().cycleRepeat();
    expect(state().repeat).toBe('off');
  });
});

describe('Persistenz-Migration', () => {
  it('ergänzt in Version 1 die Warteschlangen-Felder', () => {
    const migrated = migratePersistedState({ tracks: [a], volume: 0.5 }, 1);
    expect(migrated).toMatchObject({
      tracks: [a],
      volume: 0.5,
      queue: [],
      contextIds: [],
      anchorId: null,
      shuffle: false,
      repeat: 'off',
    });
  });

  it('lässt Version-2-Daten unverändert und ergänzt nur neue Felder', () => {
    const migrated = migratePersistedState({ tracks: [a], volume: 0.5 }, 2);
    expect(migrated.volume).toBe(0.5);
    expect(migrated.tracks).toEqual([a]);
    expect(migrated.repeat).toBe('off');
  });

  it('entfernt in Version 4 Demo-Titel und -Playlists samt Verweisen', () => {
    const demoTrack = { ...a, id: 'trk-001' };
    const demoPlaylist = { id: 'pl-focus', name: 'Fokus', trackIds: ['trk-001', 'a'], createdAt: '2026-01-01T00:00:00.000Z' };
    const realPlaylist = { id: 'pl_real', name: 'Echt', trackIds: ['trk-001', 'a'], createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState(
      {
        tracks: [demoTrack, a],
        playlists: [demoPlaylist, realPlaylist],
        queue: ['trk-001', 'a'],
        contextIds: ['trk-001', 'a'],
        anchorId: 'trk-001',
        currentTrack: demoTrack,
        demoLibraryLoaded: true,
      },
      4,
    );
    expect(migrated.tracks).toEqual([a]);
    expect(migrated.playlists).toEqual([{ ...realPlaylist, trackIds: ['a'] }]);
    expect(migrated.queue).toEqual(['a']);
    expect(migrated.contextIds).toEqual(['a']);
    expect(migrated.anchorId).toBeNull();
    expect(migrated.currentTrack).toBeNull();
    expect('demoLibraryLoaded' in migrated).toBe(false);
  });

  it('übernimmt aktuelle Daten 1:1', () => {
    const current = { tracks: [a], queue: ['a'], repeat: 'all' };
    expect(migratePersistedState(current, STORE_VERSION)).toEqual(current);
  });

  it('hat seit der Entfernung der Demo-Daten mindestens Version 5', () => {
    expect(STORE_VERSION).toBeGreaterThanOrEqual(5);
  });

  it('lässt Playlists in Version 3 ohne Herkunft unverändert (eigene Playlists)', () => {
    const playlist = { id: 'p', name: 'Mix', trackIds: ['a'], createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState({ tracks: [a], playlists: [playlist], queue: [] }, 3);
    expect(migrated.playlists).toEqual([playlist]);
    expect(migrated.playlists[0].origin).toBeUndefined();
  });

  it('behält eine gültige Herkunft und entfernt eine beschädigte', () => {
    const origin = { source: 'spotify', externalId: 'x', lastSyncedAt: '2026-01-01T00:00:00.000Z' };
    const base = { name: 'M', trackIds: [], createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState(
      { playlists: [{ id: 'ok', ...base, origin }, { id: 'kaputt', ...base, origin: { source: 5 } }] },
      3,
    );
    expect(migrated.playlists[0].origin).toEqual(origin);
    expect('origin' in migrated.playlists[1]).toBe(false);
  });

  it('migriert von Version 1 über alle Stufen, auch ohne Playlists', () => {
    expect(migratePersistedState({ tracks: [a] }, 1)).toMatchObject({ queue: [] });
  });

  it('verträgt fehlenden Zustand', () => {
    expect(migratePersistedState(undefined, 1)).toMatchObject({ queue: [] });
  });
});

describe('upsertMirroredPlaylist', () => {
  const spotifyTrack = (id: string) => makeTrack(id, { sources: ['spotify'], activeSource: 'spotify' });
  const local = makeTrack('loc');
  beforeEach(() => resetStore([spotifyTrack('a'), spotifyTrack('b'), spotifyTrack('c'), local]));
  const base = { source: 'spotify' as const, externalId: 'ext1', name: ' Gespiegelt ' };

  it('legt eine Playlist mit Herkunft an und trimmt Name und Beschreibung', () => {
    const result = state().upsertMirroredPlaylist({
      ...base,
      description: '  Text ',
      trackIds: ['b', 'a', 'b'],
      syncedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(result.status).toBe('created');
    expect(state().playlists[0]).toMatchObject({
      id: result.playlistId,
      name: 'Gespiegelt',
      description: 'Text',
      trackIds: ['b', 'a'],
      origin: { source: 'spotify', externalId: 'ext1', lastSyncedAt: '2026-12-01T00:00:00.000Z' },
    });
  });

  it('aktualisiert bei gleicher Herkunft dieselbe Playlist und entfernt die Beschreibung, wenn die Quelle keine mehr hat', () => {
    const first = state().upsertMirroredPlaylist({ ...base, description: 'alt', trackIds: ['a', 'b'] });
    const second = state().upsertMirroredPlaylist({ ...base, name: 'Neu', trackIds: ['c', 'a'] });
    expect(second).toEqual({ status: 'updated', playlistId: first.playlistId, newlyGone: 1 });
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0]).toMatchObject({ name: 'Neu', trackIds: ['c', 'a', 'b'], goneTrackIds: ['b'] });
    expect(state().playlists[0].description).toBeUndefined();
  });

  it('behält fehlende Titel gekennzeichnet; entfernt der Nutzer sie selbst, bleiben sie weg', () => {
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a', 'b'] });
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a'] });
    expect(state().playlists[0]).toMatchObject({ trackIds: ['a', 'b'], goneTrackIds: ['b'] });
    state().removeTrackFromPlaylist(state().playlists[0].id, 'b');
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a'] });
    expect(state().playlists[0].trackIds).toEqual(['a']);
    expect(state().playlists[0]).not.toHaveProperty('goneTrackIds');
    expect(state().tracks.map((t) => t.id)).toEqual(['a', 'b', 'c', 'loc']);
  });

  it('behält lokale Titel, die der Nutzer der gespiegelten Playlist hinzugefügt hat', () => {
    const { playlistId } = state().upsertMirroredPlaylist({ ...base, trackIds: ['a', 'b'] });
    state().addTrackToPlaylist(playlistId, 'loc');
    state().upsertMirroredPlaylist({ ...base, trackIds: ['c'] });
    expect(state().playlists[0].trackIds).toEqual(['a', 'b', 'c', 'loc']);
  });

  it('Zusammenführen überträgt die Kennzeichnung auf den Zieltitel', () => {
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a', 'b'] });
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a'] });
    state().mergeTrackInto('b', 'loc');
    expect(state().playlists[0]).toMatchObject({ trackIds: ['a', 'loc'], goneTrackIds: ['loc'] });
    state().mergeTrackInto('loc', 'a');
    expect(state().playlists[0]).toMatchObject({ trackIds: ['a'], goneTrackIds: [] });
  });

  it('wird mit Herkunft persistiert', async () => {
    await waitForHydration(); // Schreiben ist bis zur Hydration gesperrt
    state().upsertMirroredPlaylist({ ...base, trackIds: ['a'] });
    const stored = await readPersistedState<{ playlists: { origin?: { externalId: string } }[] }>();
    expect(stored?.version).toBe(STORE_VERSION);
    expect(stored?.state.playlists[0].origin?.externalId).toBe('ext1');
  });
});

describe('Album-Metadaten', () => {
  beforeEach(() => resetStore());

  const input = {
    isrc: '',
    title: 'Nachtfahrt',
    artist: 'Lena Marrow',
    album: 'Nachtfahrt',
    durationSec: 200,
    coverUrl: '',
    source: 'local' as const,
  };

  it('legt optionale Album-Felder an und verwirft ungültige Werte', () => {
    const { trackId } = state().addTrackToCoda({
      ...input,
      albumArtist: ' Lena Marrow ',
      trackNumber: 3,
      discNumber: 0,
      year: 2021,
    });
    const track = state().tracks.find((t) => t.id === trackId);
    expect(track).toMatchObject({ albumArtist: 'Lena Marrow', trackNumber: 3, year: 2021 });
    expect(track).not.toHaveProperty('discNumber');
  });

  it('ergänzt beim Zusammenführen leere Album-Felder, überschreibt aber nichts', () => {
    state().addTrackToCoda({
      ...input,
      isrc: 'DEABC2400001',
      album: '',
      source: 'spotify',
      sourceId: 'sp1',
    });
    state().addTrackToCoda({ ...input, isrc: 'DEABC2400001', trackNumber: 4, year: 2020 });
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0]).toMatchObject({
      album: 'Nachtfahrt',
      trackNumber: 4,
      year: 2020,
      sources: ['spotify', 'local'],
    });
    state().addTrackToCoda({ ...input, isrc: 'DEABC2400001', album: 'Anderes Album', trackNumber: 9 });
    expect(state().tracks[0]).toMatchObject({ album: 'Nachtfahrt', trackNumber: 4 });
  });

  it('hängt Titelnummer einer Compilation nicht an ein abweichendes Spotify-Album', () => {
    state().addTrackToCoda({
      ...input,
      isrc: 'DEABC2400001',
      album: 'Original',
      source: 'spotify',
      sourceId: 'sp1',
    });
    state().addTrackToCoda({ ...input, isrc: 'DEABC2400001', album: 'Best Of', trackNumber: 12 });
    expect(state().tracks[0].album).toBe('Original');
    expect(state().tracks[0].trackNumber).toBeUndefined();
  });

  it('updateTrackMetadata ändert nur gesetzte Felder, behält die ID und aktualisiert currentTrack', () => {
    resetStore([a, b]);
    state().play(a, ['a', 'b']);
    expect(state().updateTrackMetadata('a', { album: ' Neu ', year: 1999, title: undefined })).toBe(true);
    expect(state().tracks[0]).toMatchObject({ id: 'a', title: 'Titel a', album: 'Neu', year: 1999 });
    expect(state().currentTrack).toMatchObject({ id: 'a', album: 'Neu' });
    expect(state().updateTrackMetadata('a', { album: 'Neu' })).toBe(false);
    expect(state().updateTrackMetadata('gibt-es-nicht', { album: 'X' })).toBe(false);
  });

  it('updateTrackMetadata normalisiert die ISRC', () => {
    resetStore([a]);
    state().updateTrackMetadata('a', { isrc: 'de-abc-24-00001' });
    expect(state().tracks[0].isrc).toBe('DEABC2400001');
  });

  it('mergeTrackInto biegt Verweise um, ohne Dubletten in Playlists, und entfernt den Titel', () => {
    resetStore([a, b, c]);
    const playlistId = state().createPlaylist('Mix');
    state().addTrackToPlaylist(playlistId, 'a');
    state().addTrackToPlaylist(playlistId, 'b');
    state().addTrackToPlaylist(playlistId, 'c');
    useCodaStore.setState({
      queue: ['a', 'c'],
      contextIds: ['a', 'b', 'c'],
      history: ['a'],
      anchorId: 'a',
    });
    state().mergeTrackInto('a', 'b');
    expect(state().tracks.map((t) => t.id)).toEqual(['b', 'c']);
    expect(state().playlists[0].trackIds).toEqual(['b', 'c']);
    expect(state().queue).toEqual(['b', 'c']);
    expect(state().contextIds).toEqual(['b', 'c']);
    expect(state().history).toEqual(['b']);
    expect(state().anchorId).toBe('b');
  });

  it('mergeTrackInto ignoriert unbekannte IDs und denselben Titel', () => {
    resetStore([a, b]);
    state().mergeTrackInto('a', 'a');
    state().mergeTrackInto('a', 'x');
    state().mergeTrackInto('x', 'a');
    expect(state().tracks).toHaveLength(2);
  });

  it('Album-Felder sind optional und brauchen keine eigene Migration', () => {
    const migrated = migratePersistedState({ tracks: [a] }, 5);
    expect(migrated.tracks).toEqual([a]);
  });
});
