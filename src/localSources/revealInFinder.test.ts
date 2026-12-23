import { describe, expect, it } from 'vitest';
import { canRevealInFinder, revealInFinder } from './revealInFinder';

describe('Im Finder zeigen', () => {
  it('ist im Browser nicht verfügbar, auch mit lokalem Pfad', () => {
    expect(canRevealInFinder({ localPath: '/Musik/a.mp3' })).toBe(false);
  });

  it('meldet im Browser ohne Aufruf, dass nichts geschehen ist', async () => {
    await expect(revealInFinder('/Musik/a.mp3')).resolves.toBe(false);
  });
});
