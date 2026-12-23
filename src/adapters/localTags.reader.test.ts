// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readLocalTags } from './localTags';

/** Baut eine winzige MP3 mit ID3v2.3-Tag und ein paar leeren MPEG-Frames; so läuft der echte Parser ohne Testdatei. */
function buildMp3(): Uint8Array {
  const latin1 = (text: string) => Array.from(text, (c) => c.charCodeAt(0));
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const frame = (id: string, body: number[]) => [...latin1(id), ...u32(body.length), 0, 0, ...body];
  const text = (id: string, value: string) => frame(id, [0, ...latin1(value)]);
  const picture = [1, 2, 3, 4];

  const frames = [
    ...text('TIT2', 'Nachtfahrt'),
    ...text('TPE1', 'Lena Marrow'),
    ...text('TALB', 'Nachtfahrt (Album)'),
    ...text('TPE2', 'Lena Marrow Band'),
    ...text('TRCK', '3/10'),
    ...text('TPOS', '2/2'),
    ...text('TYER', '2021'),
    ...text('TSRC', 'DEABC2400001'),
    ...frame('APIC', [0, ...latin1('image/png'), 0, 3, 0, ...picture]),
  ];
  const syncsafe = [(frames.length >>> 21) & 127, (frames.length >>> 14) & 127, (frames.length >>> 7) & 127, frames.length & 127];
  const mpegFrame = [0xff, 0xfb, 0x90, 0x00, ...new Array<number>(413).fill(0)];
  const audio = Array.from({ length: 12 }, () => mpegFrame).flat();
  return Uint8Array.from([...latin1('ID3'), 3, 0, 0, ...syncsafe, ...frames, ...audio]);
}

describe('readLocalTags (echtes music-metadata)', () => {
  it('liest ID3-Tags, Cover und ISRC aus einem Blob', async () => {
    const blob = new Blob([buildMp3()], { type: 'audio/mpeg' });
    const info = await readLocalTags(blob, 'irgendwas.mp3');
    expect(info).toMatchObject({
      title: 'Nachtfahrt',
      artist: 'Lena Marrow',
      album: 'Nachtfahrt (Album)',
      albumArtist: 'Lena Marrow Band',
      trackNumber: 3,
      discNumber: 2,
      year: 2021,
      isrc: 'DEABC2400001',
      fromTags: { title: true, artist: true, album: true },
    });
    expect(info.cover?.mimeType).toBe('image/png');
    expect(Array.from(info.cover?.data ?? [])).toEqual([1, 2, 3, 4]);
    expect(info.durationSec).toBeGreaterThan(0);
  });

  it('wirft bei Nicht-Audio, damit Aufrufer auf den Dateinamen zurückfallen können', async () => {
    await expect(readLocalTags(new Blob(['kein audio, nur text']), 'x.mp3')).rejects.toThrow();
  });
});
