const VERIFIER_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

function randomString(length: number, alphabet: string): string {
  const values = crypto.getRandomValues(new Uint8Array(length));
  // Modulo-Bias ist bei 66 Zeichen und 256 Werten vernachlässigbar, für PKCE unkritisch.
  return Array.from(values, (v) => alphabet[v % alphabet.length]).join('');
}

/** Code-Verifier nach RFC 7636: 43–128 Zeichen aus dem "unreserved"-Alphabet. */
export function generateCodeVerifier(length = 64): string {
  return randomString(Math.min(128, Math.max(43, length)), VERIFIER_CHARS);
}

export function generateState(): string {
  return randomString(24, VERIFIER_CHARS);
}

function base64Url(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** S256-Challenge: Base64url(SHA-256(verifier)). */
export async function codeChallengeFromVerifier(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(digest);
}
