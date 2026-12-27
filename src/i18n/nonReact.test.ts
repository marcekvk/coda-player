import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseFileName } from '../adapters/localFileName';
import { MusicBrainzError, searchRecordings } from '../adapters/musicBrainz';
import { describeRereadSummary } from '../components/LocalPanel';
import { spotifyStatusText } from '../components/SpotifyPanel';
import { ProviderAuthError } from '../providers/types';
import { toApiError } from '../spotify/api';
import { formatSyncSummary } from '../sync/playlistSync';
import { jsonResponse } from '../test/fixtures';
import { groupTracksByAlbum } from '../utils/albums';
import { sourceLabel } from '../utils/formatters';
import { buildMetadataPatch, validateMetadataForm } from '../utils/metadataForm';
import { playlistFilterOptions } from '../utils/playlistFilter';
import { makeTrack } from '../test/fixtures';
import { setActiveLocale } from './index';

beforeEach(() => setActiveLocale('en'));
afterEach(() => setActiveLocale('de'));

describe('Texte außerhalb von React folgen der aktiven Sprache', () => {
  it('Dateiname ohne Künstler', () => {
    expect(parseFileName('lied.mp3')).toEqual({ artist: 'Unknown artist', title: 'lied' });
    setActiveLocale('de');
    expect(parseFileName('lied.mp3').artist).toBe('Unbekannter Artist');
  });

  it('Quellen- und Filterbeschriftungen (Markennamen bleiben)', () => {
    expect(sourceLabel('local')).toBe('Local');
    expect(sourceLabel('spotify')).toBe('Spotify');
    expect(sourceLabel('apple')).toBe('Apple Music');
    expect(playlistFilterOptions([], new Set()).map((o) => o.label)).toEqual(['All']);
  });

  it('Album ohne Album', () => {
    const [group] = groupTracksByAlbum([makeTrack('a', { album: '' })]);
    expect(group.title).toBe('No album');
  });

  it('Formularprüfung', () => {
    const errors = validateMetadataForm({
      title: '',
      artist: '',
      album: '',
      albumArtist: '',
      trackNumber: '0',
      discNumber: '',
      year: '21',
    });
    expect(errors).toEqual({
      title: 'Please enter a title.',
      artist: 'Please enter an artist.',
      trackNumber: 'Please enter a number between 1 and 999.',
      year: 'Please enter a four-digit year, e.g. 2021.',
    });
    expect(buildMetadataPatch({ ...validValues(), album: ' X ' }).album).toBe('X');
  });

  it('Sync- und Neueinlese-Zusammenfassungen mit Plural', () => {
    const base = { total: 3, created: 2, updated: 1, failed: 0, failures: [], skippedTracks: 0, keptTracks: 0, missingPlaylists: 0 };
    expect(formatSyncSummary(base)).toBe('3 playlists synced: 2 new, 1 updated, 0 failed.');
    expect(formatSyncSummary({ ...base, created: 1, updated: 0, failed: 1, skippedTracks: 4 })).toBe(
      '1 playlist synced: 1 new, 0 updated, 1 failed (4 entries without a track skipped).',
    );
    expect(
      describeRereadSummary({ total: 4, updated: 3, unchanged: 1, missingFile: 0, merged: 0, failed: [] }),
    ).toBe('3 of 4 tracks updated · 1 unchanged');
    expect(describeRereadSummary({ total: 0, updated: 0, unchanged: 0, missingFile: 0, merged: 0, failed: [] })).toBe(
      'No local tracks.',
    );
  });

  it('Spotify-Fehler und -Status', async () => {
    expect((await toApiError(jsonResponse({}, 401))).message).toBe(
      'The Spotify session is invalid. Please connect again.',
    );
    expect((await toApiError(jsonResponse({ error: { message: 'Boom' } }, 500))).message).toBe(
      'Spotify request failed (HTTP 500): Boom',
    );
    expect(spotifyStatusText(false)).toBe('Client ID missing');
    expect(new ProviderAuthError('x').message).toBe('x');
  });

  it('MusicBrainz-Fehler', async () => {
    const failing = (async () => jsonResponse({}, 503)) as unknown as typeof fetch;
    const error = await searchRecordings(
      { title: 'Song' },
      { fetchFn: failing, throttle: (task) => task(), cache: new Map() },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MusicBrainzError);
    expect((error as Error).message).toBe('MusicBrainz is busy or rate-limiting requests. Please try again in a moment.');
  });
});

function validValues() {
  return { title: 'T', artist: 'A', album: '', albumArtist: '', trackNumber: '', discNumber: '', year: '' };
}
