import { describe, expect, it } from 'vitest';
import {
  artistSortKey,
  formatDuration,
  generateFakeIsrc,
  normalizeText,
  parseDuration,
} from './formatters';

describe('formatDuration', () => {
  it('formatiert Minuten und Stunden', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });

  it('behandelt ungültige Werte', () => {
    expect(formatDuration(-1)).toBe('0:00');
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('parseDuration', () => {
  it('liest m:ss, h:mm:ss und reine Sekunden', () => {
    expect(parseDuration('3:45')).toBe(225);
    expect(parseDuration('1:02:05')).toBe(3725);
    expect(parseDuration('90')).toBe(90);
  });

  it('lehnt ungültige Eingaben ab', () => {
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('3:75')).toBeNull();
    expect(parseDuration('abc')).toBeNull();
    expect(parseDuration('1:75:00')).toBeNull();
  });

  it('ist die Umkehrung von formatDuration', () => {
    for (const sec of [0, 59, 60, 3599, 3600, 86399]) {
      expect(parseDuration(formatDuration(sec))).toBe(sec);
    }
  });
});

describe('Text-Helfer', () => {
  it('normalizeText zieht Leerzeichen zusammen', () => {
    expect(normalizeText('  a   b \n c ')).toBe('a b c');
  });

  it('artistSortKey ignoriert führende Artikel', () => {
    expect(artistSortKey('The Beatles')).toBe('beatles');
    expect(artistSortKey('Die Ärzte')).toBe('ärzte');
  });

  it('generateFakeIsrc erzeugt formal gültige ISRCs', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(generateFakeIsrc()).toMatch(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/);
    }
  });
});
