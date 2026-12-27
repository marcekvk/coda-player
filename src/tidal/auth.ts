import { t } from '../i18n';
import { isTauri } from '../platform/isTauri';
import { OAUTH_CALLBACK_PORT } from '../spotify/config';
import { codeChallengeFromVerifier, generateCodeVerifier, generateState } from '../spotify/pkce';
import {
  TIDAL_AUTHORIZE_URL,
  TIDAL_SCOPES,
  TIDAL_TOKEN_URL,
  TIDAL_WEB_CALLBACK_PATH,
  tidalRedirectUri,
} from './config';
import { getActiveTidalClientId } from './clientId';

export const TIDAL_AUTH_STORAGE_KEY = 'coda-tidal-auth';
export const TIDAL_PKCE_STORAGE_KEY = 'coda-tidal-pkce';
/** Token schon kurz vor Ablauf erneuern, damit keine Anfrage mit abgelaufenem Token startet. */
const EXPIRY_MARGIN_MS = 60_000;

export interface StoredTidalAuth {
  accessToken: string;
  refreshToken: string | null;
  /** Ablaufzeitpunkt in ms seit Epoche. */
  expiresAt: number;
  /** Client-ID, mit der die Tokens ausgestellt wurden; Erneuerung braucht dieselbe. */
  clientId: string;
}

export interface TidalCallbackResult {
  ok: boolean;
  message: string;
}

type FetchFn = typeof fetch;

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

// ---------------------------------------------------------------------------
// Persistenz (wie bei Spotify: nur localStorage, kein Client-Secret bei PKCE)
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();

/** Benachrichtigt bei Login, Logout und abgelaufener Sitzung. Gibt die Abmeldefunktion zurück. */
export function onTidalAuthChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function loadTidalAuth(): StoredTidalAuth | null {
  try {
    const raw = localStorage.getItem(TIDAL_AUTH_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredTidalAuth>;
    if (typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAt: parsed.expiresAt,
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId : '',
    };
  } catch {
    return null;
  }
}

function saveTidalAuth(auth: StoredTidalAuth): void {
  localStorage.setItem(TIDAL_AUTH_STORAGE_KEY, JSON.stringify(auth));
  notify();
}

export function clearTidalAuth(): void {
  localStorage.removeItem(TIDAL_AUTH_STORAGE_KEY);
  notify();
}

export function isTidalLoggedIn(): boolean {
  return loadTidalAuth() !== null;
}

// ---------------------------------------------------------------------------
// Login (Authorization Code mit PKCE)
// ---------------------------------------------------------------------------

export interface TidalAuthorizeUrlInput {
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  state: string;
  codeChallenge: string;
}

export function buildTidalAuthorizeUrl(input: TidalAuthorizeUrlInput): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: input.scopes.join(' '),
    state: input.state,
    code_challenge_method: 'S256',
    code_challenge: input.codeChallenge,
  });
  return `${TIDAL_AUTHORIZE_URL}?${params.toString()}`;
}

interface PkceSession {
  verifier?: string;
  state?: string;
  clientId?: string;
}

/**
 * Startet die Tidal-Anmeldung. Im Browser leitet sie zu Tidal um (Ergebnis `null`; den Rückweg verarbeitet
 * `handleTidalRedirectCallback`). In der App öffnet sie den Systembrowser und wartet auf den Loopback-Listener.
 */
export async function startTidalLogin(fetchFn: FetchFn = fetch): Promise<TidalCallbackResult | null> {
  const clientId = getActiveTidalClientId();
  if (!clientId) {
    throw new Error(t('tidal.msg.clientIdMissing'));
  }
  const verifier = generateCodeVerifier();
  const state = generateState();
  const codeChallenge = await codeChallengeFromVerifier(verifier);
  const authorizeUrl = buildTidalAuthorizeUrl({
    clientId,
    redirectUri: tidalRedirectUri(),
    scopes: TIDAL_SCOPES,
    state,
    codeChallenge,
  });

  if (isTauri()) {
    return loginViaSystemBrowser(authorizeUrl, { verifier, state, clientId }, fetchFn);
  }
  sessionStorage.setItem(TIDAL_PKCE_STORAGE_KEY, JSON.stringify({ verifier, state, clientId }));
  window.location.assign(authorizeUrl);
  return null;
}

function describeAppLoginError(cause: unknown): string {
  const code = typeof cause === 'string' ? cause : cause instanceof Error ? cause.message : 'unknown';
  switch (code) {
    case 'port_in_use':
      return t('auth.portInUse', { port: String(OAUTH_CALLBACK_PORT) });
    case 'timeout':
      return t('auth.timeout');
    case 'cancelled':
      return t('auth.cancelled');
    default:
      return t('auth.appFailed', { code });
  }
}

async function loginViaSystemBrowser(
  authorizeUrl: string,
  pkce: Required<PkceSession>,
  fetchFn: FetchFn,
): Promise<TidalCallbackResult> {
  let query: string;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    query = await invoke<string>('oauth_login', { authUrl: authorizeUrl, expectedState: pkce.state });
  } catch (cause) {
    return { ok: false, message: describeAppLoginError(cause) };
  }
  const params = new URLSearchParams(query);
  return redeemTidalAuthorization(
    { code: params.get('code'), error: params.get('error'), state: params.get('state') },
    pkce,
    fetchFn,
  );
}

/** Antwort des Token-Endpunkts mit Fehlerstatus; Netzwerkfehler sind keine. */
class TidalTokenError extends Error {
  constructor(readonly status: number) {
    super(t('tidal.msg.tokenRequest', { status: String(status) }));
    this.name = 'TidalTokenError';
  }
}

async function requestToken(body: Record<string, string>, fetchFn: FetchFn): Promise<TokenResponse> {
  const response = await fetchFn(TIDAL_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  if (!response.ok) {
    throw new TidalTokenError(response.status);
  }
  return (await response.json()) as TokenResponse;
}

function storeTokens(token: TokenResponse, previousRefreshToken: string | null, clientId: string): void {
  saveTidalAuth({
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? previousRefreshToken,
    expiresAt: Date.now() + token.expires_in * 1000,
    clientId,
  });
}

interface AuthorizationResult {
  code: string | null;
  error: string | null;
  state: string | null;
}

/** Prüft `state`, löst den Code per PKCE gegen Tokens ein und speichert sie. */
async function redeemTidalAuthorization(
  result: AuthorizationResult,
  pkce: PkceSession,
  fetchFn: FetchFn,
): Promise<TidalCallbackResult> {
  if (result.error) {
    return {
      ok: false,
      message:
        result.error === 'access_denied'
          ? t('auth.cancelled')
          : t('tidal.msg.rejected', { error: result.error }),
    };
  }
  if (!pkce.verifier || !pkce.state || pkce.state !== result.state) {
    return { ok: false, message: t('auth.invalidState') };
  }
  const clientId = pkce.clientId || getActiveTidalClientId();
  try {
    const token = await requestToken(
      {
        client_id: clientId,
        grant_type: 'authorization_code',
        code: result.code ?? '',
        redirect_uri: tidalRedirectUri(),
        code_verifier: pkce.verifier,
      },
      fetchFn,
    );
    storeTokens(token, null, clientId);
    return { ok: true, message: t('tidal.msg.connected') };
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : t('auth.failed') };
  }
}

let callbackPromise: Promise<TidalCallbackResult | null> | null = null;

/** Nur für Tests. */
export function resetTidalCallbackState(): void {
  callbackPromise = null;
}

/**
 * Verarbeitet die Rückkehr von Tidal auf `/tidal-callback` (Web). Liefert `null` auf jeder anderen Adresse.
 * Die Parameter verschwinden sofort aus der Adresszeile; der Code ist nur einmal einlösbar.
 */
export function handleTidalRedirectCallback(fetchFn: FetchFn = fetch): Promise<TidalCallbackResult | null> {
  if (callbackPromise) {
    return callbackPromise;
  }
  if (window.location.pathname !== TIDAL_WEB_CALLBACK_PATH) {
    return Promise.resolve(null);
  }
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const state = params.get('state');
  window.history.replaceState(null, '', '/');

  callbackPromise = (async (): Promise<TidalCallbackResult> => {
    let pkce: PkceSession = {};
    try {
      pkce = JSON.parse(sessionStorage.getItem(TIDAL_PKCE_STORAGE_KEY) ?? '{}') as PkceSession;
    } catch {
      pkce = {};
    }
    sessionStorage.removeItem(TIDAL_PKCE_STORAGE_KEY);
    return redeemTidalAuthorization({ code, error, state }, pkce, fetchFn);
  })();
  return callbackPromise;
}

// ---------------------------------------------------------------------------
// Zugriffstoken
// ---------------------------------------------------------------------------

let refreshing: Promise<string> | null = null;

/** Gültiges Zugriffstoken; erneuert es bei Bedarf. Wirft, wenn keine Sitzung mehr besteht. */
export async function getTidalAccessToken(fetchFn: FetchFn = fetch): Promise<string> {
  const auth = loadTidalAuth();
  if (!auth) {
    throw new Error(t('tidal.msg.notConnected'));
  }
  if (auth.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return auth.accessToken;
  }
  if (!auth.refreshToken) {
    clearTidalAuth();
    throw new Error(t('tidal.msg.expired'));
  }
  // Parallele Aufrufe teilen sich eine Erneuerung.
  refreshing ??= (async () => {
    const clientId = auth.clientId || getActiveTidalClientId();
    try {
      const token = await requestToken(
        {
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: auth.refreshToken ?? '',
        },
        fetchFn,
      );
      storeTokens(token, auth.refreshToken, clientId);
      return token.access_token;
    } catch (cause) {
      // Nur eine Ablehnung (4xx) beendet die Sitzung; ohne Netz oder bei Störungen bei Tidal bleibt sie bestehen.
      if (cause instanceof TidalTokenError && cause.status >= 400 && cause.status < 500 && cause.status !== 429) {
        clearTidalAuth();
        throw new Error(t('tidal.msg.expired'));
      }
      throw cause;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
