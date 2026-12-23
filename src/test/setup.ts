import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useNavHistoryStore } from '../store/navHistory';
import { useNavStore } from '../store/useNavStore';

// Neuere Node-Versionen bringen ein eigenes, unvollständiges `localStorage` mit, das das
// jsdom-Objekt verdeckt. Für Tests genügt ein In-Memory-Storage.
if (typeof globalThis.localStorage?.clear !== 'function') {
  const data = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });
}

// Kein echtes Netz in Tests: Anfragen (z. B. der Künstler-Anreicherung bei MusicBrainz/Wikipedia) schlagen
// sofort fehl. Tests, die Antworten brauchen, übergeben `fetchFn` oder ersetzen `fetch` selbst (vi.stubGlobal).
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Netzwerk ist in Tests gesperrt'))),
  );
});

// Jeder Test startet mit leerem Profil und der Standardsprache Deutsch (siehe navigatorLanguage.ts).
// Die Startansicht ist in den Tests kurz die Kollektion (bestehende Tests erwarten sie); der Standard der App ist
// Home und wird gesondert geprüft (App.startView.test.tsx).
beforeEach(() => {
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  useProfileStore.getState().reload();
  useProfileStore.setState({ startView: 'library' });
});

// Offene Album-/Künstler-Anfragen gelten global; jeder Test startet ohne.
beforeEach(() => useNavStore.setState({ album: null, artistRequest: null, recordRequest: null }));
// Der Verlauf der Ansichtswechsel liegt global im Speicher; jeder Test beginnt mit leerem Verlauf.
beforeEach(() => useNavHistoryStore.getState().reset());

afterEach(() => cleanup());
