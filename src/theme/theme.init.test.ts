import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import { PROFILE_STORAGE_KEY, parseProfile } from '../profile/profile';
import { LIGHT_SCHEME_QUERY } from './theme';
import { THEME_COLOR } from './palette';

/** Das Inline-Skript aus index.html: läuft vor React und muss parseProfile spiegeln. */
const INIT_SCRIPT = (() => {
  const scripts = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1) {
    throw new Error('Erwartet genau ein Inline-Skript in index.html');
  }
  return scripts[0][1];
})();

function setMedia(light: boolean | null) {
  if (light === null) {
    Reflect.deleteProperty(window, 'matchMedia');
    return;
  }
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: query === LIGHT_SCHEME_QUERY && light }),
  });
}

function runInit(): { theme: string | null; color: string | null } {
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#16202A" />';
  new Function(INIT_SCRIPT)();
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    color: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
  };
}

beforeEach(() => localStorage.removeItem(PROFILE_STORAGE_KEY));
afterEach(() => setMedia(null));

describe('Startskript in index.html', () => {
  it('liest denselben Schlüssel wie das Profil', () => {
    expect(INIT_SCRIPT).toContain(`'${PROFILE_STORAGE_KEY}'`);
  });

  it('verwendet die Farben der Palette für theme-color', () => {
    expect(INIT_SCRIPT).toContain(`'${THEME_COLOR.light}'`);
    expect(INIT_SCRIPT).toContain(`'${THEME_COLOR.dark}'`);
    expect(indexHtml).toContain(`<meta name="theme-color" content="${THEME_COLOR.dark}" />`);
  });

  const RAW_PROFILES: Array<string | null> = [
    null,
    '',
    'kein json',
    'null',
    '[1,2]',
    '{"displayName":"x"}',
    '{"theme":"light"}',
    '{"theme":"dark","locale":"en"}',
    '{"theme":"system"}',
    '{"theme":"auto"}',
    '{"theme":5}',
  ];

  it.each(RAW_PROFILES)('entscheidet wie parseProfile bei %j', (raw) => {
    setMedia(false);
    if (raw !== null) {
      localStorage.setItem(PROFILE_STORAGE_KEY, raw);
    }
    expect(runInit().theme).toBe(parseProfile(raw).theme ?? 'dark');
  });

  it('ohne gespeicherte Wahl ist der Standard dunkel, auch wenn das System hell wünscht', () => {
    setMedia(true);
    expect(runInit()).toEqual({ theme: 'dark', color: THEME_COLOR.dark });
  });

  it('system: theme-color folgt der Systemeinstellung', () => {
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"theme":"system"}');
    setMedia(true);
    expect(runInit()).toEqual({ theme: 'system', color: THEME_COLOR.light });
    setMedia(false);
    expect(runInit()).toEqual({ theme: 'system', color: THEME_COLOR.dark });
  });

  it('explizite Wahl überstimmt das System', () => {
    setMedia(true);
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"theme":"dark"}');
    expect(runInit()).toEqual({ theme: 'dark', color: THEME_COLOR.dark });
    setMedia(false);
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"theme":"light"}');
    expect(runInit()).toEqual({ theme: 'light', color: THEME_COLOR.light });
  });

  it('wirft nicht ohne matchMedia', () => {
    setMedia(null);
    expect(runInit()).toEqual({ theme: 'dark', color: THEME_COLOR.dark });
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"theme":"system"}');
    expect(runInit()).toEqual({ theme: 'system', color: THEME_COLOR.dark });
  });
});
