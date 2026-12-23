import { beforeEach, describe, expect, it } from 'vitest';
import { PROFILE_STORAGE_KEY, loadProfile, parseProfile } from './profile';
import { useProfileStore } from './useProfileStore';

const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;

beforeEach(() => {
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  useProfileStore.getState().reload();
});

describe('Profil: Start-Check der Ordner-Quellen', () => {
  it('ist standardmäßig an und schreibt dafür nichts', () => {
    expect(useProfileStore.getState().scanOnStart).toBe(true);
    useProfileStore.getState().setDisplayName('Mia');
    expect(stored()).toEqual({ displayName: 'Mia' });
  });

  it('speichert nur die Abweichung (aus) und lädt sie wieder', () => {
    useProfileStore.getState().setScanOnStart(false);
    expect(useProfileStore.getState().scanOnStart).toBe(false);
    expect(stored()).toEqual({ displayName: '', scanOnStart: false });
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().scanOnStart).toBe(false);
    useProfileStore.getState().setScanOnStart(true);
    expect(stored()).toEqual({ displayName: '' });
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().scanOnStart).toBe(true);
  });

  it('ignoriert ungültige gespeicherte Werte (Standard: an)', () => {
    expect(parseProfile(JSON.stringify({ displayName: '', scanOnStart: 'nein' })).scanOnStart).toBeUndefined();
    expect(parseProfile(JSON.stringify({ displayName: '', scanOnStart: true })).scanOnStart).toBeUndefined();
    expect(parseProfile(JSON.stringify({ displayName: '', scanOnStart: false })).scanOnStart).toBe(false);
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ displayName: '', scanOnStart: 0 }));
    expect(loadProfile().scanOnStart).toBeUndefined();
  });
});
