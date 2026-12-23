import { isLocale } from '../i18n';
import type { Locale } from '../i18n';
import { DEFAULT_APP_ICON_CHOICE, isAppIconChoice } from '../theme/appIcon';
import type { AppIconChoice } from '../theme/appIcon';
import { isThemeChoice } from '../theme/theme';
import type { ThemeChoice } from '../theme/theme';
import { DEFAULT_ARTIST_TEXT_SOURCE, isDefaultTextSource } from '../utils/artistInfo';
import type { DefaultTextSource } from '../utils/artistInfo';

export const PROFILE_STORAGE_KEY = 'coda-profile';
export const MAX_DISPLAY_NAME_LENGTH = 40;

/**
 * Gespeicherte Profildaten; `locale` bzw. `theme` fehlen, solange der Nutzer keine Sprache bzw. kein
 * Erscheinungsbild gewählt hat (Standard: Browsersprache, „system“).
 * Achtung: Der Startpfad in index.html liest `theme` mit derselben Validierung (siehe theme.init.test.ts).
 */
export interface StoredProfile {
  displayName: string;
  locale?: Locale;
  theme?: ThemeChoice;
  /** Seitenleiste auf die Icon-Leiste eingeklappt; fehlt = aufgeklappt (Standard). */
  sidebarCollapsed?: boolean;
  /** App-Icon (Logo und Dock-Icon): `dark` oder `light`; fehlt = automatisch (folgt dem Erscheinungsbild). Nur eine feste Wahl wird gespeichert. */
  appIcon?: AppIconChoice;
  /** Beim Start im Hintergrund auf Änderungen in den Ordner-Quellen prüfen; fehlt = an (Standard). Nur `false` wird gespeichert. */
  scanOnStart?: boolean;
  /** Künstlerinfos (Bild, Genres, Text) überhaupt anzeigen; fehlt = an. Nur `false` wird gespeichert. */
  artistInfo?: boolean;
  /**
   * Spotify als Quelle für Bild und Genres der Künstlerinfos (Spotify liefert keine Biografie); fehlt = an.
   * Nur `false` wird gespeichert.
   */
  artistInfoSpotify?: boolean;
  /** Standardquelle für den Text der Künstlerinfos; fehlt = Wikipedia (Standard). Nur eine abweichende Wahl wird gespeichert. */
  artistInfoSource?: DefaultTextSource;
  /** Musikordner für "Kopieren"/"Verschieben" beim Import (absoluter Pfad, nur auf diesem Gerät). */
  libraryPath?: string;
  /** Darstellung der Künstlerliste; fehlt = Kacheln. Nur `list` wird gespeichert. */
  artistLayout?: ArtistLayout;
  /** Darstellung der Playlist-Übersicht; fehlt = Liste. Nur `grid` (Kacheln) wird gespeichert. */
  playlistLayout?: PlaylistLayout;
  /** Plattensammlung in der Seitenleiste zeigen (auch ohne Einträge); fehlt = aus (Standard). Nur `true` wird gespeichert. */
  recordsEnabled?: boolean;
  /** Darstellung der Plattensammlung; fehlt = Liste. Nur `grid` (Kacheln) wird gespeichert. */
  recordLayout?: PlaylistLayout;
  /** Startansicht; fehlt = Home. Nur eine andere Ansicht wird gespeichert. */
  startView?: StartView;
}

export type ArtistLayout = 'grid' | 'list';
/** Startansicht der App; Standard ist Home (`discover`). */
export const START_VIEWS = ['discover', 'library', 'artists', 'playlists'] as const;
export type StartView = (typeof START_VIEWS)[number];
export const DEFAULT_START_VIEW: StartView = 'discover';
/** Kacheln | Liste, wie bei den Künstlern; Standard der Playlists ist die Liste (bisheriges Aussehen). */
export type PlaylistLayout = 'grid' | 'list';

export function isArtistLayout(value: unknown): value is ArtistLayout {
  return value === 'grid' || value === 'list';
}

export const EMPTY_PROFILE: StoredProfile = { displayName: '' };

/** Bereinigter Anzeigename: Leerraum zusammengezogen, begrenzt auf `MAX_DISPLAY_NAME_LENGTH`. */
export function sanitizeDisplayName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
}

/** Liest Profildaten aus JSON; ungültige oder fehlende Werte fallen auf die Standardwerte zurück. */
export function parseProfile(raw: string | null): StoredProfile {
  if (!raw) {
    return { ...EMPTY_PROFILE };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...EMPTY_PROFILE };
    }
    return {
      displayName: typeof parsed.displayName === 'string' ? sanitizeDisplayName(parsed.displayName) : '',
      ...(isLocale(parsed.locale) ? { locale: parsed.locale } : {}),
      ...(isThemeChoice(parsed.theme) ? { theme: parsed.theme } : {}),
      // Ungültige Werte und der Standard („auto“) werden nicht übernommen.
      ...(isAppIconChoice(parsed.appIcon) && parsed.appIcon !== DEFAULT_APP_ICON_CHOICE ? { appIcon: parsed.appIcon } : {}),
      // Nur `true` ist eine Abweichung vom Standard; alles andere gilt als aufgeklappt.
      ...(parsed.sidebarCollapsed === true ? { sidebarCollapsed: true } : {}),
      // Nur `false` weicht vom Standard (an) ab.
      ...(parsed.scanOnStart === false ? { scanOnStart: false } : {}),
      ...(parsed.artistInfo === false ? { artistInfo: false } : {}),
      ...(parsed.artistInfoSpotify === false ? { artistInfoSpotify: false } : {}),
      ...(parsed.artistLayout === 'list' ? { artistLayout: 'list' as const } : {}),
      ...(parsed.playlistLayout === 'grid' ? { playlistLayout: 'grid' as const } : {}),
      // Nur `true` weicht vom Standard (aus) ab.
      ...(parsed.recordsEnabled === true ? { recordsEnabled: true } : {}),
      ...(parsed.recordLayout === 'grid' ? { recordLayout: 'grid' as const } : {}),
      ...(typeof parsed.startView === 'string' && (START_VIEWS as readonly string[]).includes(parsed.startView) && parsed.startView !== DEFAULT_START_VIEW
        ? { startView: parsed.startView as StartView }
        : {}),
      ...(typeof parsed.libraryPath === 'string' && parsed.libraryPath.trim() !== ''
        ? { libraryPath: parsed.libraryPath.trim() }
        : {}),
      // Ungültige Werte und der Standard selbst werden nicht übernommen. Der frühere Schalter
      // `artistInfoWikipedia: false` (Wikipedia aus) entspricht der Standardquelle "keine".
      ...(isDefaultTextSource(parsed.artistInfoSource) && parsed.artistInfoSource !== DEFAULT_ARTIST_TEXT_SOURCE
        ? { artistInfoSource: parsed.artistInfoSource }
        : parsed.artistInfoSource === undefined && parsed.artistInfoWikipedia === false
          ? { artistInfoSource: 'none' as const }
        : {}),
    };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function loadProfile(): StoredProfile {
  try {
    return parseProfile(localStorage.getItem(PROFILE_STORAGE_KEY));
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveProfile(profile: StoredProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Speicher voll oder gesperrt: Das Profil gilt dann nur für diese Sitzung.
  }
}

/** Bis zu zwei Initialen (erstes Zeichen der ersten zwei Wörter), großgeschrieben; '' ohne Namen. */
export function profileInitials(name: string): string {
  const words = sanitizeDisplayName(name).split(' ').filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}
