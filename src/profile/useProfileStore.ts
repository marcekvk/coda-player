import { create } from 'zustand';
import { detectBrowserLocale, setActiveLocale } from '../i18n';
import type { Locale } from '../i18n';
import { DEFAULT_APP_ICON_CHOICE, isAppIconChoice } from '../theme/appIcon';
import type { AppIconChoice } from '../theme/appIcon';
import { DEFAULT_THEME_CHOICE } from '../theme/theme';
import type { ThemeChoice } from '../theme/theme';
import { DEFAULT_ARTIST_TEXT_SOURCE, isDefaultTextSource } from '../utils/artistInfo';
import type { DefaultTextSource } from '../utils/artistInfo';
import { MAX_DISPLAY_NAME_LENGTH, loadProfile, sanitizeDisplayName, saveProfile } from './profile';
import { DEFAULT_START_VIEW } from './profile';
import type { ArtistLayout, PlaylistLayout, StartView } from './profile';

export interface ProfileState {
  /**
   * Frei wählbarer Name; leer = nicht gesetzt (die Oberfläche zeigt dann "Profil"). Während der
   * Eingabe bleibt der Text unbereinigt (Leerzeichen am Ende); gespeichert wird `sanitizeDisplayName`.
   */
  displayName: string;
  /** Wirksame Sprache: die gewählte, sonst die der Browsersprache. */
  locale: Locale;
  /** Hat der Nutzer die Sprache selbst gewählt? Nur dann wird sie gespeichert und überschreibt den Browser. */
  localeChosen: boolean;
  /** Gewähltes Erscheinungsbild; Standard „system“ (folgt der Systemeinstellung). */
  theme: ThemeChoice;
  /** Hat der Nutzer das Erscheinungsbild selbst gewählt? Nur dann wird es gespeichert. */
  themeChosen: boolean;
  /** App-Icon: automatisch (Standard, folgt dem Erscheinungsbild), dunkel oder hell. Nur eine feste Wahl wird gespeichert. */
  appIcon: AppIconChoice;
  /** Seitenleiste eingeklappt (Icon-Leiste); Standard: aufgeklappt. Nur `true` wird gespeichert. */
  sidebarCollapsed: boolean;
  /** Beim Start im Hintergrund die Ordner-Quellen auf Änderungen prüfen; Standard: an. Nur `false` wird gespeichert. */
  scanOnStart: boolean;
  /** Künstlerinfos anzeigen (Standard: an). */
  artistInfo: boolean;
  /** Spotify als Quelle für Bild und Genres (Standard: an; wirkt nur mit verbundenem Spotify; keine Biografie). */
  artistInfoSpotify: boolean;
  /** Standardquelle für den Text der Künstlerinfos; Standard: Wikipedia. Nur eine abweichende Wahl wird gespeichert. */
  artistInfoSource: DefaultTextSource;
  /** Darstellung der Künstlerliste: Kacheln (Standard) oder Liste. */
  artistLayout: ArtistLayout;
  /** Darstellung der Playlist-Übersicht: Liste (Standard) oder Kacheln. */
  playlistLayout: PlaylistLayout;
  /** Startansicht der App (Standard: Home). */
  startView: StartView;
  /** Musikordner für Kopieren/Verschieben beim Import; leer = noch nicht festgelegt. */
  libraryPath: string;
  /**
   * Plattensammlung in der Seitenleiste zeigen (Standard: aus). Unabhängig davon erscheint sie, sobald Einträge
   * vorhanden sind (siehe `recordsNavVisible`); das Ausschalten löscht nichts.
   */
  recordsEnabled: boolean;
  /** Darstellung der Plattensammlung: Liste (Standard) oder Kacheln. */
  recordLayout: PlaylistLayout;
}

export interface ProfileActions {
  setDisplayName: (name: string) => void;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeChoice) => void;
  /** App-Icon wählen; ungültige Werte werden ignoriert. */
  setAppIcon: (choice: AppIconChoice) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setScanOnStart: (enabled: boolean) => void;
  setArtistInfo: (enabled: boolean) => void;
  /** Schaltet Spotify als Quelle für Bild und Genres ein oder aus. */
  setArtistInfoSpotify: (enabled: boolean) => void;
  /** Standardquelle für den Text; ungültige Werte werden ignoriert. */
  setArtistInfoSource: (source: DefaultTextSource) => void;
  setArtistLayout: (layout: ArtistLayout) => void;
  setPlaylistLayout: (layout: PlaylistLayout) => void;
  setStartView: (view: StartView) => void;
  setLibraryPath: (path: string) => void;
  setRecordsEnabled: (enabled: boolean) => void;
  setRecordLayout: (layout: PlaylistLayout) => void;
  /** Liest das Profil neu aus dem Speicher (für Tests und nach externen Änderungen). */
  reload: () => void;
}

function initialState(): ProfileState {
  const stored = loadProfile();
  return {
    displayName: stored.displayName,
    locale: stored.locale ?? detectBrowserLocale(),
    localeChosen: stored.locale !== undefined,
    theme: stored.theme ?? DEFAULT_THEME_CHOICE,
    themeChosen: stored.theme !== undefined,
    appIcon: stored.appIcon ?? DEFAULT_APP_ICON_CHOICE,
    sidebarCollapsed: stored.sidebarCollapsed === true,
    scanOnStart: stored.scanOnStart !== false,
    artistInfo: stored.artistInfo !== false,
    artistInfoSpotify: stored.artistInfoSpotify !== false,
    artistInfoSource: stored.artistInfoSource ?? DEFAULT_ARTIST_TEXT_SOURCE,
    artistLayout: stored.artistLayout ?? 'grid',
    playlistLayout: stored.playlistLayout ?? 'list',
    startView: stored.startView ?? DEFAULT_START_VIEW,
    libraryPath: stored.libraryPath ?? '',
    recordsEnabled: stored.recordsEnabled === true,
    recordLayout: stored.recordLayout ?? 'list',
  };
}

function persist(state: ProfileState): void {
  saveProfile({
    displayName: sanitizeDisplayName(state.displayName),
    ...(state.localeChosen ? { locale: state.locale } : {}),
    ...(state.themeChosen ? { theme: state.theme } : {}),
    ...(state.appIcon === DEFAULT_APP_ICON_CHOICE ? {} : { appIcon: state.appIcon }),
    ...(state.sidebarCollapsed ? { sidebarCollapsed: true } : {}),
    ...(state.scanOnStart ? {} : { scanOnStart: false }),
    ...(state.artistInfo ? {} : { artistInfo: false }),
    ...(state.artistInfoSpotify ? {} : { artistInfoSpotify: false }),
    ...(state.artistInfoSource === DEFAULT_ARTIST_TEXT_SOURCE ? {} : { artistInfoSource: state.artistInfoSource }),
    ...(state.artistLayout === 'list' ? { artistLayout: 'list' as const } : {}),
    ...(state.playlistLayout === 'grid' ? { playlistLayout: 'grid' as const } : {}),
    ...(state.startView === DEFAULT_START_VIEW ? {} : { startView: state.startView }),
    ...(state.libraryPath ? { libraryPath: state.libraryPath } : {}),
    ...(state.recordsEnabled ? { recordsEnabled: true } : {}),
    ...(state.recordLayout === 'grid' ? { recordLayout: 'grid' as const } : {}),
  });
}

export const useProfileStore = create<ProfileState & ProfileActions>()((set, get) => ({
  ...initialState(),

  setDisplayName: (name) => {
    set({ displayName: name.slice(0, MAX_DISPLAY_NAME_LENGTH) });
    persist(get());
  },

  setLocale: (locale) => {
    set({ locale, localeChosen: true });
    setActiveLocale(locale);
    persist(get());
  },

  setTheme: (theme) => {
    set({ theme, themeChosen: true });
    persist(get());
  },

  setAppIcon: (choice) => {
    if (!isAppIconChoice(choice)) {
      return;
    }
    set({ appIcon: choice });
    persist(get());
  },

  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed });
    persist(get());
  },

  setScanOnStart: (enabled) => {
    set({ scanOnStart: enabled });
    persist(get());
  },

  setArtistInfo: (enabled) => {
    set({ artistInfo: enabled });
    persist(get());
  },

  setArtistInfoSpotify: (enabled) => {
    set({ artistInfoSpotify: enabled });
    persist(get());
  },

  setArtistInfoSource: (source) => {
    if (!isDefaultTextSource(source)) {
      return;
    }
    set({ artistInfoSource: source });
    persist(get());
  },

  setArtistLayout: (layout) => {
    set({ artistLayout: layout });
    persist(get());
  },

  setStartView: (view) => {
    set({ startView: view });
    persist(get());
  },

  setPlaylistLayout: (layout) => {
    set({ playlistLayout: layout });
    persist(get());
  },

  setLibraryPath: (path) => {
    set({ libraryPath: path.trim() });
    persist(get());
  },

  setRecordsEnabled: (enabled) => {
    set({ recordsEnabled: enabled });
    persist(get());
  },

  setRecordLayout: (layout) => {
    set({ recordLayout: layout });
    persist(get());
  },

  reload: () => {
    const state = initialState();
    set(state);
    setActiveLocale(state.locale);
  },
}));

// Beim Laden der Anwendung die Sprache des Profils (bzw. des Browsers) aktivieren.
setActiveLocale(useProfileStore.getState().locale);

/** Anzeigename ohne überflüssigen Leerraum; '' wenn keiner gesetzt ist. */
export const selectDisplayName = (state: ProfileState): string => sanitizeDisplayName(state.displayName);

/** Darstellung der Künstlerübersicht. */
export const selectArtistLayout = (state: ProfileState): ArtistLayout => state.artistLayout;
export const selectPlaylistLayout = (state: ProfileState): PlaylistLayout => state.playlistLayout;
export const selectRecordLayout = (state: ProfileState): PlaylistLayout => state.recordLayout;

/**
 * Soll "Plattensammlung" in der Seitenleiste stehen? Wenn sie eingeschaltet ist oder mindestens ein Eintrag existiert;
 * sonst bleibt der Menüpunkt unsichtbar.
 */
export const recordsNavVisible = (recordsEnabled: boolean, recordCount: number): boolean =>
  recordsEnabled || recordCount > 0;

/** Sind die Künstlerinfos eingeschaltet? */
export const selectArtistInfoEnabled = (state: ProfileState): boolean => state.artistInfo;

/** Musikordner für Kopieren/Verschieben ('' = nicht festgelegt). */
export const selectLibraryPath = (state: ProfileState): string => state.libraryPath;
