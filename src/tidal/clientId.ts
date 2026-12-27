import { TIDAL_CLIENT_ID } from './config';

/** Die Client-ID der Tidal-App, die der Nutzer selbst im Tidal-Entwicklerportal angelegt hat. */
export const TIDAL_APP_STORAGE_KEY = 'coda-tidal-app';

/** Tidal dokumentiert kein festes Format; ausgeschlossen werden nur offensichtliche Fehleingaben (Leerzeichen, Adressen). */
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidTidalClientId(value: string): boolean {
  return CLIENT_ID_PATTERN.test(value.trim());
}

export function loadOwnTidalClientId(): string {
  try {
    return localStorage.getItem(TIDAL_APP_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveOwnTidalClientId(value: string): void {
  try {
    localStorage.setItem(TIDAL_APP_STORAGE_KEY, value.trim());
  } catch {
    // Ohne Speicher (z. B. privates Fenster) gilt die Eingabe nur für diese Sitzung.
  }
}

/**
 * Client-ID für die nächste Anmeldung: die eigene, sonst die beim Bauen eingebundene (nur private Builds; veröffentlichte
 * Versionen enthalten keine). Leer, wenn keine gültige da ist.
 */
export function getActiveTidalClientId(own: string = loadOwnTidalClientId()): string {
  if (own !== '') {
    return isValidTidalClientId(own) ? own.trim() : '';
  }
  return TIDAL_CLIENT_ID;
}
