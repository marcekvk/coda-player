import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdbBackend, legacyBackupKey } from './idbBackend';
import * as kv from './idbKv';
import { resetPersistStatus, usePersistStatus } from './persistStatus';

// Simuliert eine Abweichung beim Zurücklesen (z. B. abgeschnittener Schreibvorgang).
vi.mock('./idbKv', async (importOriginal) => {
  const original = await importOriginal<typeof import('./idbKv')>();
  return { ...original, idbGet: vi.fn(original.idbGet) };
});

const KEY = 'coda-music-store';
const text = JSON.stringify({ state: { items: ['a'] }, version: 6 });

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await kv.idbClear();
  localStorage.clear();
  resetPersistStatus();
});

describe('Verifikation der Migration', () => {
  it('weicht der Rücklesewert ab, bleibt localStorage erhalten und der neue Schlüssel wird entfernt', async () => {
    localStorage.setItem(KEY, text);
    const original = (await vi.importActual<typeof import('./idbKv')>('./idbKv')).idbGet;
    vi.mocked(kv.idbGet).mockImplementation(async (key) => {
      const value = await original(key);
      return key === KEY && value !== null ? value.slice(0, -1) : value; // abgeschnitten
    });

    const read = await createIdbBackend().read(KEY);

    expect(read).toBe(text); // Rückfall: Stand aus localStorage
    expect(localStorage.getItem(KEY)).toBe(text);
    expect(await original(KEY)).toBeNull(); // kein halber Bestand zurückgelassen
    expect(usePersistStatus.getState()).toMatchObject({ migration: 'failed', backend: 'localStorage' });
    expect(usePersistStatus.getState().failureReason).toContain('Verifikation');
    expect(await original(legacyBackupKey(KEY))).toBe(text); // das Backup bleibt (unschädlich)
  });
});
