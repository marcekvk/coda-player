import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEY, getAccessToken } from './auth';
import { SPOTIFY_CLIENT_ID } from './config';
import {
  SPOTIFY_APP_STORAGE_KEY,
  getActiveClientId,
  isValidClientId,
  loadSpotifyApp,
  saveSpotifyApp,
} from './clientId';

const OWN_ID = '0123456789abcdef0123456789abcdef';

describe('isValidClientId', () => {
  it('akzeptiert 32 hexadezimale Zeichen, auch mit Leerraum drumherum', () => {
    expect(isValidClientId(OWN_ID)).toBe(true);
    expect(isValidClientId(`  ${OWN_ID.toUpperCase()} `)).toBe(true);
  });

  it('lehnt andere Längen und Zeichen ab', () => {
    expect(isValidClientId('')).toBe(false);
    expect(isValidClientId('abc')).toBe(false);
    expect(isValidClientId(`${OWN_ID}0`)).toBe(false);
    expect(isValidClientId(`${OWN_ID.slice(1)}g`)).toBe(false);
  });
});

describe('Spotify-App-Auswahl', () => {
  beforeEach(() => localStorage.clear());

  it('liest ohne Speicher die mitgelieferte App, wenn vorhanden, sonst eine eigene', () => {
    expect(loadSpotifyApp()).toEqual({
      mode: SPOTIFY_CLIENT_ID ? 'coda' : 'own',
      ownClientId: '',
    });
  });

  it('fällt bei defektem Speicher auf den Standard zurück', () => {
    localStorage.setItem(SPOTIFY_APP_STORAGE_KEY, '{kaputt');
    expect(loadSpotifyApp().ownClientId).toBe('');
    localStorage.setItem(SPOTIFY_APP_STORAGE_KEY, JSON.stringify({ mode: 'apple', ownClientId: 5 }));
    expect(loadSpotifyApp()).toEqual({ mode: SPOTIFY_CLIENT_ID ? 'coda' : 'own', ownClientId: '' });
  });

  it('wechselt von der früher eingebundenen App auf die eigene, wenn keine eingebunden ist', () => {
    localStorage.setItem(SPOTIFY_APP_STORAGE_KEY, JSON.stringify({ mode: 'coda', ownClientId: OWN_ID }));
    expect(loadSpotifyApp()).toEqual({ mode: SPOTIFY_CLIENT_ID ? 'coda' : 'own', ownClientId: OWN_ID });
  });

  it('speichert und lädt die Auswahl, die Client-ID ohne Leerraum', () => {
    saveSpotifyApp({ mode: 'own', ownClientId: `  ${OWN_ID}  ` });
    expect(loadSpotifyApp()).toEqual({ mode: 'own', ownClientId: OWN_ID });
  });

  it('liefert die eigene Client-ID nur im Modus „own“ und nur, wenn sie gültig ist', () => {
    expect(getActiveClientId({ mode: 'own', ownClientId: OWN_ID })).toBe(OWN_ID);
    expect(getActiveClientId({ mode: 'own', ownClientId: 'kurz' })).toBe('');
    expect(getActiveClientId({ mode: 'coda', ownClientId: OWN_ID })).toBe(SPOTIFY_CLIENT_ID);
  });

  it('erneuert ein Token mit der Client-ID, mit der es ausgestellt wurde', async () => {
    localStorage.clear();
    localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({ accessToken: 'old', refreshToken: 'RT', expiresAt: Date.now() - 1000, clientId: OWN_ID }),
    );
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ access_token: 'new', expires_in: 3600 }), { status: 200 }),
    );
    expect(await getAccessToken(fetchFn as unknown as typeof fetch)).toBe('new');
    const body = String((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(new URLSearchParams(body).get('client_id')).toBe(OWN_ID);
    expect(JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? '{}').clientId).toBe(OWN_ID);
  });
});
