import { describe, expect, it } from 'vitest';
import type { ArtistInfo } from './artistCache';
import { activeCustomText, effectiveFetchSource, resolveArtistText, textResultsFromEnrichment } from './artistText';
import type { TextSourceResults } from './artistText';
import type { ArtistInfoOverride } from '../utils/artistInfo';

const AT = '2026-12-06T10:00:00.000Z';
const override = (o: Partial<ArtistInfoOverride> = {}): ArtistInfoOverride => ({ updatedAt: AT, ...o });

const found = (text: string, extra: object = {}) => ({ status: 'found' as const, text, ...extra });
const all: TextSourceResults = {
  wikipedia: found('Wikipedia-Text', { lang: 'de', url: 'https://de.wikipedia.org/wiki/X' }),
  wikidata: found('Wikidata-Text', { lang: 'de', url: 'https://www.wikidata.org/wiki/Q1' }),
  musicbrainz: found('MB-Notiz', { url: 'https://musicbrainz.org/artist/m' }),
};

describe('resolveArtistText: Priorität', () => {
  it('eigener Text gewinnt gegen Quelle und Standard (source "custom")', () => {
    const result = resolveArtistText(override({ source: 'custom', customText: 'Mein Text' }), 'wikipedia', all);
    expect(result).toEqual({ status: 'text', text: 'Mein Text', source: 'custom', attribution: null });
  });

  it('eigener Text ohne weitere Wahl (z. B. Import) gilt ebenfalls', () => {
    expect(resolveArtistText(override({ customText: 'Mein Text' }), 'wikidata', all)).toMatchObject({ source: 'custom' });
  });

  it('eigener Text bleibt inaktiv, solange eine andere Quelle gewählt ist', () => {
    const result = resolveArtistText(override({ source: 'musicbrainz', customText: 'Mein Text' }), 'wikipedia', all);
    expect(result).toMatchObject({ status: 'text', source: 'musicbrainz', text: 'MB-Notiz' });
    expect(resolveArtistText(override({ source: 'default', customText: 'Mein Text' }), 'wikipedia', all)).toMatchObject({
      source: 'wikipedia',
    });
  });

  it('Quelle des Künstlers gewinnt gegen die Standardquelle', () => {
    expect(resolveArtistText(override({ source: 'wikidata' }), 'wikipedia', all)).toMatchObject({
      status: 'text',
      source: 'wikidata',
      text: 'Wikidata-Text',
    });
  });

  it('ohne Überschreibung oder mit "Standard" gilt die Standardquelle', () => {
    expect(resolveArtistText(undefined, 'wikipedia', all)).toMatchObject({ source: 'wikipedia', text: 'Wikipedia-Text' });
    expect(resolveArtistText(override({ source: 'default' }), 'musicbrainz', all)).toMatchObject({ source: 'musicbrainz' });
  });

  it('Standard "keine" und kein eigener Text: keine Info', () => {
    expect(resolveArtistText(undefined, 'none', all)).toEqual({ status: 'none' });
    expect(resolveArtistText(override({ source: 'default' }), 'none', all)).toEqual({ status: 'none' });
  });

  it('Standard "keine", aber der Künstler wählt eine Quelle oder eigenen Text: das gilt', () => {
    expect(resolveArtistText(override({ source: 'wikipedia' }), 'none', all)).toMatchObject({ source: 'wikipedia' });
    expect(resolveArtistText(override({ source: 'custom', customText: 'x' }), 'none', all)).toMatchObject({ source: 'custom' });
  });

  it('"custom" ohne Text (kaputter Eintrag) gilt als nicht gewählt', () => {
    expect(resolveArtistText(override({ source: 'custom' }), 'wikipedia', all)).toMatchObject({ source: 'wikipedia' });
  });
});

describe('resolveArtistText: Quelle nicht verfügbar', () => {
  const none: TextSourceResults = {
    wikipedia: { status: 'missing' },
    wikidata: { status: 'missing' },
    musicbrainz: { status: 'missing' },
  };

  it('eigene Wahl ohne Ergebnis: Hinweis, KEINE stille andere Quelle', () => {
    const results: TextSourceResults = { ...all, wikidata: { status: 'missing' } };
    expect(resolveArtistText(override({ source: 'wikidata' }), 'wikipedia', results)).toEqual({
      status: 'unavailable',
      source: 'wikidata',
    });
    expect(resolveArtistText(override({ source: 'wikipedia' }), 'wikipedia', { ...all, wikipedia: { status: 'missing' } })).toEqual({
      status: 'unavailable',
      source: 'wikipedia',
    });
  });

  it('eine nicht abgefragte Quelle gilt als nicht verfügbar', () => {
    expect(resolveArtistText(override({ source: 'musicbrainz' }), 'wikipedia', {})).toEqual({
      status: 'unavailable',
      source: 'musicbrainz',
    });
  });

  it('Standardquelle Wikidata oder MusicBrainz ohne Ergebnis: kein Ersatz-Weg', () => {
    expect(resolveArtistText(undefined, 'wikidata', { ...all, wikidata: { status: 'missing' } })).toEqual({
      status: 'unavailable',
      source: 'wikidata',
    });
    expect(resolveArtistText(undefined, 'musicbrainz', { ...all, musicbrainz: { status: 'missing' } })).toEqual({
      status: 'unavailable',
      source: 'musicbrainz',
    });
  });

  it('Standardquelle Wikipedia ohne Artikel und ohne eigene Wahl: Ersatzquelle Wikidata, dann MusicBrainz, mit Hinweis', () => {
    const noWiki: TextSourceResults = { ...all, wikipedia: { status: 'missing' } };
    expect(resolveArtistText(undefined, 'wikipedia', noWiki)).toMatchObject({
      status: 'text',
      source: 'wikidata',
      fallbackFrom: 'wikipedia',
      attribution: { license: 'CC0' },
    });
    expect(resolveArtistText(override({ source: 'default' }), 'wikipedia', { ...noWiki, wikidata: { status: 'missing' } })).toMatchObject({
      status: 'text',
      source: 'musicbrainz',
      fallbackFrom: 'wikipedia',
    });
    expect(resolveArtistText(undefined, 'wikipedia', none)).toEqual({ status: 'unavailable', source: 'wikipedia' });
  });

  it('Netzfehler und Laden führen nie zum Ersatz-Weg', () => {
    expect(resolveArtistText(undefined, 'wikipedia', { ...all, wikipedia: { status: 'error' } })).toEqual({
      status: 'error',
      source: 'wikipedia',
    });
    expect(resolveArtistText(undefined, 'wikipedia', { ...all, wikipedia: { status: 'loading' } })).toEqual({
      status: 'loading',
      source: 'wikipedia',
    });
    expect(resolveArtistText(override({ source: 'wikidata' }), 'wikipedia', { wikidata: { status: 'error' } })).toEqual({
      status: 'error',
      source: 'wikidata',
    });
  });

  it('Standard wiederherstellen (Überschreibung weg): wieder die Standardquelle, auch bei vorher eigenem Text', () => {
    const before = resolveArtistText(override({ source: 'custom', customText: 'Mein Text' }), 'wikipedia', all);
    const after = resolveArtistText(undefined, 'wikipedia', all);
    expect(before).toMatchObject({ source: 'custom' });
    expect(after).toMatchObject({ source: 'wikipedia', text: 'Wikipedia-Text' });
  });
});

describe('resolveArtistText: Quellenangabe', () => {
  it('Lizenz und Link je Quelle: Wikipedia CC BY-SA 4.0, Wikidata CC0, MusicBrainz CC0, eigener Text keine', () => {
    expect(resolveArtistText(override({ source: 'wikipedia' }), 'none', all)).toMatchObject({
      attribution: { license: 'CC BY-SA 4.0', url: 'https://de.wikipedia.org/wiki/X', lang: 'de' },
    });
    expect(resolveArtistText(override({ source: 'wikidata' }), 'none', all)).toMatchObject({
      attribution: { license: 'CC0', url: 'https://www.wikidata.org/wiki/Q1' },
    });
    expect(resolveArtistText(override({ source: 'musicbrainz' }), 'none', all)).toMatchObject({
      attribution: { license: 'CC0', url: 'https://musicbrainz.org/artist/m' },
    });
    expect(resolveArtistText(override({ source: 'custom', customText: 'x' }), 'none', all)).toMatchObject({ attribution: null });
  });
});

describe('effectiveFetchSource und activeCustomText', () => {
  it('bestimmt, was abgefragt wird: eigener Text und "keine" = nichts, sonst die gewählte oder Standardquelle', () => {
    expect(effectiveFetchSource(undefined, 'wikipedia')).toBe('wikipedia');
    expect(effectiveFetchSource(undefined, 'none')).toBe('none');
    expect(effectiveFetchSource(override({ source: 'wikidata' }), 'wikipedia')).toBe('wikidata');
    expect(effectiveFetchSource(override({ source: 'custom', customText: 'x' }), 'wikipedia')).toBe('none');
    expect(effectiveFetchSource(override({ source: 'default', customText: 'x' }), 'musicbrainz')).toBe('musicbrainz');
    expect(effectiveFetchSource(override({ source: 'musicbrainz' }), 'none')).toBe('musicbrainz');
  });

  it('activeCustomText: nur bei "custom" oder ohne Wahl, nie leer', () => {
    expect(activeCustomText(override({ source: 'custom', customText: ' a ' }))).toBe('a');
    expect(activeCustomText(override({ customText: 'a' }))).toBe('a');
    expect(activeCustomText(override({ source: 'wikipedia', customText: 'a' }))).toBeNull();
    expect(activeCustomText(override({ source: 'custom', customText: '  ' }))).toBeNull();
    expect(activeCustomText(undefined)).toBeNull();
  });
});

describe('textResultsFromEnrichment', () => {
  const info: ArtistInfo = {
    mbid: 'm1',
    name: 'X',
    disambiguation: 'UK band',
    wikidataId: 'Q42',
    descriptions: { en: 'English description' },
    summary: { lang: 'de', title: 'X', extract: 'Zusammenfassung', pageUrl: 'https://de.wikipedia.org/wiki/X' },
  };

  it('Wikipedia-Abruf deckt alle drei Quellen ab; die Beschreibung folgt der App-Sprache, Fallback Englisch', () => {
    const results = textResultsFromEnrichment({ status: 'found', info }, 'wikipedia', 'de');
    expect(results.wikipedia).toMatchObject({ status: 'found', text: 'Zusammenfassung', lang: 'de' });
    expect(results.wikidata).toEqual({
      status: 'found',
      text: 'English description',
      lang: 'en',
      url: 'https://www.wikidata.org/wiki/Q42',
    });
    expect(results.musicbrainz).toEqual({ status: 'found', text: 'UK band', url: 'https://musicbrainz.org/artist/m1' });
  });

  it('eine kürzere Kette kennt die längere nicht (Wikidata-Abruf sagt nichts über Wikipedia)', () => {
    const results = textResultsFromEnrichment({ status: 'found', info }, 'wikidata', 'en');
    expect(Object.keys(results).sort()).toEqual(['musicbrainz', 'wikidata']);
    expect(textResultsFromEnrichment({ status: 'found', info }, 'musicbrainz', 'en')).toEqual({
      musicbrainz: expect.objectContaining({ status: 'found' }),
    });
  });

  it('fehlende Felder: "missing"; kein Treffer: alles "missing"', () => {
    const bare: ArtistInfo = { mbid: 'm', name: 'X' };
    expect(textResultsFromEnrichment({ status: 'found', info: bare }, 'wikipedia', 'de')).toEqual({
      wikipedia: { status: 'missing' },
      wikidata: { status: 'missing' },
      musicbrainz: { status: 'missing' },
    });
    expect(textResultsFromEnrichment({ status: 'missing' }, 'wikidata', 'de')).toEqual({
      wikidata: { status: 'missing' },
      musicbrainz: { status: 'missing' },
    });
  });

  it('Laden und Fehler (auch "nur Spotify, Text gescheitert") werden durchgereicht; "none" fragt nichts ab', () => {
    expect(textResultsFromEnrichment({ status: 'loading' }, 'musicbrainz', 'de')).toEqual({ musicbrainz: { status: 'loading' } });
    expect(textResultsFromEnrichment({ status: 'error' }, 'musicbrainz', 'de')).toEqual({ musicbrainz: { status: 'error' } });
    expect(textResultsFromEnrichment({ status: 'found', info: bareInfo(), bioUnavailable: true }, 'wikidata', 'de')).toEqual({
      wikidata: { status: 'error' },
      musicbrainz: { status: 'error' },
    });
    expect(textResultsFromEnrichment({ status: 'found', info }, 'none', 'de')).toEqual({});
  });

  function bareInfo(): ArtistInfo {
    return { name: 'X' };
  }
});
