import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale } from '../i18n';
import {
  MAX_DISPLAY_NAME_LENGTH,
  PROFILE_STORAGE_KEY,
  loadProfile,
  parseProfile,
  profileInitials,
  sanitizeDisplayName,
  saveProfile,
} from './profile';
import { selectDisplayName, useProfileStore } from './useProfileStore';

const store = () => useProfileStore.getState();
const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as unknown;

beforeEach(() => {
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  store().reload();
});

afterEach(() => vi.restoreAllMocks());

describe('parseProfile: Erscheinungsbild', () => {
  it('übernimmt ein gültiges theme und lässt es sonst weg (Standard dunkel)', () => {
    expect(parseProfile('{"displayName":"","theme":"light"}')).toEqual({ displayName: '', theme: 'light' });
    expect(parseProfile('{"theme":"dark","locale":"en"}')).toEqual({ displayName: '', locale: 'en', theme: 'dark' });
    expect(parseProfile('{"theme":"system"}')).toEqual({ displayName: '', theme: 'system' });
    expect(parseProfile('{"theme":"auto"}')).toEqual({ displayName: '' });
    expect(parseProfile('{"theme":1}')).toEqual({ displayName: '' });
  });

  it('der Store startet mit dunkel, speichert die Wahl und behält sie nach reload', () => {
    expect(store().theme).toBe('dark');
    expect(store().themeChosen).toBe(false);
    store().setDisplayName('Mia');
    expect(stored()).toEqual({ displayName: 'Mia' });
    store().setTheme('light');
    expect(stored()).toEqual({ displayName: 'Mia', theme: 'light' });
    store().reload();
    expect(store().theme).toBe('light');
    expect(store().themeChosen).toBe(true);
    store().setLocale('en');
    expect(stored()).toEqual({ displayName: 'Mia', locale: 'en', theme: 'light' });
  });
});

describe('parseProfile', () => {
  it('liefert ohne Daten ein leeres Profil ohne Sprache', () => {
    expect(parseProfile(null)).toEqual({ displayName: '' });
  });

  it('übernimmt Name und gültige Sprache', () => {
    expect(parseProfile('{"displayName":"  Mia   Lee ","locale":"en"}')).toEqual({
      displayName: 'Mia Lee',
      locale: 'en',
    });
  });

  it('verwirft ungültige Werte, ohne zu werfen', () => {
    expect(parseProfile('kein json')).toEqual({ displayName: '' });
    expect(parseProfile('[1,2]')).toEqual({ displayName: '' });
    expect(parseProfile('null')).toEqual({ displayName: '' });
    expect(parseProfile('{"displayName":5,"locale":"fr"}')).toEqual({ displayName: '' });
  });

  it('begrenzt die Länge des Namens', () => {
    const long = 'x'.repeat(MAX_DISPLAY_NAME_LENGTH + 20);
    expect(sanitizeDisplayName(long)).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
  });
});

describe('loadProfile / saveProfile', () => {
  it('schreibt unter eigenem Schlüssel und liest wieder', () => {
    saveProfile({ displayName: 'Mia', locale: 'en' });
    expect(PROFILE_STORAGE_KEY).toBe('coda-profile');
    expect(loadProfile()).toEqual({ displayName: 'Mia', locale: 'en' });
  });

  it('überlebt einen defekten Speicher', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('gesperrt');
    });
    expect(loadProfile()).toEqual({ displayName: '' });
  });
});

describe('profileInitials', () => {
  it.each([
    ['Mia Lee', 'ML'],
    ['mia', 'M'],
    ['  anna   maria   schmidt ', 'AM'],
    ['élan vital', 'ÉV'],
    ['', ''],
    ['   ', ''],
  ])('%j -> %j', (name, initials) => {
    expect(profileInitials(name)).toBe(initials);
  });
});

describe('useProfileStore', () => {
  it('startet leer und mit der Standardsprache der Tests (Deutsch)', () => {
    expect(store().displayName).toBe('');
    expect(store().locale).toBe('de');
    expect(store().localeChosen).toBe(false);
    expect(stored()).toBeNull();
  });

  it('speichert den Anzeigenamen bereinigt und lässt Leerzeichen beim Tippen zu', () => {
    store().setDisplayName('Mia ');
    expect(store().displayName).toBe('Mia ');
    expect(selectDisplayName(store())).toBe('Mia');
    expect(stored()).toEqual({ displayName: 'Mia' });
  });

  it('speichert die Sprache erst, wenn sie gewählt wurde, und aktiviert sie', () => {
    store().setLocale('en');
    expect(getLocale()).toBe('en');
    expect(stored()).toEqual({ displayName: '', locale: 'en' });
    store().reload();
    expect(store().locale).toBe('en');
    expect(store().localeChosen).toBe(true);
  });

  it('startet mit der Browsersprache en, solange keine Sprache gewählt wurde', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
    store().reload();
    expect(store().locale).toBe('en');
    expect(store().localeChosen).toBe(false);
    expect(getLocale()).toBe('en');
    expect(stored()).toBeNull();
  });

  it('die gewählte Sprache überschreibt die Browsersprache', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');
    saveProfile({ displayName: '', locale: 'de' });
    store().reload();
    expect(store().locale).toBe('de');
    expect(getLocale()).toBe('de');
  });

  it('unbekannte Browsersprache ergibt Deutsch', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('ja-JP');
    store().reload();
    expect(store().locale).toBe('de');
  });

  it('klappt die Seitenleiste ein, speichert nur den eingeklappten Zustand und lädt ihn wieder', () => {
    expect(store().sidebarCollapsed).toBe(false);
    store().setSidebarCollapsed(true);
    expect(stored()).toEqual({ displayName: '', sidebarCollapsed: true });
    store().reload();
    expect(store().sidebarCollapsed).toBe(true);
    // Aufgeklappt ist der Standard und wird nicht gespeichert.
    store().setSidebarCollapsed(false);
    expect(stored()).toEqual({ displayName: '' });
  });
});

describe('Profil: Seitenleiste', () => {
  it('validiert das Feld: nur true zählt, alles andere ist aufgeklappt', () => {
    expect(parseProfile(JSON.stringify({ displayName: '', sidebarCollapsed: true }))).toEqual({
      displayName: '',
      sidebarCollapsed: true,
    });
    for (const bad of ['true', 1, null, {}, false]) {
      expect(parseProfile(JSON.stringify({ displayName: '', sidebarCollapsed: bad }))).toEqual({ displayName: '' });
    }
  });
});

describe('Profil: Standardquelle für Künstlerinfos', () => {
  it('parseProfile übernimmt gültige abweichende Werte; Standard, Ungültiges und Spotify entfallen', () => {
    expect(parseProfile('{"artistInfoSource":"wikidata"}')).toEqual({ displayName: '', artistInfoSource: 'wikidata' });
    expect(parseProfile('{"artistInfoSource":"musicbrainz"}')).toEqual({ displayName: '', artistInfoSource: 'musicbrainz' });
    expect(parseProfile('{"artistInfoSource":"none"}')).toEqual({ displayName: '', artistInfoSource: 'none' });
    for (const bad of ['"wikipedia"', '"spotify"', '"custom"', '"default"', '1', 'null', '{}']) {
      expect(parseProfile(`{"artistInfoSource":${bad}}`)).toEqual({ displayName: '' });
    }
  });

  it('der Store startet mit Wikipedia, speichert nur eine abweichende Wahl und behält sie nach reload', () => {
    expect(store().artistInfoSource).toBe('wikipedia');
    store().setArtistInfoSource('wikipedia');
    expect(stored()).toEqual({ displayName: '' });
    store().setArtistInfoSource('none');
    expect(stored()).toEqual({ displayName: '', artistInfoSource: 'none' });
    store().reload();
    expect(store().artistInfoSource).toBe('none');
    store().setArtistInfoSource('wikipedia');
    expect(stored()).toEqual({ displayName: '' });
  });

  it('der Store ignoriert ungültige Werte', () => {
    store().setArtistInfoSource('spotify' as never);
    expect(store().artistInfoSource).toBe('wikipedia');
    expect(stored()).toBeNull();
  });

  it('ein kaputter gespeicherter Wert fällt beim Laden auf Wikipedia zurück', () => {
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"displayName":"Mia","artistInfoSource":"spotify"}');
    store().reload();
    expect(store().artistInfoSource).toBe('wikipedia');
    expect(store().displayName).toBe('Mia');
  });
});

describe('Plattensammlung: recordsEnabled und recordLayout', () => {
  it('Standard: aus und Liste; nur die Abweichung wird gespeichert', () => {
    expect(store().recordsEnabled).toBe(false);
    expect(store().recordLayout).toBe('list');
    expect(parseProfile('{"displayName":""}')).toEqual({ displayName: '' });
    store().setRecordsEnabled(true);
    store().setRecordLayout('grid');
    expect(stored()).toMatchObject({ recordsEnabled: true, recordLayout: 'grid' });
    store().setRecordsEnabled(false);
    store().setRecordLayout('list');
    const after = stored() as Record<string, unknown>;
    expect('recordsEnabled' in after).toBe(false);
    expect('recordLayout' in after).toBe(false);
  });

  it('wird beim Neuladen gelesen; ungültige Werte gelten als Standard', () => {
    saveProfile({ displayName: '', recordsEnabled: true, recordLayout: 'grid' });
    store().reload();
    expect(store().recordsEnabled).toBe(true);
    expect(store().recordLayout).toBe('grid');
    expect(parseProfile('{"recordsEnabled":"ja","recordLayout":"tabelle"}')).toEqual({ displayName: '' });
    expect(parseProfile('{"recordsEnabled":false}')).toEqual({ displayName: '' });
  });
});
