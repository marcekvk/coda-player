import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_COLOR } from './palette';
import {
  DEFAULT_THEME_CHOICE,
  LIGHT_SCHEME_QUERY,
  THEME_CHOICES,
  applyThemeToDocument,
  isThemeChoice,
  nextThemeChoice,
  resolveTheme,
  systemPrefersLight,
} from './theme';
import { useApplyTheme, useSystemPrefersLight, useTheme } from './useTheme';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';

type Listener = () => void;

/** Steuerbares matchMedia: `setLight` ändert das Ergebnis und löst `change` aus. */
function mockMatchMedia(initialLight: boolean) {
  let light = initialLight;
  const listeners = new Set<Listener>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query === LIGHT_SCHEME_QUERY ? light : false;
      },
      media: query,
      addEventListener: (_: string, listener: Listener) => listeners.add(listener),
      removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
    }),
  });
  return {
    setLight(value: boolean) {
      light = value;
      listeners.forEach((listener) => listener());
    },
    listenerCount: () => listeners.size,
  };
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="theme-color" content="#16202A" />';
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe('Theme-Auflösung', () => {
  it('kennt drei Werte im Zyklus Dunkel → Hell → System, Standard ist dark', () => {
    expect(THEME_CHOICES).toEqual(['dark', 'light', 'system']);
    expect(DEFAULT_THEME_CHOICE).toBe('dark');
    expect(nextThemeChoice('dark')).toBe('light');
    expect(nextThemeChoice('light')).toBe('system');
    expect(nextThemeChoice('system')).toBe('dark');
    expect(isThemeChoice('light')).toBe(true);
    expect(isThemeChoice('auto')).toBe(false);
    expect(isThemeChoice(undefined)).toBe(false);
  });

  it('system folgt der Systemeinstellung, explizite Wahl überstimmt sie', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', true)).toBe('dark');
  });

  it('gilt ohne matchMedia als dunkel', () => {
    expect(systemPrefersLight()).toBe(false);
  });

  it('setzt data-theme (die Wahl) und die Farbe der Browserleiste (das Ergebnis)', () => {
    applyThemeToDocument('system', 'light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('system');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(THEME_COLOR.light);
    applyThemeToDocument('dark', 'dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#16202A');
  });
});

describe('useSystemPrefersLight', () => {
  it('liest den Anfangswert und reagiert live auf Änderungen', () => {
    const media = mockMatchMedia(false);
    const { result, unmount } = renderHook(() => useSystemPrefersLight());
    expect(result.current).toBe(false);
    act(() => media.setLight(true));
    expect(result.current).toBe(true);
    act(() => media.setLight(false));
    expect(result.current).toBe(false);
    unmount();
    expect(media.listenerCount()).toBe(0);
  });
});

describe('useTheme / useApplyTheme', () => {
  it('system: wirksames Theme folgt dem System, auch live', () => {
    const media = mockMatchMedia(true);
    useProfileStore.getState().setTheme('system');
    const { result } = renderHook(() => useTheme());
    expect(result.current.choice).toBe('system');
    expect(result.current.effective).toBe('light');
    act(() => media.setLight(false));
    expect(result.current.effective).toBe('dark');
  });

  it('explizite Wahl ignoriert das System und wird im Profil gespeichert', () => {
    const media = mockMatchMedia(true);
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setChoice('dark'));
    expect(result.current.effective).toBe('dark');
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}').theme).toBe('dark');
    act(() => media.setLight(false));
    expect(result.current.effective).toBe('dark');
  });

  it('wendet data-theme und theme-color am Dokument an und aktualisiert sie', () => {
    const media = mockMatchMedia(false);
    renderHook(() => useApplyTheme());
    const meta = () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(meta()).toBe(THEME_COLOR.dark);
    act(() => useProfileStore.getState().setTheme('system'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('system');
    act(() => media.setLight(true));
    expect(meta()).toBe(THEME_COLOR.light);
    act(() => useProfileStore.getState().setTheme('dark'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(meta()).toBe(THEME_COLOR.dark);
  });

  it('setzt das Fenster-Theme nur in der Tauri-App; system gibt null', async () => {
    const windowApi = await import('../platform/window');
    const spy = vi.spyOn(windowApi, 'setWindowTheme').mockResolvedValue(undefined);
    useProfileStore.getState().setTheme('system');
    renderHook(() => useApplyTheme());
    expect(spy).not.toHaveBeenCalled();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    const { unmount } = renderHook(() => useApplyTheme());
    expect(spy).toHaveBeenLastCalledWith(null);
    act(() => useProfileStore.getState().setTheme('light'));
    expect(spy).toHaveBeenLastCalledWith('light');
    unmount();
  });
});
