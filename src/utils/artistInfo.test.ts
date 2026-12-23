import { describe, expect, it } from 'vitest';
import {
  MAX_CUSTOM_TEXT_LENGTH,
  applyArtistOverridePatch,
  isDefaultTextSource,
  sanitizeArtistInfoMap,
  sanitizeArtistOverride,
  sanitizeCustomText,
} from './artistInfo';

const AT = '2026-12-06T10:00:00.000Z';

describe('sanitizeCustomText', () => {
  it('vereinheitlicht Zeilenenden, trimmt und kürzt auf 2000 Zeichen', () => {
    expect(sanitizeCustomText('  a\r\nb\rc  ')).toBe('a\nb\nc');
    expect(sanitizeCustomText('x'.repeat(MAX_CUSTOM_TEXT_LENGTH + 50))).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
    expect(sanitizeCustomText(42)).toBe('');
  });

  it('lässt kein halbes Surrogatpaar zurück', () => {
    const text = 'a'.repeat(MAX_CUSTOM_TEXT_LENGTH - 1) + '😀';
    const result = sanitizeCustomText(text);
    expect(result).toBe('a'.repeat(MAX_CUSTOM_TEXT_LENGTH - 1));
  });
});

describe('sanitizeArtistOverride', () => {
  it('übernimmt gültige Werte', () => {
    expect(sanitizeArtistOverride({ source: 'wikidata', updatedAt: AT }, 'x')).toEqual({ source: 'wikidata', updatedAt: AT });
    expect(sanitizeArtistOverride({ source: 'custom', customText: ' Hallo ', updatedAt: AT }, 'x')).toEqual({
      source: 'custom',
      customText: 'Hallo',
      updatedAt: AT,
    });
  });

  it('verwirft unbekannte Quellen, "custom" ohne Text und leere Einträge', () => {
    expect(sanitizeArtistOverride({ source: 'spotify', updatedAt: AT }, 'x')).toBeNull();
    expect(sanitizeArtistOverride({ source: 'custom', updatedAt: AT }, 'x')).toBeNull();
    expect(sanitizeArtistOverride({ source: 'custom', customText: '   ', updatedAt: AT }, 'x')).toBeNull();
    expect(sanitizeArtistOverride({ source: 'spotify', customText: 'T', updatedAt: AT }, 'x')).toEqual({
      customText: 'T',
      updatedAt: AT,
    });
    for (const bad of [null, 'a', 3, [], undefined]) {
      expect(sanitizeArtistOverride(bad, 'x')).toBeNull();
    }
  });

  it('ersetzt einen ungültigen Zeitstempel durch den Ersatzwert', () => {
    expect(sanitizeArtistOverride({ source: 'wikipedia', updatedAt: 'gestern' }, 'ERSATZ')).toMatchObject({ updatedAt: 'ERSATZ' });
    expect(sanitizeArtistOverride({ source: 'wikipedia' }, 'ERSATZ')).toMatchObject({ updatedAt: 'ERSATZ' });
  });
});

describe('sanitizeArtistInfoMap', () => {
  it('behält gute Einträge, wirft kaputte weg und verträgt Nicht-Objekte', () => {
    const map = sanitizeArtistInfoMap({
      adele: { source: 'wikidata', updatedAt: AT },
      '': { source: 'wikidata', updatedAt: AT },
      kaputt: 'x',
      leer: { updatedAt: AT },
      lang: { customText: 'y'.repeat(5000), updatedAt: AT },
    });
    expect(Object.keys(map).sort()).toEqual(['adele', 'lang']);
    expect(map.lang.customText).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
    for (const bad of [null, undefined, 'a', 1, [], [{ source: 'wikidata' }]]) {
      expect(sanitizeArtistInfoMap(bad)).toEqual({});
    }
  });

  it('ein Schlüssel "__proto__" wird ein eigener Eintrag und verändert keinen Prototyp', () => {
    const map = sanitizeArtistInfoMap(JSON.parse('{"__proto__":{"source":"wikidata","updatedAt":"' + AT + '"}}'));
    expect(Object.keys(map)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype);
  });
});

describe('applyArtistOverridePatch', () => {
  it('setzt Quelle und Text, lässt `undefined` unverändert und entfernt mit `null`', () => {
    const a = applyArtistOverridePatch(undefined, { source: 'custom', customText: 'Hallo' }, AT);
    expect(a).toEqual({ source: 'custom', customText: 'Hallo', updatedAt: AT });
    const b = applyArtistOverridePatch(a ?? undefined, { source: 'wikidata' }, 'T2');
    expect(b).toEqual({ source: 'wikidata', customText: 'Hallo', updatedAt: 'T2' });
    expect(applyArtistOverridePatch(b ?? undefined, { customText: null }, 'T3')).toEqual({ source: 'wikidata', updatedAt: 'T3' });
  });

  it('ein Ergebnis ohne Inhalt (nur Standard, kein Text) entfernt den Eintrag', () => {
    expect(applyArtistOverridePatch(undefined, { source: 'default' }, AT)).toBeNull();
    expect(applyArtistOverridePatch({ source: 'wikipedia', updatedAt: AT }, { source: null }, AT)).toBeNull();
    // Mit verborgenem Text bleibt "Standard" erhalten.
    expect(applyArtistOverridePatch({ source: 'custom', customText: 'x', updatedAt: AT }, { source: 'default' }, 'T')).toEqual({
      source: 'default',
      customText: 'x',
      updatedAt: 'T',
    });
  });
});

describe('isDefaultTextSource', () => {
  it('kennt Wikipedia, Wikidata, MusicBrainz und keine, nicht Spotify', () => {
    for (const ok of ['wikipedia', 'wikidata', 'musicbrainz', 'none']) {
      expect(isDefaultTextSource(ok)).toBe(true);
    }
    for (const bad of ['spotify', 'custom', 'default', '', null, 1]) {
      expect(isDefaultTextSource(bad)).toBe(false);
    }
  });
});
