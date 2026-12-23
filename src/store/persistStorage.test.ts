import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalStorageBackend, createThrottledStorage } from './persistStorage';
import type { PersistBackend } from './persistStorage';

interface S {
  items: string[];
  progressSec: number;
}

/** In-Memory-Rohspeicher mit Zählern; `gate` hält Schreibvorgänge an, bis sie freigegeben werden. */
const memory = () => {
  const data = new Map<string, string>();
  const backend = {
    read: vi.fn(async (k: string) => data.get(k) ?? null),
    write: vi.fn(async (k: string, v: string): Promise<void> => void data.set(k, v)),
    remove: vi.fn(async (k: string) => void data.delete(k)),
  };
  return { data, backend: backend as PersistBackend & typeof backend };
};

const items = ['a', 'b'];
const value = (progressSec: number, list = items) => ({ state: { items: list, progressSec }, version: 1 });
const stored = (data: Map<string, string>) => JSON.parse(data.get('k') ?? '{}') as { state: S };

describe('createThrottledStorage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Storage nach erfolgreichem Laden, d. h. mit geöffneter Schreibsperre. */
  const ready = async (intervalMs?: number) => {
    const m = memory();
    const s = createThrottledStorage<S>({ throttledKey: 'progressSec', intervalMs, backend: m.backend });
    await s.getItem('k');
    return { ...m, s };
  };

  it('schreibt inhaltliche Änderungen sofort (nacheinander, nichts geht verloren)', async () => {
    const { s, data, backend } = await ready();
    s.setItem('k', value(0));
    s.setItem('k', value(1, [...items, 'c']));
    await s.flush();
    expect(stored(data).state.items).toEqual(['a', 'b', 'c']);
    expect(backend.write.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('serialisiert Schreibvorgänge: höchstens einer läuft, danach zählt nur der neueste Zustand', async () => {
    const { s, data, backend } = await ready();
    let release: () => void = () => undefined;
    backend.write.mockImplementationOnce(
      (k: string, v: string): Promise<void> =>
        new Promise<void>((resolve) => {
          release = () => {
            data.set(k, v);
            resolve();
          };
        }),
    );
    s.setItem('k', value(0, ['1']));
    s.setItem('k', value(0, ['2']));
    s.setItem('k', value(0, ['3']));
    expect(backend.write).toHaveBeenCalledTimes(1); // die ersten laufen, die übrigen warten
    release();
    await s.flush();
    expect(backend.write).toHaveBeenCalledTimes(2); // 1. und zuletzt der neueste, '2' entfällt
    expect(stored(data).state.items).toEqual(['3']);
  });

  it('drosselt reine Fortschrittsänderungen: 40 Ticks (10 s) -> 2 statt 41 Schreibvorgänge', async () => {
    const { s, data, backend } = await ready(5000);
    s.setItem('k', value(0));
    for (let i = 1; i <= 40; i += 1) {
      await vi.advanceTimersByTimeAsync(250);
      s.setItem('k', value(i / 4));
    }
    await s.flush();
    // 1 initial + einer nach ca. 5 s (der nächste fiele erst nach 10,5 s an) + der Rest beim flush()
    expect(backend.write).toHaveBeenCalledTimes(3);
    expect(stored(data).state.progressSec).toBe(10);
  });

  it('drosselt: ohne flush gibt es nach 10 s genau 2 Schreibvorgänge', async () => {
    const { s, backend } = await ready(5000);
    s.setItem('k', value(0));
    for (let i = 1; i <= 40; i += 1) {
      await vi.advanceTimersByTimeAsync(250);
      s.setItem('k', value(i / 4));
    }
    expect(backend.write).toHaveBeenCalledTimes(2);
  });

  it('eine inhaltliche Änderung nimmt den ausstehenden Fortschritt gleich mit', async () => {
    const { s, data, backend } = await ready();
    s.setItem('k', value(0));
    s.setItem('k', value(3));
    s.setItem('k', value(4, [...items, 'c']));
    await s.flush();
    expect(stored(data).state).toEqual({ items: ['a', 'b', 'c'], progressSec: 4 });
    await vi.advanceTimersByTimeAsync(10_000); // der verworfene Timer schreibt nichts mehr
    expect(backend.write).toHaveBeenCalledTimes(2);
  });

  it('schreibt den ausstehenden Fortschritt beim Ausblenden der Seite', async () => {
    const { s, data } = await ready();
    s.setItem('k', value(0));
    s.setItem('k', value(3));
    await s.flush();
    expect(stored(data).state.progressSec).toBe(3);
  });

  it('pagehide schreibt den ausstehenden Fortschritt', async () => {
    const { s, data } = await ready();
    s.setItem('k', value(0));
    await vi.advanceTimersByTimeAsync(0);
    s.setItem('k', value(3));
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(stored(data).state.progressSec).toBe(3);
  });

  it('wirft bei Schreibfehlern (z. B. Speicher voll) nicht, warnt nur einmal und meldet das Ergebnis', async () => {
    const m = memory();
    m.backend.write.mockRejectedValue(new DOMException('quota', 'QuotaExceededError'));
    const results: unknown[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const s = createThrottledStorage<S>({
      throttledKey: 'progressSec',
      backend: m.backend,
      onWriteResult: (error) => results.push(error),
    });
    await s.getItem('k');
    expect(() => {
      s.setItem('k', value(0));
    }).not.toThrow();
    await s.flush();
    s.setItem('k', value(0, ['x']));
    await s.flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(2);
    expect(results.every((r) => r instanceof DOMException)).toBe(true);
    // Das nächste erfolgreiche Schreiben meldet wieder Erfolg.
    m.backend.write.mockImplementation(async () => undefined);
    s.setItem('k', value(0, ['y']));
    await s.flush();
    expect(results[results.length - 1]).toBeNull();
  });

  it('liest gespeicherten Zustand; fehlender Schlüssel ergibt null', async () => {
    const { s, data } = await ready();
    data.set('k', JSON.stringify(value(2)));
    expect(await s.getItem('k')).toEqual(value(2));
    expect(await s.getItem('fehlt')).toBeNull();
  });

  it('wirft bei defektem oder unerwartetem Inhalt, statt einen leeren Zustand zu melden', async () => {
    const { s, data } = await ready();
    data.set('k', '{kaputt');
    await expect(s.getItem('k')).rejects.toThrow();
    data.set('k', JSON.stringify([1, 2]));
    await expect(s.getItem('k')).rejects.toThrow(/Format/);
  });

  it('removeItem entfernt den Schlüssel und verwirft Ausstehendes', async () => {
    const { s, data } = await ready();
    s.setItem('k', value(0));
    s.setItem('k', value(5)); // gedrosselt, ausstehend
    await s.removeItem('k');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(data.has('k')).toBe(false);
  });
});

describe('Schreibsperre bis zur Hydration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('verwirft Schreibaufrufe vor dem Laden und schreibt danach', async () => {
    const m = memory();
    m.data.set('k', JSON.stringify(value(7, ['gespeichert'])));
    const s = createThrottledStorage<S>({ throttledKey: 'progressSec', backend: m.backend });
    // Das tut zustand-persist bei jedem set() vor dem Ende des Ladens, mit leerem Anfangszustand.
    s.setItem('k', value(0, []));
    s.setItem('k', value(0, ['neu']));
    await s.flush();
    expect(m.backend.write).not.toHaveBeenCalled();
    expect(s.isReady()).toBe(false);
    expect(JSON.parse(m.data.get('k') ?? '{}').state.items).toEqual(['gespeichert']);

    await s.getItem('k');
    expect(s.isReady()).toBe(true);
    s.setItem('k', value(0, ['gespeichert', 'neu']));
    await s.flush();
    expect(m.backend.write).toHaveBeenCalledTimes(1);
  });

  it('bleibt gesperrt, wenn das Lesen scheitert (nie über unlesbare Daten schreiben)', async () => {
    const m = memory();
    m.backend.read.mockRejectedValue(new Error('IDB kaputt'));
    const s = createThrottledStorage<S>({ throttledKey: 'progressSec', backend: m.backend });
    await expect(s.getItem('k')).rejects.toThrow('IDB kaputt');
    s.setItem('k', value(0, []));
    await s.flush();
    expect(m.backend.write).not.toHaveBeenCalled();
  });

  it('lock() schließt die Sperre nach einem Hydrationsfehler wieder', async () => {
    const m = memory();
    const s = createThrottledStorage<S>({ throttledKey: 'progressSec', backend: m.backend });
    await s.getItem('k');
    s.lock();
    s.setItem('k', value(0, []));
    await s.flush();
    expect(m.backend.write).not.toHaveBeenCalled();
  });
});

describe('createLocalStorageBackend', () => {
  it('liest, schreibt und entfernt über das übergebene Storage', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    } as unknown as Storage;
    const backend = createLocalStorageBackend(() => storage);
    expect(await backend.read('k')).toBeNull();
    await backend.write('k', 'x');
    expect(await backend.read('k')).toBe('x');
    await backend.remove('k');
    expect(await backend.read('k')).toBeNull();
  });

  it('wirft, wenn localStorage nicht verfügbar ist', async () => {
    const backend = createLocalStorageBackend(() => undefined);
    await expect(backend.read('k')).rejects.toThrow();
  });
});
