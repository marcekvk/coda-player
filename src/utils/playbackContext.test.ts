import { describe, expect, it } from 'vitest';
import type { CodaPlaylist } from '../types/music';
import { playlistForContext } from './playbackContext';

const pl = (id: string, trackIds: string[]) => ({ id, name: id, trackIds, createdAt: '2026-01-01T00:00:00.000Z' }) as CodaPlaylist;

describe('playlistForContext', () => {
  const playlists = [pl('a', ['1', '2', '3']), pl('b', ['4'])];

  it('findet die Playlist zum Kontext, auch in anderer Reihenfolge (Zufall)', () => {
    expect(playlistForContext(playlists, ['3', '1', '2'])?.id).toBe('a');
  });

  it('kein Treffer bei einzelnem Titel von woanders oder Teilmenge', () => {
    expect(playlistForContext(playlists, ['1'])).toBeNull();
    expect(playlistForContext(playlists, ['9'])).toBeNull();
    expect(playlistForContext(playlists, [])).toBeNull();
  });
});
