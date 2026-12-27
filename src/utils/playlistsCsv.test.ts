import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import type { CodaPlaylist } from '../types/music';
import { playlistCsvFileName, playlistsToCsv } from './playlistsCsv';
import { CSV_BOM } from './recordsCsv';

const playlist = (patch: Partial<CodaPlaylist>): CodaPlaylist => ({
  id: 'p',
  name: 'Mix',
  trackIds: ['a', 'weg', 'b'],
  createdAt: '2026-12-01T00:00:00.000Z',
  ...patch,
});

const tracks = [
  makeTrack('a', { title: 'Eins; zwei', artist: '=EVIL', album: 'Album', year: 2001, durationSec: 61.6, isrc: 'DE1', sourceIds: { tidal: '42' } }),
  makeTrack('b', { title: 'Drei', artist: 'X', album: 'Y', durationSec: 5, isrc: '' }),
];
const lines = (csv: string) => csv.trimEnd().split('\r\n');

describe('playlistsToCsv', () => {
  it('schreibt eine Zeile je Titel, überspringt unbekannte IDs und entschärft Formeln', () => {
    const rows = lines(playlistsToCsv([playlist({})], tracks));
    expect(rows[0]).toBe(`${CSV_BOM}Playlist;Herkunft;Position;Titel;Künstler;Album;Jahr;Dauer (Sekunden);ISRC;Spotify-ID;Tidal-ID;Nur in Coda`);
    expect(rows[1]).toBe(`Mix;Coda;1;"Eins; zwei";'=EVIL;Album;2001;62;DE1;;42;`);
    expect(rows).toHaveLength(3);
    expect(rows[2].startsWith('Mix;Coda;2;Drei;')).toBe(true);
  });

  it('kennzeichnet Titel und Playlists, die es beim Dienst nicht mehr gibt', () => {
    const origin = { source: 'tidal' as const, externalId: 'x', lastSyncedAt: '2026-12-01T00:00:00.000Z' };
    const kept = lines(playlistsToCsv([playlist({ origin, goneTrackIds: ['b'] })], tracks));
    expect(kept.slice(1).map((row) => row.endsWith(';x'))).toEqual([false, true]);
    const missing = lines(playlistsToCsv([playlist({ origin: { ...origin, missingSince: origin.lastSyncedAt } })], tracks));
    expect(missing.slice(1).every((row) => row.endsWith(';x'))).toBe(true);
  });

  it('bildet einen Dateinamen ohne Sonderzeichen', () => {
    expect(playlistCsvFileName('AC/DC: Live')).toBe('coda-playlist-AC-DC-Live.csv');
  });
});
