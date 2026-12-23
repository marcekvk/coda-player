import { t } from '../i18n';

/** "Artist - Titel.mp3" -> Artist/Titel; sonst ganzer Dateiname als Titel. */
export function parseFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const separator = base.indexOf(' - ');
  if (separator > 0) {
    const artist = base.slice(0, separator).trim();
    const title = base.slice(separator + 3).trim();
    if (artist && title) {
      return { artist, title };
    }
  }
  return { artist: t('local.unknownArtist'), title: base || fileName };
}
