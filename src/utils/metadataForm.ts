import { t } from '../i18n';
import type { TrackMetadataPatch } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';

/** Eingabewerte des Metadaten-Dialogs (alles Text, wie im Formular). */
export interface MetadataFormValues {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: string;
  discNumber: string;
  year: string;
}

export type MetadataFormErrors = Partial<Record<keyof MetadataFormValues, string>>;

export function formFromTrack(track: CodaTrack): MetadataFormValues {
  return {
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.albumArtist ?? '',
    trackNumber: track.trackNumber?.toString() ?? '',
    discNumber: track.discNumber?.toString() ?? '',
    year: track.year?.toString() ?? '',
  };
}

const isWholeNumber = (text: string): boolean => /^\d+$/.test(text.trim());

export function validateMetadataForm(values: MetadataFormValues): MetadataFormErrors {
  const errors: MetadataFormErrors = {};
  if (values.title.trim() === '') {
    errors.title = t('validation.title');
  }
  if (values.artist.trim() === '') {
    errors.artist = t('validation.artist');
  }
  for (const key of ['trackNumber', 'discNumber'] as const) {
    const text = values[key].trim();
    if (text !== '' && (!isWholeNumber(text) || Number(text) < 1 || Number(text) > 999)) {
      errors[key] = t('validation.number');
    }
  }
  const year = values.year.trim();
  if (year !== '' && (!isWholeNumber(year) || Number(year) < 1000 || Number(year) > 9999)) {
    errors.year = t('validation.year');
  }
  return errors;
}

/** Patch für `updateTrackMetadata`: leere optionale Felder entfernen den Wert (`null`). */
export function buildMetadataPatch(values: MetadataFormValues): TrackMetadataPatch {
  const optionalText = (text: string) => (text.trim() === '' ? null : text.trim());
  const optionalNumber = (text: string) => (text.trim() === '' ? null : Number(text.trim()));
  return {
    title: values.title.trim(),
    artist: values.artist.trim(),
    album: values.album.trim(),
    albumArtist: optionalText(values.albumArtist),
    trackNumber: optionalNumber(values.trackNumber),
    discNumber: optionalNumber(values.discNumber),
    year: optionalNumber(values.year),
  };
}
