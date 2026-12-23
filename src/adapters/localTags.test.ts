import { describe, expect, it } from 'vitest';
import { infoFromFileName, mapAudioMetadata } from './localTags';
import type { AudioMetadataLike } from './localTags';

const cover = { format: 'image/png', data: new Uint8Array([1, 2, 3]) };

const full: AudioMetadataLike = {
  common: {
    title: '  Nachtfahrt ',
    artist: 'Lena Marrow',
    album: 'Nachtfahrt',
    albumArtist: 'Lena Marrow & Band',
    trackNumber: 3,
    discNumber: 2,
    year: 2021,
    isrcs: ['de-abc-24-00001'],
    picture: [cover],
  },
  format: { duration: 200.2 },
};

describe('mapAudioMetadata', () => {
  it('übernimmt alle Tags und rundet die Dauer auf', () => {
    expect(mapAudioMetadata(full, 'egal.mp3')).toEqual({
      title: 'Nachtfahrt',
      artist: 'Lena Marrow',
      album: 'Nachtfahrt',
      albumArtist: 'Lena Marrow & Band',
      trackNumber: 3,
      discNumber: 2,
      year: 2021,
      durationSec: 201,
      isrc: 'DEABC2400001',
      cover: { data: cover.data, mimeType: 'image/png' },
      fromTags: { title: true, artist: true, album: true },
    });
  });

  it('fällt ohne Tags auf den Dateinamen zurück', () => {
    const info = mapAudioMetadata({ common: {}, format: {} }, 'Lena Marrow - Nachtfahrt.mp3');
    expect(info).toMatchObject({
      title: 'Nachtfahrt',
      artist: 'Lena Marrow',
      album: '',
      isrc: '',
      cover: null,
      fromTags: { title: false, artist: false, album: false },
    });
    expect(info).not.toHaveProperty('trackNumber');
    expect(info).not.toHaveProperty('durationSec');
  });

  it('ergänzt nur fehlende Felder aus dem Dateinamen', () => {
    const info = mapAudioMetadata(
      { common: { title: 'Aus Tag' }, format: {} },
      'Lena Marrow - Aus Datei.mp3',
    );
    expect(info).toMatchObject({ title: 'Aus Tag', artist: 'Lena Marrow' });
    expect(info.fromTags).toEqual({ title: true, artist: false, album: false });
  });

  it('nutzt den Album-Künstler, wenn der Künstler fehlt', () => {
    const info = mapAudioMetadata(
      { common: { title: 'T', albumArtist: 'Various' }, format: {} },
      'x.mp3',
    );
    expect(info.artist).toBe('Various');
    expect(info.fromTags.artist).toBe(true);
  });

  it('liest das Jahr aus date oder originalYear und verwirft Unsinn', () => {
    expect(mapAudioMetadata({ common: { date: '2019-05-03' }, format: {} }, 'x.mp3').year).toBe(2019);
    expect(mapAudioMetadata({ common: { originalYear: 1987 }, format: {} }, 'x.mp3').year).toBe(1987);
    expect(mapAudioMetadata({ common: { year: 0, date: 'unbekannt' }, format: {} }, 'x.mp3').year).toBeUndefined();
  });

  it('verwirft ungültige ISRCs und nimmt die erste gültige', () => {
    expect(mapAudioMetadata({ common: { isrcs: ['kaputt'] }, format: {} }, 'x.mp3').isrc).toBe('');
    expect(
      mapAudioMetadata({ common: { isrcs: ['', 'kaputt', 'us-s1z-99-00001'] }, format: {} }, 'x.mp3').isrc,
    ).toBe('USS1Z9900001');
  });

  it('verwirft ungültige Nummern und leere Cover', () => {
    const info = mapAudioMetadata(
      {
        common: { trackNumber: 0, discNumber: -1, picture: [{ format: 'image/png', data: new Uint8Array() }] },
        format: { duration: 0 },
      },
      'x.mp3',
    );
    expect(info).not.toHaveProperty('trackNumber');
    expect(info).not.toHaveProperty('discNumber');
    expect(info).not.toHaveProperty('durationSec');
    expect(info.cover).toBeNull();
  });

  it('unterstellt JPEG, wenn das Bild keinen Typ nennt', () => {
    const info = mapAudioMetadata(
      { common: { picture: [{ format: '', data: new Uint8Array([9]) }] }, format: {} },
      'x.mp3',
    );
    expect(info.cover?.mimeType).toBe('image/jpeg');
  });
});

describe('infoFromFileName', () => {
  it('liefert nur Dateiname-Metadaten', () => {
    expect(infoFromFileName('A - B.flac')).toMatchObject({ artist: 'A', title: 'B', album: '', cover: null });
  });
});
