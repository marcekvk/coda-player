import { idbGet, idbRemove, idbSet, idbSetMany } from './idbKv';
import { patchPersistStatus } from './persistStatus';
import { createLocalStorageBackend } from './persistStorage';
import type { PersistBackend } from './persistStorage';

/** Suffix des Sicherungsschlüssels: Originalinhalt des localStorage-Eintrags vor der Umstellung. */
export const LEGACY_BACKUP_SUFFIX = ':backup-pre-idb';

export function legacyBackupKey(name: string): string {
  return `${name}${LEGACY_BACKUP_SUFFIX}`;
}

/** Ursache einer gescheiterten Übernahme, die nicht auf localStorage zurückfällt, sondern den Start stoppt. */
export class UnreadableLegacyError extends Error {
  constructor() {
    super('Der alte Speicherstand (localStorage) ist kein gültiges JSON und wurde nicht angetastet.');
    this.name = 'UnreadableLegacyError';
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export interface IdbBackendOptions {
  /** Alter Speicher (Quelle der Migration und Rückfall); Standard: localStorage. */
  legacy?: PersistBackend;
}

/**
 * Rohspeicher des Coda-Stores auf IndexedDB, inklusive der einmaligen Übernahme aus localStorage.
 *
 * Ablauf von `read` beim Start:
 *  1. Neuer Schlüssel in IndexedDB vorhanden -> er ist maßgeblich, keine Migration (idempotent).
 *  2. Sonst alten Eintrag in localStorage lesen; fehlt er -> frische Installation.
 *  3. Alten Eintrag auf gültiges JSON prüfen, Original (Backup) und Bestand in EINER Transaktion schreiben.
 *  4. Beides zurücklesen und mit dem Original vergleichen.
 *  5. Erst danach den localStorage-Eintrag entfernen.
 *
 * Scheitert ein Schritt (Kontingent, IndexedDB nicht verfügbar, Abweichung), bleibt der localStorage-Eintrag
 * unangetastet; der teilweise geschriebene neue Schlüssel wird wieder entfernt, damit "neuer Schlüssel fehlt"
 * weiter "nicht migriert" bedeutet, und diese Sitzung nutzt localStorage (Rückfall). Der nächste Start
 * versucht die Übernahme erneut.
 */
export function createIdbBackend({ legacy = createLocalStorageBackend() }: IdbBackendOptions = {}): PersistBackend {
  let mode: 'idb' | 'localStorage' = 'idb';

  const fallbackToLegacy = async (name: string, error: unknown, hadLegacyData: boolean): Promise<string | null> => {
    mode = 'localStorage';
    patchPersistStatus({
      backend: 'localStorage',
      migration: hadLegacyData ? 'failed' : 'not-needed',
      failureReason: describe(error),
    });
    console.warn('[Coda] IndexedDB-Speicher nicht nutzbar, Rückfall auf localStorage.', error);
    try {
      return await legacy.read(name);
    } catch {
      return null; // auch localStorage unlesbar: nichts zu laden
    }
  };

  const migrate = async (name: string, legacyText: string): Promise<string | null> => {
    const backupKey = legacyBackupKey(name);
    try {
      try {
        JSON.parse(legacyText);
      } catch {
        throw new UnreadableLegacyError();
      }
      await idbSetMany([
        [backupKey, legacyText],
        [name, legacyText],
      ]);
      const [stored, backup] = await Promise.all([idbGet(name), idbGet(backupKey)]);
      if (stored !== legacyText || backup !== legacyText) {
        throw new Error('Verifikation der Übernahme fehlgeschlagen: Rücklesewert weicht ab.');
      }
    } catch (error) {
      if (error instanceof UnreadableLegacyError) {
        patchPersistStatus({ migration: 'failed', backend: 'localStorage', failureReason: describe(error) });
        throw error; // nicht über unlesbare Daten weiterschreiben
      }
      // Teilweise geschriebenen Bestand entfernen (best effort), das Backup darf bleiben.
      await idbRemove(name).catch(() => undefined);
      return fallbackToLegacy(name, error, true);
    }
    // Erst nach erfolgreicher Verifikation wird der alte Eintrag entfernt.
    try {
      await legacy.remove(name);
    } catch (error) {
      // Unkritisch: beim nächsten Start gilt der neue Schlüssel, der alte Eintrag ist bloß ein Überbleibsel.
      console.warn('[Coda] Alter localStorage-Eintrag konnte nicht entfernt werden.', error);
    }
    patchPersistStatus({ backend: 'idb', migration: 'migrated', failureReason: null });
    return legacyText;
  };

  return {
    read: async (name) => {
      let current: string | null;
      try {
        current = await idbGet(name);
      } catch (error) {
        // IndexedDB unbenutzbar: wenn ein alter Bestand existiert, ist das eine gescheiterte Übernahme.
        let legacyText: string | null = null;
        try {
          legacyText = await legacy.read(name);
        } catch {
          legacyText = null;
        }
        return fallbackToLegacy(name, error, legacyText !== null);
      }

      if (current !== null) {
        mode = 'idb';
        patchPersistStatus({ backend: 'idb', migration: 'not-needed' });
        // Überbleibsel einer unterbrochenen Migration (verifiziert, aber nicht mehr entfernt): aufräumen,
        // aber nur, wenn der Inhalt identisch ist. Abweichende Inhalte werden nie gelöscht.
        try {
          const leftover = await legacy.read(name);
          if (leftover !== null && leftover === current) {
            await legacy.remove(name);
          } else if (leftover !== null) {
            console.warn('[Coda] localStorage enthält zusätzlich einen abweichenden alten Stand; er bleibt unangetastet.');
          }
        } catch {
          // egal
        }
        return current;
      }

      let legacyText: string | null = null;
      try {
        legacyText = await legacy.read(name);
      } catch {
        legacyText = null;
      }
      if (!legacyText) {
        mode = 'idb';
        patchPersistStatus({ backend: 'idb', migration: 'not-needed' });
        return null;
      }
      return migrate(name, legacyText);
    },
    write: (name, text) => (mode === 'idb' ? idbSet(name, text) : legacy.write(name, text)),
    remove: (name) => (mode === 'idb' ? idbRemove(name) : legacy.remove(name)),
  };
}
