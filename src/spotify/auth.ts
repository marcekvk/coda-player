import { t } from '../i18n';
import { isTauri } from '../platform/isTauri';
import {
  OAUTH_CALLBACK_PORT,
  SPOTIFY_AUTHORIZE_URL,
  SPOTIFY_SCOPES,
  SPOTIFY_TOKEN_URL,
  getRedirectUri,
} from './config';
import { getActiveClientId } from './clientId';
import { codeChallengeFromVerifier, generateCodeVerifier, generateState } from './pkce';
import { TIDAL_WEB_CALLBACK_PATH } from '../tidal/config';

export const AUTH_STORAGE_KEY = 'coda-spotify-auth';
export const PKCE_STORAGE_KEY = 'coda-spotify-pkce';
/** Token schon kurz vor Ablauf erneuern, damit keine Anfrage mit abgelaufenem Token startet. */
const EXPIRY_MARGIN_MS = 60_000;

export interface StoredAuth {
  accessToken: string;
  refreshToken: string | null;
  /** Ablaufzeitpunkt in ms seit Epoche. */
  expiresAt: number;
  /** Client-ID der App, mit der die Tokens ausgestellt wurden; Erneuerung braucht dieselbe. */
  clientId?: string;
}

export interface CallbackResult {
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
// Persistenz. Tokens liegen in localStorage: für eine reine Client-App mit PKCE üblich,
// aber für Skripte auf derselben Origin lesbar. Es gibt kein Client-Secret.
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();

/** Benachrichtigt bei Login, Logout und abgelaufener Sitzung. Gibt die Abmeldefunktion zurück. */
export function onAuthChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function loadAuth(): StoredAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAt: parsed.expiresAt,
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId : undefined,
    };
  } catch {
    return null;
  }
}

function saveAuth(auth: StoredAuth): void {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
  notify();
}

export function clearAuth(): void {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  notify();
}

export function isLoggedIn(): boolean {
  return loadAuth() !== null;
}

// ---------------------------------------------------------------------------
// Login (Authorization Code mit PKCE)
// ---------------------------------------------------------------------------

export interface AuthorizeUrlInput {
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  state: string;
  codeChallenge: string;
}

export function buildAuthorizeUrl(input: AuthorizeUrlInput): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: input.scopes.join(' '),
    state: input.state,
    code_challenge_method: 'S256',
    code_challenge: input.codeChallenge,
  });
  return `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Startet die Anmeldung. Im Browser leitet sie zu Spotify um (Ergebnis `null`; den Rückweg
 * verarbeitet `handleRedirectCallback`). In der App öffnet sie den Systembrowser und wartet auf
 * den Rust-Loopback-Listener; das Ergebnis der Anmeldung kommt dann direkt zurück.
 */
export async function startLogin(fetchFn: FetchFn = fetch): Promise<CallbackResult | null> {
  const clientId = getActiveClientId();
  if (!clientId) {
    throw new Error(t('auth.clientIdMissing'));
  }
  const verifier = generateCodeVerifier();
  const state = generateState();
  const codeChallenge = await codeChallengeFromVerifier(verifier);
  const authorizeUrl = buildAuthorizeUrl({
    clientId,
    redirectUri: getRedirectUri(),
    scopes: SPOTIFY_SCOPES,
    state,
    codeChallenge,
  });

  if (isTauri()) {
    return loginViaSystemBrowser(authorizeUrl, { verifier, state, clientId }, fetchFn);
  }
  sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({ verifier, state, clientId }));
  window.location.assign(authorizeUrl);
  return null;
}

interface PkceSession {
  verifier?: string;
  state?: string;
  clientId?: string;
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

/** App-Variante: Autorisierung im Systembrowser, Rückkehr über `http://127.0.0.1:<Port>/callback`. */
async function loginViaSystemBrowser(
  authorizeUrl: string,
  pkce: Required<PkceSession>,
  fetchFn: FetchFn,
): Promise<CallbackResult> {
  let query: string;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    query = await invoke<string>('oauth_login', { authUrl: authorizeUrl, expectedState: pkce.state });
  } catch (cause) {
    return { ok: false, message: describeAppLoginError(cause) };
  }
  const params = new URLSearchParams(query);
  return redeemAuthorization(
    { code: params.get('code'), error: params.get('error'), state: params.get('state') },
    pkce,
    fetchFn,
  );
}

async function requestToken(body: Record<string, string>, fetchFn: FetchFn): Promise<TokenResponse> {
  const response = await fetchFn(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  if (!response.ok) {
    throw new Error(t('auth.tokenRequest', { status: String(response.status) }));
  }
  return (await response.json()) as TokenResponse;
}

function storeTokens(token: TokenResponse, previousRefreshToken: string | null, clientId: string): void {
  saveAuth({
    accessToken: token.access_token,
    // Spotify kann beim Erneuern ein neues Refresh-Token liefern; sonst das alte behalten.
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
async function redeemAuthorization(
  result: AuthorizationResult,
  pkce: PkceSession,
  fetchFn: FetchFn,
): Promise<CallbackResult> {
  if (result.error) {
    return {
      ok: false,
      message:
        result.error === 'access_denied'
          ? t('auth.cancelled')
          : t('auth.rejected', { error: result.error }),
    };
  }
  if (!pkce.verifier || !pkce.state || pkce.state !== result.state) {
    return { ok: false, message: t('auth.invalidState') };
  }
  const clientId = pkce.clientId || getActiveClientId();
  try {
    const token = await requestToken(
      {
        client_id: clientId,
        grant_type: 'authorization_code',
        code: result.code ?? '',
        redirect_uri: getRedirectUri(),
        code_verifier: pkce.verifier,
      },
      fetchFn,
    );
    storeTokens(token, null, clientId);
    return { ok: true, message: t('auth.connected') };
  } catch (cause) {
    return {
      ok: false,
      message: cause instanceof Error ? cause.message : t('auth.failed'),
    };
  }
}

let callbackPromise: Promise<CallbackResult | null> | null = null;

/** Nur für Tests. */
export function resetCallbackState(): void {
  callbackPromise = null;
}

/**
 * Verarbeitet die Rückkehr von Spotify (`?code=…&state=…` bzw. `?error=…`). Liefert `null`,
 * wenn die URL keine Rückkehr enthält. Mehrfachaufrufe (React StrictMode) teilen sich dasselbe
 * Ergebnis; die Parameter werden sofort aus der Adresszeile entfernt, da der Code nur einmal
 * einlösbar ist.
 */
export function handleRedirectCallback(fetchFn: FetchFn = fetch): Promise<CallbackResult | null> {
  if (callbackPromise) {
    return callbackPromise;
  }
  // Die Rückkehr von Tidal (eigener Pfad, ebenfalls `?code=`) gehört nicht hierher.
  if (window.location.pathname === TIDAL_WEB_CALLBACK_PATH) {
    return Promise.resolve(null);
  }
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const state = params.get('state');
  if (!code && !error) {
    return Promise.resolve(null);
  }
  window.history.replaceState(null, '', window.location.pathname);

  callbackPromise = (async (): Promise<CallbackResult> => {
    let pkce: PkceSession = {};
    try {
      pkce = JSON.parse(sessionStorage.getItem(PKCE_STORAGE_KEY) ?? '{}') as PkceSession;
    } catch {
      pkce = {};
    }
    sessionStorage.removeItem(PKCE_STORAGE_KEY);
    return redeemAuthorization({ code, error, state }, pkce, fetchFn);
  })();
  return callbackPromise;
}

// ---------------------------------------------------------------------------
// Zugriffstoken
// ---------------------------------------------------------------------------

let refreshing: Promise<string> | null = null;

/** Gültiges Zugriffstoken; erneuert es bei Bedarf. Wirft, wenn keine Sitzung mehr besteht. */
export async function getAccessToken(fetchFn: FetchFn = fetch): Promise<string> {
  const auth = loadAuth();
  if (!auth) {
    throw new Error(t('auth.notConnected'));
  }
  if (auth.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return auth.accessToken;
  }
  if (!auth.refreshToken) {
    clearAuth();
    throw new Error(t('auth.expired'));
  }
  // Parallele Aufrufe (Player + API) teilen sich eine Erneuerung.
  refreshing ??= (async () => {
    // Alte Sitzungen ohne gespeicherte Client-ID gehören zur mitgelieferten App.
    const clientId = auth.clientId || getActiveClientId({ mode: 'coda', ownClientId: '' });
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
    } catch {
      clearAuth();
      throw new Error(t('auth.expired'));
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
