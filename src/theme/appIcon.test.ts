import { beforeEach, describe, expect, it } from 'vitest';
import { PROFILE_STORAGE_KEY, parseProfile } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { APP_ICON_CHOICES, DEFAULT_APP_ICON_CHOICE, isAppIconChoice, resolveAppIcon } from './appIcon';

const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}') as Record<string, unknown>;

beforeEach(() => {
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  useProfileStore.getState().reload();
});

describe('App-Icon-Wahl', () => {
  it('Standard ist „Automatisch“; es gibt genau drei gültige Werte', () => {
    expect(DEFAULT_APP_ICON_CHOICE).toBe('auto');
    expect(APP_ICON_CHOICES).toEqual(['auto', 'dark', 'light']);
    expect(['auto', 'dark', 'light'].every(isAppIconChoice)).toBe(true);
    for (const bad of ['gold', '', 'Dark', null, undefined, 1, {}]) {
      expect(isAppIconChoice(bad)).toBe(false);
    }
  });

  it('Automatisch folgt dem Theme, feste Wahlen bleiben fest', () => {
    expect(resolveAppIcon('auto', 'dark')).toBe('dark');
    expect(resolveAppIcon('auto', 'light')).toBe('light');
    expect(resolveAppIcon('dark', 'light')).toBe('dark');
    expect(resolveAppIcon('light', 'dark')).toBe('light');
  });

  it('wird im Profil gespeichert (nur eine feste Wahl) und beim Neuladen wiederhergestellt', () => {
    expect(useProfileStore.getState().appIcon).toBe('auto');
    useProfileStore.getState().setAppIcon('light');
    expect(stored().appIcon).toBe('light');
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().appIcon).toBe('light');
    useProfileStore.getState().setAppIcon('auto');
    expect(stored()).not.toHaveProperty('appIcon');
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().appIcon).toBe('auto');
  });

  it('ungültige Werte werden nicht gesetzt und beim Lesen verworfen', () => {
    useProfileStore.getState().setAppIcon('dark');
    useProfileStore.getState().setAppIcon('gold' as never);
    expect(useProfileStore.getState().appIcon).toBe('dark');
    expect(parseProfile(JSON.stringify({ displayName: '', appIcon: 'gold' }))).not.toHaveProperty('appIcon');
    expect(parseProfile(JSON.stringify({ displayName: '', appIcon: 'auto' }))).not.toHaveProperty('appIcon');
    expect(parseProfile(JSON.stringify({ displayName: '', appIcon: 'light' })).appIcon).toBe('light');
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ displayName: '', appIcon: 42 }));
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().appIcon).toBe('auto');
  });
});
