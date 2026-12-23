import { afterEach, describe, expect, it, vi } from 'vitest';
import { de } from './de';
import { en } from './en';
import { detectBrowserLocale, formatDate, formatNumber, getLocale, setActiveLocale, t, translate } from './index';

afterEach(() => {
  setActiveLocale('de');
  vi.restoreAllMocks();
});

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Wörterbücher', () => {
  it('en hat exakt dieselben Schlüssel wie de (Vollständigkeit)', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  });

  it('kein Eintrag ist leer', () => {
    for (const [key, value] of [...Object.entries(de), ...Object.entries(en)]) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('en und de verwenden dieselben Platzhalter je Schlüssel', () => {
    for (const key of Object.keys(de) as (keyof typeof de)[]) {
      expect(placeholders(en[key]), key).toEqual(placeholders(de[key]));
    }
  });

  it('jeder Plural-Schlüssel hat .one und .other in beiden Sprachen', () => {
    const bases = new Set(
      Object.keys(de)
        .filter((key) => /\.(one|other)$/.test(key))
        .map((key) => key.replace(/\.(one|other)$/, '')),
    );
    expect(bases.size).toBeGreaterThan(0);
    for (const base of bases) {
      for (const dict of [de, en] as Record<string, string>[]) {
        expect(dict[`${base}.one`], base).toBeDefined();
        expect(dict[`${base}.other`], base).toBeDefined();
      }
    }
  });
});

describe('Platzhalter', () => {
  it('ersetzt {name} und {count}', () => {
    expect(translate('de', 'playlists.confirmDelete', { name: 'Mix' })).toBe(
      'Playlist „Mix“ löschen? Die Titel bleiben in deiner Kollektion.',
    );
    expect(translate('en', 'bulk.selected', { count: 3 })).toBe('3 selected');
    expect(translate('de', 'bulk.selected', { count: 3 })).toBe('3 ausgewählt');
  });

  it('lässt unbekannte Platzhalter stehen und gibt unbekannte Schlüssel unverändert zurück', () => {
    expect(translate('de', 'playlists.confirmDelete')).toContain('{name}');
    expect(translate('de', 'gibt.es.nicht' as never)).toBe('gibt.es.nicht');
  });

  it('formatiert Zahlen nach der Sprache, Texte bleiben unverändert', () => {
    expect(translate('de', 'bulk.selected', { count: 1234 })).toBe('1.234 ausgewählt');
    expect(translate('en', 'bulk.selected', { count: 1234 })).toBe('1,234 selected');
    expect(translate('en', 'albums.openBy', { title: '2021', artist: 'X' })).toBe('Open album 2021 by X');
  });
});

describe('Plural', () => {
  it('Deutsch: 1 Titel / 5 Titel', () => {
    expect(translate('de', 'count.tracks', { count: 1 })).toBe('1 Titel');
    expect(translate('de', 'count.tracks', { count: 5 })).toBe('5 Titel');
    expect(translate('de', 'count.tracks', { count: 0 })).toBe('0 Titel');
  });

  it('Englisch: 1 track / 5 tracks', () => {
    expect(translate('en', 'count.tracks', { count: 1 })).toBe('1 track');
    expect(translate('en', 'count.tracks', { count: 5 })).toBe('5 tracks');
    expect(translate('en', 'count.tracks', { count: 0 })).toBe('0 tracks');
  });

  it('wählt die Form auch bei zusätzlichen Platzhaltern', () => {
    expect(translate('de', 'bulk.changed.album', { count: 1 })).toBe('Album bei 1 Titel geändert.');
    expect(translate('de', 'bulk.changed.album', { count: 2 })).toBe('Album bei 2 Titeln geändert.');
    expect(
      translate('en', 'sync.summary', { count: 1, created: 1, updated: 0, failed: 0, skipped: '' }),
    ).toBe('1 playlist synced: 1 new, 0 updated, 0 failed.');
  });
});

describe('aktive Sprache', () => {
  it('t() nutzt die aktive Sprache', () => {
    expect(getLocale()).toBe('de');
    expect(t('nav.queue')).toBe('Warteschlange');
    setActiveLocale('en');
    expect(t('nav.queue')).toBe('Queue');
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('Browsersprache', () => {
  const withLanguage = (language: string | undefined) =>
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(language as string);

  it.each([
    ['en-US', 'en'],
    ['en', 'en'],
    ['EN-gb', 'en'],
    ['de-DE', 'de'],
    ['fr-FR', 'de'],
    ['', 'de'],
  ])('%s -> %s', (language, expected) => {
    withLanguage(language);
    expect(detectBrowserLocale()).toBe(expected);
  });

  it('fällt bei unbekanntem Wert auf Deutsch zurück', () => {
    withLanguage(undefined);
    expect(detectBrowserLocale()).toBe('de');
  });
});

describe('Datum und Zahlen', () => {
  it('formatNumber folgt der Sprache', () => {
    expect(formatNumber(1234567.5, 'de')).toBe('1.234.567,5');
    expect(formatNumber(1234567.5, 'en')).toBe('1,234,567.5');
  });

  it('formatDate folgt der Sprache und toleriert ungültige Werte', () => {
    const date = new Date(Date.UTC(2026, 2, 5, 12));
    const options: Intl.DateTimeFormatOptions = { dateStyle: 'long', timeZone: 'UTC' };
    expect(formatDate(date, options, 'de')).toBe('5. März 2026');
    expect(formatDate(date, options, 'en')).toBe('March 5, 2026');
    expect(formatDate('2026-03-05T12:00:00.000Z', options, 'en')).toBe('March 5, 2026');
    expect(formatDate('kein Datum', options, 'en')).toBe('');
  });
});
