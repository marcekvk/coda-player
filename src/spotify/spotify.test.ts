import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import {
  SpotifyApiError,
  fetchSavedTracks,
  importTracks,
  mapSavedTrack,
  pickCover,
  spotifyRequest,
  toApiError,
} from './api';
import type { SpotifySavedTrackItem, SpotifyTrackObject } from './api';
import {
  AUTH_STORAGE_KEY,
  PKCE_STORAGE_KEY,
  buildAuthorizeUrl,
  getAccessToken,
  handleRedirectCallback,
  loadAuth,
  onAuthChange,
  resetCallbackState,
  startLogin,
} from './auth';
import { codeChallengeFromVerifier, generateCodeVerifier, generateState } from './pkce';
import { SpotifyAdapter } from './spotifyAdapter';
import type { SpotifyPlayerLike, SpotifyPlayerOptions } from './sdk';

const noSleep = async () => undefined;

function spotifyTrack(id: string, overrides: Partial<SpotifyTrackObject> = {}): SpotifyTrackObject {
  return {
    id,
    name: `Song ${id}`,
    type: 'track',
    duration_ms: 200_400,
    external_ids: { isrc: `ISRC${id.toUpperCase().padEnd(8, '0')}` },
    artists: [{ name: 'Eins' }, { name: 'Zwei' }],
    album: { name: 'Album', images: [{ url: 'big.jpg', width: 640, height: 640 }, { url: 'mid.jpg', width: 300, height: 300 }] },
    ...overrides,
  };
}

describe('PKCE', () => {
  it('berechnet die S256-Challenge korrekt (Testvektor aus RFC 7636)', async () => {
    expect(await codeChallengeFromVerifier('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('erzeugt Verifier im erlaubten Alphabet und Längenbereich', () => {
    for (const length of [10, 64, 500]) {
      const verifier = generateCodeVerifier(length);
      expect(verifier).toMatch(/^[A-Za-z0-9\-._~]+$/);
      expect(verifier.length).toBeGreaterThanOrEqual(43);
      expect(verifier.length).toBeLessThanOrEqual(128);
    }
    expect(generateCodeVerifier()).not.toBe(generateCodeVerifier());
    expect(generateState().length).toBeGreaterThan(10);
  });
});

describe('Login', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetCallbackState();
    window.history.replaceState(null, '', '/');
  });

  it('baut die Authorize-URL mit PKCE-Parametern', () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: 'cid',
        redirectUri: 'http://127.0.0.1:5173/',
        scopes: ['streaming', 'user-library-read'],
        state: 'st',
        codeChallenge: 'ch',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.spotify.com/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'cid',
      redirect_uri: 'http://127.0.0.1:5173/',
      scope: 'streaming user-library-read',
      state: 'st',
      code_challenge_method: 'S256',
      code_challenge: 'ch',
    });
  });

  it('startLogin ohne Client-ID wirft einen verständlichen Fehler', async () => {
    await expect(startLogin()).rejects.toThrow(/Client-ID/);
  });

  it('ignoriert URLs ohne Rückkehrparameter', async () => {
    expect(await handleRedirectCallback(vi.fn())).toBeNull();
  });

  it('löst den Code ein, speichert Tokens und räumt die URL auf', async () => {
    sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({ verifier: 'ver', state: 'abc' }));
    window.history.replaceState(null, '', '/?code=thecode&state=abc');
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
    const result = await handleRedirectCallback(fetchFn as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, message: 'Mit Spotify verbunden.' });
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(PKCE_STORAGE_KEY)).toBeNull();
    expect(loadAuth()).toMatchObject({ accessToken: 'AT', refreshToken: 'RT' });

    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(init.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('thecode');
    expect(body.get('code_verifier')).toBe('ver');
  });

  it('teilt das Ergebnis bei Mehrfachaufruf (StrictMode) und löst den Code nur einmal ein', async () => {
    sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({ verifier: 'v', state: 's' }));
    window.history.replaceState(null, '', '/?code=c&state=s');
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: 'AT', expires_in: 3600 }));
    const [a, b] = await Promise.all([
      handleRedirectCallback(fetchFn as unknown as typeof fetch),
      handleRedirectCallback(fetchFn as unknown as typeof fetch),
    ]);
    expect(a).toBe(b);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('lehnt einen falschen State ab, ohne den Code einzulösen', async () => {
    sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({ verifier: 'v', state: 'echt' }));
    window.history.replaceState(null, '', '/?code=c&state=gefaelscht');
    const fetchFn = vi.fn();
    const result = await handleRedirectCallback(fetchFn);
    expect(result?.ok).toBe(false);
    expect(result?.message).toMatch(/State/);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(loadAuth()).toBeNull();
  });

  it('meldet abgebrochene Anmeldung', async () => {
    window.history.replaceState(null, '', '/?error=access_denied');
    const result = await handleRedirectCallback(vi.fn());
    expect(result).toEqual({ ok: false, message: 'Die Spotify-Anmeldung wurde abgebrochen.' });
  });

  it('meldet einen fehlgeschlagenen Token-Austausch', async () => {
    sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({ verifier: 'v', state: 's' }));
    window.history.replaceState(null, '', '/?code=c&state=s');
    const result = await handleRedirectCallback(vi.fn(async () => jsonResponse({}, 400)) as unknown as typeof fetch);
    expect(result?.ok).toBe(false);
    expect(loadAuth()).toBeNull();
  });
});

describe('Zugriffstoken', () => {
  beforeEach(() => localStorage.clear());
  const save = (expiresInMs: number, refreshToken: string | null = 'RT') =>
    localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({ accessToken: 'old', refreshToken, expiresAt: Date.now() + expiresInMs }),
    );

  it('wirft ohne Sitzung', async () => {
    await expect(getAccessToken(vi.fn())).rejects.toThrow(/Nicht mit Spotify verbunden/);
  });

  it('nutzt ein gültiges Token ohne Netzwerk', async () => {
    save(10 * 60_000);
    const fetchFn = vi.fn();
    expect(await getAccessToken(fetchFn)).toBe('old');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('erneuert ein abgelaufenes Token, behält das Refresh-Token und teilt parallele Aufrufe', async () => {
    save(-1000);
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: 'new', expires_in: 3600 }));
    const [a, b] = await Promise.all([
      getAccessToken(fetchFn as unknown as typeof fetch),
      getAccessToken(fetchFn as unknown as typeof fetch),
    ]);
    expect([a, b]).toEqual(['new', 'new']);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(loadAuth()).toMatchObject({ accessToken: 'new', refreshToken: 'RT' });
  });

  it('übernimmt ein rotiertes Refresh-Token', async () => {
    save(-1000);
    await getAccessToken(
      vi.fn(async () => jsonResponse({ access_token: 'n', refresh_token: 'RT2', expires_in: 60 })) as unknown as typeof fetch,
    );
    expect(loadAuth()?.refreshToken).toBe('RT2');
  });

  it('erneuert schon kurz vor Ablauf', async () => {
    save(30_000);
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: 'new', expires_in: 3600 }));
    expect(await getAccessToken(fetchFn as unknown as typeof fetch)).toBe('new');
  });

  it('meldet ab und wirft, wenn die Erneuerung scheitert; Listener werden informiert', async () => {
    save(-1000);
    const listener = vi.fn();
    const off = onAuthChange(listener);
    await expect(
      getAccessToken(vi.fn(async () => jsonResponse({}, 400)) as unknown as typeof fetch),
    ).rejects.toThrow(/abgelaufen/);
    expect(loadAuth()).toBeNull();
    expect(listener).toHaveBeenCalled();
    off();
  });

  it('meldet ab, wenn kein Refresh-Token vorhanden ist', async () => {
    save(-1000, null);
    await expect(getAccessToken(vi.fn())).rejects.toThrow(/abgelaufen/);
    expect(loadAuth()).toBeNull();
  });

  it('ignoriert beschädigte Speicherstände', () => {
    localStorage.setItem(AUTH_STORAGE_KEY, '{kaputt');
    expect(loadAuth()).toBeNull();
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ accessToken: 5 }));
    expect(loadAuth()).toBeNull();
  });
});

describe('Spotify-API', () => {
  const deps = (fetchFn: unknown) => ({
    fetchFn: fetchFn as typeof fetch,
    getToken: async () => 'tok',
    sleep: noSleep,
  });

  it('sendet das Bearer-Token und akzeptiert Pfade wie absolute URLs', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}));
    await spotifyRequest('/me/tracks', {}, deps(fetchFn));
    await spotifyRequest('https://api.spotify.com/v1/me/tracks?offset=50', {}, deps(fetchFn));
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0][0]).toBe('https://api.spotify.com/v1/me/tracks');
    expect(calls[1][0]).toBe('https://api.spotify.com/v1/me/tracks?offset=50');
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('wartet bei 429 gemäß Retry-After und wiederholt', async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 429, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(jsonResponse({ ok: 1 }));
    const response = await spotifyRequest('/x', {}, { fetchFn: fetchFn as unknown as typeof fetch, getToken: async () => 't', sleep });
    expect(response.status).toBe(200);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('gibt nach zu vielen 429 auf', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 429, { 'Retry-After': '0' }));
    const response = await spotifyRequest('/x', {}, deps(fetchFn));
    expect(response.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('übersetzt Fehlerantworten', async () => {
    expect((await toApiError(jsonResponse({}, 401))).message).toMatch(/Sitzung/);
    expect((await toApiError(jsonResponse({}, 403))).message).toMatch(/User Management/);
    const generic = await toApiError(jsonResponse({ error: { message: 'kaputt' } }, 500));
    expect(generic).toBeInstanceOf(SpotifyApiError);
    expect(generic.message).toContain('500');
    expect(generic.message).toContain('kaputt');
  });

  it('wählt das Cover, dessen Breite 300 px am nächsten kommt', () => {
    expect(pickCover([{ url: 'a', width: 640, height: 640 }, { url: 'b', width: 300, height: 300 }, { url: 'c', width: 64, height: 64 }])).toBe('b');
    expect(pickCover([])).toBe('');
    expect(pickCover(undefined)).toBe('');
    expect(pickCover([{ url: 'x', width: null, height: null }])).toBe('x');
  });

  it('wandelt Spotify-Titel um', () => {
    expect(mapSavedTrack({ track: spotifyTrack('abc') })).toEqual({
      isrc: 'ISRCABC00000',
      title: 'Song abc',
      artist: 'Eins, Zwei',
      album: 'Album',
      durationSec: 200,
      coverUrl: 'mid.jpg',
      source: 'spotify',
      sourceId: 'abc',
    });
  });

  it('übernimmt die Album-Künstler, damit Titel mit abweichenden Titelkünstlern im selben Album bleiben', () => {
    const mapped = mapSavedTrack({
      track: spotifyTrack('abc', {
        artists: [{ name: 'Blezz' }],
        album: { name: 'Live & Uncut', artists: [{ name: 'Soul Square' }] },
      }),
    });
    expect(mapped?.albumArtist).toBe('Soul Square');
    expect(mapped?.artist).toBe('Blezz');
    expect(mapSavedTrack({ track: spotifyTrack('abc', { album: { name: 'Album', artists: [] } }) })).not.toHaveProperty('albumArtist');
  });

  it('überspringt lokale Dateien, Episoden, gelöschte Titel und Titel ohne ID', () => {
    expect(mapSavedTrack({ track: null })).toBeNull();
    expect(mapSavedTrack({ track: spotifyTrack('a', { is_local: true }) })).toBeNull();
    expect(mapSavedTrack({ track: spotifyTrack('a', { type: 'episode' }) })).toBeNull();
    expect(mapSavedTrack({ track: spotifyTrack('a', { id: null }) })).toBeNull();
  });

  it('verträgt fehlende ISRC', () => {
    expect(mapSavedTrack({ track: spotifyTrack('a', { external_ids: undefined }) })?.isrc).toBe('');
  });

  it('lädt alle Seiten der gespeicherten Titel', async () => {
    const page = (ids: string[], next: string | null) =>
      jsonResponse({ items: ids.map((id) => ({ track: spotifyTrack(id) })), next, total: 3 });
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(page(['a', 'b'], 'https://api.spotify.com/v1/me/tracks?offset=2&limit=50'))
      .mockResolvedValueOnce(page(['c'], null));
    const progress: number[] = [];
    const items = await fetchSavedTracks({ ...deps(fetchFn), onProgress: (loaded) => progress.push(loaded) });
    expect(items).toHaveLength(3);
    expect(progress).toEqual([2, 3]);
    const urls = (fetchFn.mock.calls as unknown as [string][]).map((c) => c[0]);
    expect(urls[0]).toBe('https://api.spotify.com/v1/me/tracks?limit=50');
    expect(urls[1]).toContain('offset=2');
  });

  it('wirft bei Fehlerantwort', async () => {
    await expect(fetchSavedTracks(deps(vi.fn(async () => jsonResponse({}, 403))))).rejects.toThrow(/User Management/);
  });
});

describe('Import in die Bibliothek', () => {
  beforeEach(() => resetStore());
  const items = (ids: string[]): SpotifySavedTrackItem[] => ids.map((id) => ({ track: spotifyTrack(id) }));

  it('legt Titel an, zählt Übersprungene und ist beim erneuten Import idempotent', () => {
    const first = importTracks([...items(['a', 'b']), { track: null }]);
    expect(first).toEqual({ total: 3, created: 2, merged: 0, skipped: 1 });
    expect(useCodaStore.getState().tracks).toHaveLength(2);
    const second = importTracks(items(['a', 'b']));
    expect(second).toMatchObject({ created: 0, merged: 2 });
    expect(useCodaStore.getState().tracks).toHaveLength(2);
  });

  it('führt Titel mit gleicher ISRC aus anderer Quelle zusammen', () => {
    useCodaStore.getState().addTrackToCoda({
      isrc: 'ISRCA0000000',
      title: 'Lokal',
      artist: 'X',
      album: '',
      durationSec: 200,
      coverUrl: '',
      source: 'apple',
    });
    importTracks(items(['a']));
    const tracks = useCodaStore.getState().tracks;
    expect(tracks).toHaveLength(1);
    expect(tracks[0].sources).toEqual(['apple', 'spotify']);
    expect(tracks[0].sourceIds?.spotify).toBe('a');
  });
});

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

const players: FakePlayer[] = [];
let readyEvent: 'ready' | 'account_error' | 'initialization_error' = 'ready';

class FakePlayer implements SpotifyPlayerLike {
  listeners = new Map<string, (data: unknown) => void>();
  calls: string[] = [];
  constructor(public options: SpotifyPlayerOptions) {
    players.push(this);
  }
  addListener(event: string, callback: (data: unknown) => void): boolean {
    this.listeners.set(event, callback);
    return true;
  }
  async connect(): Promise<boolean> {
    queueMicrotask(() => this.emit(readyEvent, readyEvent === 'ready' ? { device_id: 'dev1' } : { message: 'x' }));
    return true;
  }
  disconnect(): void {
    this.calls.push('disconnect');
  }
  async pause(): Promise<void> {
    this.calls.push('pause');
  }
  async resume(): Promise<void> {
    this.calls.push('resume');
  }
  async seek(ms: number): Promise<void> {
    this.calls.push(`seek:${ms}`);
  }
  async setVolume(v: number): Promise<void> {
    this.calls.push(`volume:${v}`);
  }
  emit(event: string, data: unknown): void {
    this.listeners.get(event)?.(data);
  }
}

describe('SpotifyAdapter', () => {
  const track = makeTrack('t1', {
    sources: ['spotify'],
    activeSource: 'spotify',
    sourceIds: { spotify: 'abc' },
    durationSec: 100,
  });
  let time = 0;
  let fetchFn: ReturnType<typeof vi.fn>;
  let adapter: SpotifyAdapter;

  const stateOf = (over: Record<string, unknown>) => ({
    paused: false,
    position: 0,
    duration: 100_000,
    track_window: { current_track: { id: 'abc' }, previous_tracks: [] },
    ...over,
  });

  beforeEach(() => {
    time = 0;
    players.length = 0;
    readyEvent = 'ready';
    window.Spotify = { Player: FakePlayer as unknown as NonNullable<typeof window.Spotify>['Player'] };
    fetchFn = vi.fn(async () => jsonResponse(null, 204));
    adapter = new SpotifyAdapter({
      getToken: async () => 'tok',
      fetchFn: fetchFn as unknown as typeof fetch,
      loadSdk: async () => undefined,
      now: () => time,
      sleep: noSleep,
      readyTimeoutMs: 50,
    });
  });

  afterEach(() => {
    delete window.Spotify;
  });

  it('startet die Wiedergabe über die Web API auf dem Coda-Gerät', async () => {
    await adapter.play(track);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.spotify.com/v1/me/player/play?device_id=dev1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ uris: ['spotify:track:abc'], position_ms: 0 });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(adapter.getSnapshot()).toMatchObject({ trackId: 't1', isPlaying: true, positionSec: 0 });
  });

  it('nutzt einen Player für mehrere Titel', async () => {
    await adapter.play(track);
    await adapter.play(makeTrack('t2', { sources: ['spotify'], sourceIds: { spotify: 'def' } }));
    expect(players).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('lehnt Titel ohne Spotify-ID oder Quelle ab', async () => {
    await expect(adapter.play(makeTrack('x', { sources: ['spotify'] }))).rejects.toThrow(/keine Spotify-ID/);
    await expect(adapter.play(makeTrack('y'))).rejects.toThrow(/keine Spotify-Quelle/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('meldet fehlendes Premium (HTTP 403) und setzt zurück', async () => {
    fetchFn.mockResolvedValueOnce(jsonResponse({}, 403));
    await expect(adapter.play(track)).rejects.toThrow(/Premium/);
    expect(adapter.getSnapshot().trackId).toBeNull();
  });

  it('meldet fehlendes Premium schon beim Player-Start (account_error)', async () => {
    readyEvent = 'account_error';
    await expect(adapter.play(track)).rejects.toThrow(/Premium/);
    expect(players[0].calls).toContain('disconnect');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('meldet nicht unterstützte Browser (initialization_error)', async () => {
    readyEvent = 'initialization_error';
    await expect(adapter.play(track)).rejects.toThrow(/unterstützt.*\(x\)/);
  });

  it('wiederholt bei 404 (Gerät noch unbekannt) einmal', async () => {
    fetchFn.mockResolvedValueOnce(jsonResponse({}, 404)).mockResolvedValueOnce(jsonResponse(null, 204));
    await adapter.play(track);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(adapter.getSnapshot().isPlaying).toBe(true);
  });

  it('meldet 404 nach dem zweiten Versuch', async () => {
    fetchFn.mockResolvedValue(jsonResponse({}, 404));
    await expect(adapter.play(track)).rejects.toThrow(/nicht gefunden/);
  });

  it('läuft die Position mit der Uhr weiter, friert beim Pausieren ein und setzt fort', async () => {
    await adapter.play(track);
    time += 10_000;
    expect(adapter.getSnapshot().positionSec).toBe(10);
    adapter.pause();
    time += 30_000;
    expect(adapter.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 10 });
    expect(players[0].calls).toContain('pause');
    await adapter.resume();
    time += 5_000;
    expect(adapter.getSnapshot().positionSec).toBe(15);
    expect(players[0].calls).toContain('resume');
  });

  it('korrigiert die Position anhand von player_state_changed', async () => {
    await adapter.play(track);
    players[0].emit('player_state_changed', stateOf({ position: 42_000 }));
    expect(adapter.getSnapshot()).toMatchObject({ positionSec: 42, isPlaying: true });
    players[0].emit('player_state_changed', stateOf({ position: 42_000, paused: true }));
    expect(adapter.getSnapshot().isPlaying).toBe(false);
  });

  it('ignoriert Zustandsmeldungen anderer Titel und null', async () => {
    await adapter.play(track);
    players[0].emit('player_state_changed', stateOf({ position: 9_000, track_window: { current_track: { id: 'fremd' }, previous_tracks: [] } }));
    players[0].emit('player_state_changed', null);
    expect(adapter.getSnapshot().positionSec).toBe(0);
  });

  it('erkennt das Titelende und meldet exakt die Titellänge', async () => {
    await adapter.play(track);
    players[0].emit(
      'player_state_changed',
      stateOf({ paused: true, position: 0, track_window: { current_track: { id: 'abc' }, previous_tracks: [{ id: 'abc' }] } }),
    );
    expect(adapter.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 100 });
  });

  it('erkennt das Titelende auch, wenn der Player pausiert kurz vor der Länge stehen bleibt', async () => {
    await adapter.play(track);
    players[0].emit('player_state_changed', stateOf({ paused: true, position: 99_400 }));
    expect(adapter.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 100 });
  });

  it('ein Pausieren mitten im Titel ist kein Ende', async () => {
    await adapter.play(track);
    players[0].emit('player_state_changed', stateOf({ paused: true, position: 50_000 }));
    expect(adapter.getSnapshot().positionSec).toBe(50);
  });

  it('startet nach dem Ende bei seek(0) + resume() neu, ohne seek-Aufruf am Player', async () => {
    await adapter.play(track);
    players[0].emit(
      'player_state_changed',
      stateOf({ paused: true, position: 0, track_window: { current_track: { id: 'abc' }, previous_tracks: [{ id: 'abc' }] } }),
    );
    adapter.seek(0);
    await adapter.resume();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const body = JSON.parse((fetchFn.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toEqual({ uris: ['spotify:track:abc'], position_ms: 0 });
    expect(players[0].calls.some((c) => c.startsWith('seek'))).toBe(false);
    expect(adapter.getSnapshot().isPlaying).toBe(true);
  });

  it('springt per Player-seek, außer bei fast unveränderter Position', async () => {
    await adapter.play(track);
    adapter.seek(0.2);
    expect(players[0].calls.some((c) => c.startsWith('seek'))).toBe(false);
    adapter.seek(40);
    expect(players[0].calls).toContain('seek:40000');
    adapter.seek(9999);
    expect(adapter.getSnapshot().positionSec).toBe(100);
  });

  it('stop pausiert und vergisst den Titel; setVolume reicht an den Player durch', async () => {
    await adapter.play(track);
    adapter.setVolume(5);
    expect(players[0].calls).toContain('volume:1');
    adapter.stop();
    expect(players[0].calls).toContain('pause');
    expect(adapter.getSnapshot().trackId).toBeNull();
  });

  it('shutdown trennt den Player, ein späteres play baut einen neuen auf', async () => {
    await adapter.play(track);
    adapter.shutdown();
    expect(players[0].calls).toContain('disconnect');
    await adapter.play(track);
    expect(players).toHaveLength(2);
  });

  it('liefert dem SDK das Token über getOAuthToken', async () => {
    await adapter.play(track);
    const token = await new Promise<string>((resolve) => players[0].options.getOAuthToken(resolve));
    expect(token).toBe('tok');
  });

  it('bricht ab, wenn der Player nie "ready" meldet', async () => {
    readyEvent = 'x' as 'ready';
    class SilentPlayer extends FakePlayer {
      async connect(): Promise<boolean> {
        return true;
      }
    }
    window.Spotify = { Player: SilentPlayer as unknown as NonNullable<typeof window.Spotify>['Player'] };
    await expect(adapter.play(track)).rejects.toThrow(/rechtzeitig/);
  });
});

describe('Scopes', () => {
  it('fordern zusätzlich das Lesen privater und gemeinsam bearbeiteter Playlists an', async () => {
    const { SPOTIFY_SCOPES } = await import('./config');
    expect(SPOTIFY_SCOPES).toEqual(
      expect.arrayContaining(['playlist-read-private', 'playlist-read-collaborative', 'streaming', 'user-library-read']),
    );
  });
});
