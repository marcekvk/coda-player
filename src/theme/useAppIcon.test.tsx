import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useApplyAppIcon, useAppIconVariant } from './useAppIcon';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

let systemLight = false;
beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
  systemLight = false;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('light') && systemLight,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  act(() => useProfileStore.setState({ appIcon: 'auto', theme: 'dark' }));
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe('useAppIconVariant', () => {
  it('Automatisch folgt dem wirksamen Erscheinungsbild (auch bei „Systemfarben“)', () => {
    const { result, rerender } = renderHook(() => useAppIconVariant());
    expect(result.current).toBe('dark');
    act(() => useProfileStore.setState({ theme: 'light' }));
    rerender();
    expect(result.current).toBe('light');
    act(() => useProfileStore.setState({ theme: 'system' }));
    systemLight = true;
    rerender();
    expect(result.current).toBe('light');
  });

  it('eine feste Wahl überstimmt das Erscheinungsbild', () => {
    act(() => useProfileStore.setState({ appIcon: 'light', theme: 'dark' }));
    const { result } = renderHook(() => useAppIconVariant());
    expect(result.current).toBe('light');
  });
});

describe('useApplyAppIcon (Dock-Icon)', () => {
  it('im Browser: kein Aufruf', async () => {
    renderHook(() => useApplyAppIcon());
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('in der App: wendet die Variante beim Start an und bei jeder Änderung', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    renderHook(() => useApplyAppIcon());
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('set_app_icon', { variant: 'dark' }));
    act(() => useProfileStore.getState().setAppIcon('light'));
    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('set_app_icon', { variant: 'light' }));
    act(() => useProfileStore.getState().setAppIcon('auto'));
    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('set_app_icon', { variant: 'dark' }));
  });

  it('ein Fehler des Befehls wird verschluckt (Dock-Icon bleibt dann wie es ist)', async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    invoke.mockRejectedValue(new Error('unsupported'));
    renderHook(() => useApplyAppIcon());
    await waitFor(() => expect(invoke).toHaveBeenCalled());
  });
});
