import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TIDAL_AUTH_STORAGE_KEY,
  buildTidalAuthorizeUrl,
  getTidalAccessToken,
  handleTidalRedirectCallback,
  isTidalLoggedIn,
  resetTidalCallbackState,
} from './auth';
import { TIDAL_WEB_CALLBACK_PATH } from './config';

describe('buildTidalAuthorizeUrl', () => {
  it('baut die PKCE-Anmeldeadresse mit Client-ID, Scopes und Challenge', () => {
    const url = new URL(
      buildTidalAuthorizeUrl({
        clientId: 'cid',
        redirectUri: 'http://127.0.0.1:5173/tidal-callback',
        scopes: ['user.read', 'collection.read'],
        state: 'st',
        codeChallenge: 'ch',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://login.tidal.com/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('scope')).toBe('user.read collection.read');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe('ch');
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5173/tidal-callback');
  });
});

describe('handleTidalRedirectCallback', () => {
  beforeEach(() => {
    resetTidalCallbackState();
    sessionStorage.clear();
  });

  it('ignoriert jede andere Adresse (also auch die Spotify-Rückkehr)', async () => {
    window.history.replaceState(null, '', '/?code=abc&state=xyz');
    await expect(handleTidalRedirectCallback(vi.fn() as unknown as typeof fetch)).resolves.toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('meldet eine Ablehnung von Tidal ohne Token-Anfrage', async () => {
    window.history.replaceState(null, '', `${TIDAL_WEB_CALLBACK_PATH}?error=access_denied`);
    const fetchFn = vi.fn();
    const result = await handleTidalRedirectCallback(fetchFn as unknown as typeof fetch);
    expect(result).toEqual({ ok: false, message: expect.any(String) });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/');
  });

  it('lehnt einen falschen State ab, bevor Tokens angefragt werden', async () => {
    window.history.replaceState(null, '', `${TIDAL_WEB_CALLBACK_PATH}?code=c&state=falsch`);
    sessionStorage.setItem('coda-tidal-pkce', JSON.stringify({ verifier: 'v', state: 'richtig', clientId: 'cid' }));
    const fetchFn = vi.fn();
    const result = await handleTidalRedirectCallback(fetchFn as unknown as typeof fetch);
    expect(result?.ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('coda-tidal-pkce')).toBeNull();
  });
});

describe('getTidalAccessToken', () => {
  const expired = () =>
    localStorage.setItem(
      TIDAL_AUTH_STORAGE_KEY,
      JSON.stringify({ accessToken: 'alt', refreshToken: 'RT', expiresAt: Date.now() - 1000, clientId: 'meineTidalApp' }),
    );
  beforeEach(() => localStorage.clear());

  it('erneuert mit der Client-ID, mit der die Sitzung angelegt wurde', async () => {
    expired();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ access_token: 'neu', expires_in: 3600 })));
    await expect(getTidalAccessToken(fetchFn as unknown as typeof fetch)).resolves.toBe('neu');
    const body = String((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(new URLSearchParams(body).get('client_id')).toBe('meineTidalApp');
  });

  it('behält die Sitzung ohne Netz und beendet sie erst, wenn Tidal ablehnt', async () => {
    expired();
    const offline = vi.fn(async () => Promise.reject(new TypeError('offline')));
    await expect(getTidalAccessToken(offline as unknown as typeof fetch)).rejects.toThrow('offline');
    expect(isTidalLoggedIn()).toBe(true);
    const rejected = vi.fn(async () => new Response('{}', { status: 400 }));
    await expect(getTidalAccessToken(rejected as unknown as typeof fetch)).rejects.toThrow(/abgelaufen/);
    expect(isTidalLoggedIn()).toBe(false);
  });
});
