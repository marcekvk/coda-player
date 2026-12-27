import { describe, expect, it } from 'vitest';
import type { CodaSource } from '../types/music';
import {
  availableSourceFilters,
  filterTracksBySource,
  resolveFilterForTarget,
  resolveSourceFilter,
} from './sourceFilters';

const track = (...sources: CodaSource[]) => ({ sources });

describe('availableSourceFilters', () => {
  it('bietet ohne Titel und ohne Verbindung nur "Alle" an', () => {
    expect(availableSourceFilters([])).toEqual(['all']);
    expect(availableSourceFilters([], { spotify: false, apple: false })).toEqual(['all']);
  });

  it('"Lokal" nur mit mindestens einem lokalen Titel', () => {
    expect(availableSourceFilters([track('spotify')])).not.toContain('local');
    expect(availableSourceFilters([track('spotify'), track('local')])).toEqual(['all', 'local', 'spotify']);
    expect(availableSourceFilters([track('spotify', 'local')])).toEqual(['all', 'local', 'spotify', 'only:local', 'only:spotify']);
  });

  it('"Spotify" bei Verbindung ODER mindestens einem Spotify-Titel', () => {
    expect(availableSourceFilters([track('local')])).toEqual(['all', 'local']);
    expect(availableSourceFilters([track('local')], { spotify: true })).toEqual(['all', 'local', 'spotify']);
    expect(availableSourceFilters([track('spotify')], { spotify: false })).toEqual(['all', 'spotify']);
  });

  it('"Apple Music" bei Verbindung oder Titel; heute nie verbunden', () => {
    expect(availableSourceFilters([track('local'), track('spotify')])).not.toContain('apple');
    expect(availableSourceFilters([track('apple')])).toEqual(['all', 'apple']);
    expect(availableSourceFilters([], { apple: true })).toEqual(['all', 'apple']);
  });

  it('"Lokal" braucht Titel, auch wenn es als verbunden gemeldet wird', () => {
    expect(availableSourceFilters([], { local: true })).toEqual(['all']);
  });

  it('behält die feste Reihenfolge Alle, Lokal, Spotify, Apple Music', () => {
    expect(availableSourceFilters([track('apple'), track('spotify'), track('local')])).toEqual([
      'all',
      'local',
      'spotify',
      'apple',
    ]);
  });
});

describe('resolveSourceFilter', () => {
  it('behält einen angebotenen Filter', () => {
    expect(resolveSourceFilter('spotify', ['all', 'local', 'spotify'])).toBe('spotify');
    expect(resolveSourceFilter('all', ['all'])).toBe('all');
  });

  it('fällt auf "Alle" zurück, wenn der Filter nicht mehr angeboten wird', () => {
    expect(resolveSourceFilter('local', ['all', 'spotify'])).toBe('all');
    expect(resolveSourceFilter('apple', ['all'])).toBe('all');
  });
});

describe('filterTracksBySource', () => {
  const local = { id: 'l', sources: ['local'] as CodaSource[] };
  const spotify = { id: 's', sources: ['spotify'] as CodaSource[] };
  const both = { id: 'b', sources: ['local', 'spotify'] as CodaSource[] };
  const list = [local, spotify, both];

  it('"Alle" gibt dasselbe Array zurück (Gruppierungs-Caches bleiben gültig)', () => {
    expect(filterTracksBySource(list, 'all')).toBe(list);
  });

  it('behält Titel, die mindestens diese Quelle haben', () => {
    expect(filterTracksBySource(list, 'spotify').map((t) => t.id)).toEqual(['s', 'b']);
    expect(filterTracksBySource(list, 'local').map((t) => t.id)).toEqual(['l', 'b']);
    expect(filterTracksBySource(list, 'apple')).toEqual([]);
  });
});

describe('resolveFilterForTarget', () => {
  it('"Alle" bleibt "Alle"', () => {
    expect(resolveFilterForTarget('all', [['spotify']])).toBe('all');
    expect(resolveFilterForTarget('all', [])).toBe('all');
  });

  it('Lokal + reine Spotify-Playlist -> "Alle"', () => {
    expect(resolveFilterForTarget('local', [['spotify'], ['spotify']])).toBe('all');
  });

  it('Spotify + gemischte Playlist -> bleibt Spotify (ein Treffer genügt)', () => {
    expect(resolveFilterForTarget('spotify', [['local'], ['spotify'], ['local', 'spotify']])).toBe('spotify');
  });

  it('Spotify + rein lokales Ziel -> "Alle"', () => {
    expect(resolveFilterForTarget('spotify', [['local'], ['local']])).toBe('all');
  });

  it('ein Ziel ohne Titel hat keinen Treffer -> "Alle"', () => {
    expect(resolveFilterForTarget('local', [])).toBe('all');
  });
});
