import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { buildMetadataPatch, formFromTrack, validateMetadataForm } from './metadataForm';

describe('metadataForm', () => {
  it('übernimmt Werte des Titels ins Formular, fehlende optionale Felder werden leer', () => {
    const form = formFromTrack(makeTrack('a', { albumArtist: 'AA', trackNumber: 3, year: 2020 }));
    expect(form).toMatchObject({ title: 'Titel a', albumArtist: 'AA', trackNumber: '3', discNumber: '', year: '2020' });
  });

  it('verlangt Titel und Künstler', () => {
    const errors = validateMetadataForm({ ...formFromTrack(makeTrack('a')), title: ' ', artist: '' });
    expect(Object.keys(errors).sort()).toEqual(['artist', 'title']);
  });

  it('prüft Zahlenfelder und Jahr', () => {
    const base = formFromTrack(makeTrack('a'));
    expect(validateMetadataForm({ ...base, trackNumber: '0', discNumber: 'x', year: '99' })).toMatchObject({
      trackNumber: expect.any(String),
      discNumber: expect.any(String),
      year: expect.any(String),
    });
    expect(validateMetadataForm({ ...base, trackNumber: '12', discNumber: ' 2 ', year: '2021' })).toEqual({});
    expect(validateMetadataForm({ ...base, trackNumber: '', discNumber: '', year: '' })).toEqual({});
  });

  it('baut den Patch: getrimmt, Zahlen als Zahl, leere optionale Felder als null', () => {
    const patch = buildMetadataPatch({
      title: ' Neu ',
      artist: 'Ich',
      album: '',
      albumArtist: '  ',
      trackNumber: '4',
      discNumber: '',
      year: '1999',
    });
    expect(patch).toEqual({
      title: 'Neu',
      artist: 'Ich',
      album: '',
      albumArtist: null,
      trackNumber: 4,
      discNumber: null,
      year: 1999,
    });
  });
});
