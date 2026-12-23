import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { setActiveLocale } from '../i18n';
import {
  NO_ALBUM_KEY,
  albumContextIds,
  albumDiscs,
  albumDuration,
  albumKey,
  albumPlayRequest,
  artistDiffers,
  compareAlbumTracks,
  findAlbum,
  formatAlbumDuration,
  groupTracksByAlbum,
  groupTracksByAlbumCached,
  playlistMosaic,
  shuffledAlbumRequest,
  sortAlbumTracks,
  trackNumberLabel,
} from './albums';

const t = (id: string, overrides = {}) => makeTrack(id, { album: 'Nachtfahrt', artist: 'Lena', ...overrides });

describe('groupTracksByAlbum', () => {
  it('gruppiert nach Album und sortiert Titel nach Nummer, dann Titel', () => {
    const groups = groupTracksByAlbum([
      t('c', { title: 'C', trackNumber: 3 }),
      t('a', { title: 'A', trackNumber: 1 }),
      t('x', { title: 'Zebra' }),
      t('w', { title: 'Alpha' }),
      t('b', { title: 'B', trackNumber: 2 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].tracks.map((x) => x.id)).toEqual(['a', 'b', 'c', 'w', 'x']);
  });

  it('sortiert Discs vor Titelnummern', () => {
    const groups = groupTracksByAlbum([
      t('d2t1', { discNumber: 2, trackNumber: 1 }),
      t('d1t2', { discNumber: 1, trackNumber: 2 }),
      t('d1t1', { trackNumber: 1 }),
    ]);
    expect(groups[0].tracks.map((x) => x.id)).toEqual(['d1t1', 'd1t2', 'd2t1']);
  });

  it('nutzt den Album-Künstler vor dem Künstler', () => {
    const groups = groupTracksByAlbum([
      t('a', { artist: 'Lena', albumArtist: 'Various' , album: 'Mix'}),
      t('b', { artist: 'Tom', albumArtist: 'Various' , album: 'Mix'}),
      t('c', { artist: 'Lena', album: 'Mix' }),
    ]);
    expect(groups).toHaveLength(2);
    const various = groups.find((g) => g.artist === 'Various');
    expect(various?.tracks.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });

  it('trennt gleiche Albumnamen verschiedener Künstler, ignoriert Groß-/Kleinschreibung und Diakritika', () => {
    const groups = groupTracksByAlbum([
      t('a', { artist: 'Lena', album: 'Greatest Hits' }),
      t('b', { artist: 'Tom', album: 'Greatest Hits' }),
      t('c', { artist: 'LENA', album: 'greatest hits' }),
      t('d', { artist: 'René', album: 'Été' }),
      t('e', { artist: 'rene', album: 'ete' }),
    ]);
    expect(groups.map((g) => g.tracks.length).sort()).toEqual([1, 2, 2]);
  });

  it('sammelt Titel ohne Album in "Ohne Album" am Ende', () => {
    const groups = groupTracksByAlbum([
      t('a', { album: '', artist: 'Zed' }),
      t('b', { album: '  ', artist: 'Ann' }),
      t('c', { album: 'Alpha', artist: 'Zed' }),
    ]);
    expect(groups.map((g) => g.title)).toEqual(['Alpha', 'Ohne Album']);
    const none = groups[1];
    expect(none).toMatchObject({ key: NO_ALBUM_KEY, isNoAlbum: true, artist: '' });
    expect(none.tracks.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });

  it('sortiert Alben nach Künstler und Name und liefert Jahr und erstes Cover', () => {
    const groups = groupTracksByAlbum([
      t('a', { artist: 'Zed', album: 'Beta', year: 2010 }),
      t('b', { artist: 'Ann', album: 'Zeta', year: 2005, coverUrl: '' }),
      t('c', { artist: 'Ann', album: 'Zeta', year: 2003, coverUrl: 'https://example.test/c.jpg', trackNumber: 2 }),
      t('d', { artist: 'Ann', album: 'Alpha' }),
    ]);
    expect(groups.map((g) => `${g.artist}/${g.title}`)).toEqual(['Ann/Alpha', 'Ann/Zeta', 'Zed/Beta']);
    const zeta = groups[1];
    expect(zeta).toMatchObject({ year: 2003, coverUrl: 'https://example.test/c.jpg' });
    expect(groups[0].year).toBeUndefined();
    expect(groups[0].coverUrl).toBe('');
  });

  it('verändert die Eingabe nicht und liefert bei leerer Liste nichts', () => {
    const input = [t('b', { trackNumber: 2 }), t('a', { trackNumber: 1 })];
    groupTracksByAlbum(input);
    expect(input.map((x) => x.id)).toEqual(['b', 'a']);
    expect(groupTracksByAlbum([])).toEqual([]);
  });
});

describe('albumKey / compareAlbumTracks', () => {
  it('ist über Schreibweisen stabil', () => {
    expect(albumKey({ album: ' Été ', artist: 'René', albumArtist: undefined })).toBe(
      albumKey({ album: 'ete', artist: 'rene', albumArtist: undefined }),
    );
  });

  it('sortiert stabil über die ID, wenn alles gleich ist', () => {
    expect(compareAlbumTracks(t('a', { title: 'X' }), t('b', { title: 'X' }))).toBeLessThan(0);
  });
});

describe('Album-Reihenfolge, Kontext und Dauer', () => {
  const album = [
    t('d2t1', { discNumber: 2, trackNumber: 1, durationSec: 100 }),
    t('d1t2', { discNumber: 1, trackNumber: 2, durationSec: 200 }),
    t('d1t1', { trackNumber: 1, durationSec: 300 }),
    t('loose', { title: 'Zeta', durationSec: Number.NaN }),
  ];

  it('sortiert nach Disc und Titelnummer, Titel ohne Nummer ans Ende der Disc, ohne die Eingabe zu ändern', () => {
    expect(sortAlbumTracks(album).map((x) => x.id)).toEqual(['d1t1', 'd1t2', 'loose', 'd2t1']);
    expect(album[0].id).toBe('d2t1');
  });

  it('liefert die Kontext-IDs in Albumreihenfolge', () => {
    expect(albumContextIds(album)).toEqual(['d1t1', 'd1t2', 'loose', 'd2t1']);
    expect(albumContextIds([])).toEqual([]);
  });

  it('summiert die Dauer und ignoriert ungültige Werte', () => {
    expect(albumDuration(album)).toBe(600);
    expect(albumDuration([])).toBe(0);
    expect(albumDuration([t('x', { durationSec: -5 })])).toBe(0);
  });

  it('formatiert die Gesamtdauer in Minuten bzw. Stunden und Minuten, in beiden Sprachen', () => {
    expect(formatAlbumDuration(0)).toBe('');
    expect(formatAlbumDuration(Number.NaN)).toBe('');
    expect(formatAlbumDuration(20)).toBe('1 Min.');
    expect(formatAlbumDuration(47 * 60 + 10)).toBe('47 Min.');
    expect(formatAlbumDuration(72 * 60)).toBe('1 Std. 12 Min.');
    expect(formatAlbumDuration(3600)).toBe('1 Std. 0 Min.');
    setActiveLocale('en');
    try {
      expect(formatAlbumDuration(72 * 60)).toBe('1 h 12 min');
      expect(formatAlbumDuration(47 * 60)).toBe('47 min');
    } finally {
      setActiveLocale('de');
    }
  });

  it('gruppiert nach Disc in Albumreihenfolge; fehlende Disc-Nummer zählt als 1', () => {
    const discs = albumDiscs(album);
    expect(discs.map((d) => [d.disc, d.tracks.map((x) => x.id)])).toEqual([
      [1, ['d1t1', 'd1t2', 'loose']],
      [2, ['d2t1']],
    ]);
    expect(albumDiscs([])).toEqual([]);
  });

  it('zeigt die Titelnummer aus den Tags, sonst die Position in der Disc', () => {
    expect(trackNumberLabel(t('a', { trackNumber: 7 }), 0)).toBe('7');
    expect(trackNumberLabel(t('b'), 2)).toBe('3');
  });

  it('erkennt abweichende Künstler ohne Groß-/Kleinschreibung und Akzente', () => {
    expect(artistDiffers(t('a', { artist: 'LENA' }), 'lena')).toBe(false);
    expect(artistDiffers(t('a', { artist: 'Tom' }), 'Lena')).toBe(true);
    expect(artistDiffers(t('a', { artist: 'Tom' }), '')).toBe(true);
  });
});

describe('albumPlayRequest / shuffledAlbumRequest', () => {
  const tracks = [t('c', { trackNumber: 3 }), t('a', { trackNumber: 1 }), t('b', { trackNumber: 2 })];

  it('startet am ersten Titel oder an der gewählten Position; der Kontext ist immer das ganze Album in Reihenfolge', () => {
    expect(albumPlayRequest(tracks)).toMatchObject({ track: { id: 'a' }, contextIds: ['a', 'b', 'c'] });
    expect(albumPlayRequest(tracks, 'b')).toMatchObject({ track: { id: 'b' }, contextIds: ['a', 'b', 'c'] });
    expect(albumPlayRequest(tracks, 'unbekannt')).toBeNull();
    expect(albumPlayRequest([])).toBeNull();
  });

  it('mischt deterministisch mit übergebener Zufallsquelle und behält alle Titel', () => {
    const request = shuffledAlbumRequest(tracks, () => 0);
    expect(request?.contextIds).toHaveLength(3);
    expect([...(request?.contextIds ?? [])].sort()).toEqual(['a', 'b', 'c']);
    expect(request?.track.id).toBe(request?.contextIds[0]);
    // Zufallswert knapp unter 1 lässt jede Stelle unverändert.
    expect(shuffledAlbumRequest(tracks, () => 0.999)?.contextIds).toEqual(['c', 'a', 'b']);
    expect(shuffledAlbumRequest([])).toBeNull();
    expect(tracks.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('findAlbum', () => {
  const tracks = [
    t('a1', { album: 'Alt', addedAt: '2026-01-01T00:00:00.000Z' }),
    t('a2', { album: 'Alt', addedAt: '2026-03-01T00:00:00.000Z' }),
    t('b1', { album: 'Neu', artist: 'Tom', addedAt: '2026-02-01T00:00:00.000Z' }),
    t('c1', { album: 'Älter', artist: 'Ann', addedAt: '2025-01-01T00:00:00.000Z' }),
    t('s1', { album: '', artist: 'Solo', addedAt: '2026-12-01T00:00:00.000Z' }),
  ];

  it('findet ein Album über den Schlüssel und liefert alle seine Titel', () => {
    const key = albumKey(tracks[0]);
    expect(findAlbum(tracks, key)?.tracks.map((x) => x.id)).toEqual(['a1', 'a2']);
    expect(findAlbum(tracks, NO_ALBUM_KEY)?.isNoAlbum).toBe(true);
    expect(findAlbum(tracks, 'gibt-es-nicht')).toBeUndefined();
  });
});

describe('playlistMosaic', () => {
  const cover = (id: string, url: string) => makeTrack(id, { coverUrl: url });

  it('liefert ein Mosaik ab vier verschiedenen Covern (erste vier in Reihenfolge)', () => {
    const result = playlistMosaic([
      cover('1', 'u1'),
      cover('2', 'u1'),
      cover('3', 'u2'),
      cover('4', ''),
      cover('5', 'u3'),
      cover('6', 'u4'),
      cover('7', 'u5'),
    ]);
    expect(result).toEqual({ kind: 'mosaic', covers: ['u1', 'u2', 'u3', 'u4'] });
  });

  it('nimmt bei ein bis drei Covern das erste einzeln, ohne Cover den Platzhalter', () => {
    expect(playlistMosaic([cover('1', ''), cover('2', 'u2'), cover('3', 'u3')])).toEqual({
      kind: 'single',
      cover: 'u2',
    });
    expect(playlistMosaic([cover('1', ''), cover('2', '')])).toEqual({ kind: 'none' });
    expect(playlistMosaic([])).toEqual({ kind: 'none' });
  });
});

describe('groupTracksByAlbumCached', () => {
  it('liefert für dasselbe Array dasselbe Ergebnis (kein erneutes Gruppieren)', () => {
    const tracks = [t('a'), t('b', { album: 'Anderes' })];
    const first = groupTracksByAlbumCached(tracks);
    expect(groupTracksByAlbumCached(tracks)).toBe(first);
    expect(first).toEqual(groupTracksByAlbum(tracks));
  });

  it('ein neues Array (z. B. nach einer Änderung im Store) wird neu gruppiert', () => {
    const tracks = [t('a')];
    const first = groupTracksByAlbumCached(tracks);
    const next = [...tracks, t('b', { album: 'Neu' })];
    const second = groupTracksByAlbumCached(next);
    expect(second).not.toBe(first);
    expect(second).toHaveLength(2);
    expect(first).toHaveLength(1);
  });
});

