import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { MAX_SHARE_FIELD_CHARS, shareAlbumText, shareArtistOf, shareArtistText, sharePlaylistSummaryText, shareTrackText } from './shareText';

describe('shareTrackText: "Interpret\\nAlbum\\nTitel"', () => {
  it('Interpret, Album, Titel in dieser Reihenfolge, ohne Link', () => {
    const text = shareTrackText(makeTrack('a', { artist: 'Lena', album: 'Nachtfahrt', title: 'Lied 1' }));
    expect(text).toBe('Lena\nNachtfahrt\nLied 1');
    expect(text).not.toMatch(/https?:/);
  });
  it('Interpret ist der Album-Künstler, sonst der Künstler', () => {
    expect(shareTrackText(makeTrack('a', { artist: 'Gast', albumArtist: 'Lena', album: 'A', title: 'T' }))).toBe('Lena\nA\nT');
    expect(shareTrackText(makeTrack('a', { artist: 'Gast', albumArtist: '  ', album: 'A', title: 'T' }))).toBe('Gast\nA\nT');
  });
  it('der Sampler-Platzhalter "Various Artists" gilt nicht als Interpret', () => {
    const track = makeTrack('a', { artist: 'Gast', albumArtist: 'Various Artists', album: 'Sampler', title: 'T' });
    expect(shareArtistOf(track)).toBe('Gast');
    expect(shareTrackText(track)).toBe('Gast\nSampler\nT');
  });
  it('leere Angaben entfallen samt Zeile', () => {
    expect(shareTrackText(makeTrack('a', { artist: '', album: '', title: 'Nur Titel' }))).toBe('Nur Titel');
    expect(shareTrackText(makeTrack('a', { artist: 'Tom', album: '  ', title: 'T' }))).toBe('Tom\nT');
    expect(shareTrackText(makeTrack('a', { artist: '', album: 'A', title: '' }))).toBe('A');
    expect(shareTrackText(makeTrack('a', { artist: '', album: '', title: '' }))).toBe('');
  });
  it('Sonderzeichen bleiben erhalten, Ränder werden getrimmt, innere Zeilenumbrüche werden zu Leerzeichen', () => {
    const text = shareTrackText(
      makeTrack('a', { artist: ' Björk ', album: 'Homogénic "Live" & <mehr>', title: 'Jóga\nTeil 2 🎵' }),
    );
    expect(text).toBe('Björk\nHomogénic "Live" & <mehr>\nJóga Teil 2 🎵');
    expect(text.split('\n')).toHaveLength(3);
  });
  it('begrenzt jede Angabe auf die Höchstlänge', () => {
    const long = 'x'.repeat(MAX_SHARE_FIELD_CHARS + 50);
    const lines = shareTrackText(makeTrack('a', { artist: long, album: 'A', title: 'T' })).split('\n');
    expect(lines[0]).toHaveLength(MAX_SHARE_FIELD_CHARS);
    expect(lines).toHaveLength(3);
  });
});

describe('shareAlbumText: "Interpret\\nAlbum"', () => {
  it('Interpret und Album', () => {
    expect(shareAlbumText({ artist: 'Lena', title: 'Nachtfahrt' })).toBe('Lena\nNachtfahrt');
  });
  it('leere Angaben entfallen; "Ohne Album" teilt nur den Interpreten', () => {
    expect(shareAlbumText({ artist: '', title: 'Nachtfahrt' })).toBe('Nachtfahrt');
    expect(shareAlbumText({ artist: 'Tom', title: 'Ohne Album', isNoAlbum: true })).toBe('Tom');
  });
});

describe('shareArtistText: nur der Interpret', () => {
  it('liefert den getrimmten Namen', () => {
    expect(shareArtistText('  Lena Marrow ')).toBe('Lena Marrow');
    expect(shareArtistText('')).toBe('');
  });
});

describe('sharePlaylistSummaryText: "Name\nAnzahl Titel"', () => {
  it('Name und Anzahl in zwei Zeilen, ohne Link', () => {
    const text = sharePlaylistSummaryText('Roadtrip', '12 Titel');
    expect(text).toBe('Roadtrip\n12 Titel');
    expect(text).not.toMatch(/https?:/);
  });

  it('trimmt, macht aus Zeilenumbrüchen im Namen Leerzeichen und lässt Leeres weg', () => {
    expect(sharePlaylistSummaryText('  Mix\nTeil 2 ', '0 Titel')).toBe('Mix Teil 2\n0 Titel');
    expect(sharePlaylistSummaryText('', '3 Titel')).toBe('3 Titel');
  });
});
