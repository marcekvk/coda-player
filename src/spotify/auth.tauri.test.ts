import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';

// Die Client-ID kommt zur Importzeit aus der Umgebung; hier wird sie für die App-Variante gesetzt.
vi.stubEnv('VITE_SPOTIFY_CLIENT_ID', 'test-client');

const invokeMock = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

const { loadAuth, startLogin } = await import('./auth');
const { TAURI_REDIRECT_URI, getRedirectUri, isLocalhostOrigin, suggestedRedirectUri } = await import('./config');
const { useSpotifyStore } = await import('./useSpotifyStore');

function setTauri(on: boolean): void {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

function tokenFetch() {
  return vi.fn(async () => jsonResponse({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
}

beforeEach(() => {
  invokeMock.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setTauri(true);
});

describe('Spotify-Anmeldung in der App', () => {
  it('nutzt die feste Loopback-Redirect-URI und meldet nicht "localhost" als Fehler', () => {
    expect(TAURI_REDIRECT_URI).toBe('http://127.0.0.1:5174/callback');
    expect(getRedirectUri()).toBe(TAURI_REDIRECT_URI);
    expect(suggestedRedirectUri()).toBe(TAURI_REDIRECT_URI);
    expect(isLocalhostOrigin()).toBe(false);
  });

  it('im Browser bleibt die Redirect-URI die aktuelle Origin', () => {
    setTauri(false);
    expect(getRedirectUri()).toBe(`${window.location.origin}/`);
  });

  it('öffnet die Authorize-URL über den Rust-Befehl und löst den zurückgegebenen Code ein', async () => {
    invokeMock.mockImplementation(async (_command: string, args: { authUrl: string; expectedState: string }) => {
      const url = new URL(args.authUrl);
      expect(url.searchParams.get('redirect_uri')).toBe(TAURI_REDIRECT_URI);
      expect(url.searchParams.get('state')).toBe(args.expectedState);
      return `code=thecode&state=${args.expectedState}`;
    });
    const fetchFn = tokenFetch();
    const result = await startLogin(fetchFn as unknown as typeof fetch);

    expect(result).toEqual({ ok: true, message: 'Mit Spotify verbunden.' });
    expect(invokeMock).toHaveBeenCalledWith('oauth_login', expect.objectContaining({ authUrl: expect.any(String) }));
    const body = new URLSearchParams(((fetchFn.mock.calls[0] as unknown[])[1] as { body: string }).body);
    expect(body.get('code')).toBe('thecode');
    expect(body.get('redirect_uri')).toBe(TAURI_REDIRECT_URI);
    expect(body.get('code_verifier')).toBeTruthy();
    expect(loadAuth()).toMatchObject({ accessToken: 'AT', refreshToken: 'RT' });
  });

  it('weist eine Antwort mit falschem state ab', async () => {
    invokeMock.mockResolvedValue('code=x&state=falsch');
    const fetchFn = tokenFetch();
    const result = await startLogin(fetchFn as unknown as typeof fetch);
    expect(result?.ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(loadAuth()).toBeNull();
  });

  it('meldet Abbruch im Browser verständlich', async () => {
    invokeMock.mockImplementation(async (_c: string, args: { expectedState: string }) =>
      `error=access_denied&state=${args.expectedState}`,
    );
    const result = await startLogin(tokenFetch() as unknown as typeof fetch);
    expect(result).toEqual({ ok: false, message: 'Die Spotify-Anmeldung wurde abgebrochen.' });
  });

  it.each([
    ['port_in_use', /Port 5174/],
    ['timeout', /nicht rechtzeitig/],
    ['open_failed', /open_failed/],
  ])('übersetzt den Rust-Fehler %s', async (code, pattern) => {
    invokeMock.mockRejectedValue(code);
    const result = await startLogin(tokenFetch() as unknown as typeof fetch);
    expect(result?.ok).toBe(false);
    expect(result?.message).toMatch(pattern);
  });
});

describe('Spotify-Store in der App', () => {
  beforeEach(() => useSpotifyStore.setState({ connected: false, connecting: false, message: null }));

  it('zeigt "wartet auf Browser" und danach das Ergebnis', async () => {
    let finish: (value: string) => void = () => undefined;
    invokeMock.mockImplementation(
      (_c: string, args: { expectedState: string }) =>
        new Promise<string>((resolve) => {
          finish = () => resolve(`code=c&state=${args.expectedState}`);
        }),
    );
    vi.stubGlobal('fetch', tokenFetch());
    const pending = useSpotifyStore.getState().connect();
    await vi.waitFor(() => expect(invokeMock).toHaveBeenCalled());
    expect(useSpotifyStore.getState().connecting).toBe(true);
    finish('');
    await pending;
    expect(useSpotifyStore.getState()).toMatchObject({
      connecting: false,
      connected: true,
      message: { kind: 'info', text: 'Mit Spotify verbunden.' },
    });
    vi.unstubAllGlobals();
  });

  it('ein neuer Versuch ersetzt den alten, dessen Abbruch erscheint nicht als Fehler', async () => {
    const rejects: Array<(reason: string) => void> = [];
    invokeMock.mockImplementation(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejects.push(reject);
        }),
    );
    const first = useSpotifyStore.getState().connect();
    await vi.waitFor(() => expect(rejects).toHaveLength(1));
    const second = useSpotifyStore.getState().connect();
    await vi.waitFor(() => expect(rejects).toHaveLength(2));
    rejects[0]('cancelled');
    await first;
    expect(useSpotifyStore.getState().connecting).toBe(true);
    expect(useSpotifyStore.getState().message).toBeNull();
    rejects[1]('timeout');
    await second;
    expect(useSpotifyStore.getState().connecting).toBe(false);
    expect(useSpotifyStore.getState().message?.kind).toBe('error');
  });
});
