import { create } from 'zustand';

/** Ergebnis der einmaligen Umstellung localStorage -> IndexedDB beim Start. */
export type MigrationOutcome =
  /** Der Start läuft noch. */
  | 'pending'
  /** Nichts zu übernehmen (neuer Speicher vorhanden oder frische Installation). */
  | 'not-needed'
  /** Bestand wurde übernommen, verifiziert und der alte Eintrag entfernt. */
  | 'migrated'
  /** Übernahme gescheitert; der alte Eintrag bleibt unangetastet und wird weiter benutzt. */
  | 'failed';

export interface PersistStatus {
  /** Wohin der Zustand aktuell geschrieben wird. `localStorage` nur als Rückfall. */
  backend: 'idb' | 'localStorage';
  migration: MigrationOutcome;
  /** Technische Ursache einer gescheiterten Übernahme bzw. des Rückfalls (nur für Diagnose). */
  failureReason: string | null;
  /** Das letzte Schreiben ist fehlgeschlagen (z. B. Speicher voll); die Änderungen leben nur im Arbeitsspeicher. */
  writeFailed: boolean;
  /** Der gespeicherte Zustand konnte nicht gelesen werden; es wird bewusst nichts überschrieben. */
  loadError: string | null;
}

const INITIAL: PersistStatus = {
  backend: 'idb',
  migration: 'pending',
  failureReason: null,
  writeFailed: false,
  loadError: null,
};

/** Kleiner Beobachtungs-Store für die Oberfläche (Hinweise zu Migration und Speicherfehlern). */
export const usePersistStatus = create<PersistStatus>()(() => INITIAL);

export function patchPersistStatus(patch: Partial<PersistStatus>): void {
  usePersistStatus.setState(patch);
}

export function resetPersistStatus(): void {
  usePersistStatus.setState(INITIAL, true);
}
