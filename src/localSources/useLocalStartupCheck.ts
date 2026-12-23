import { useEffect } from 'react';
import { isTauri } from '../platform/isTauri';
import { STARTUP_CHECK_DELAY_MS, runStartupCheck } from './scanService';

/**
 * Startet einmal pro Sitzung den Hintergrund-Check der Ordner-Quellen (nur in der App und nur, wenn der
 * Schalter im Profil an ist). Die Verzögerung lässt den ersten Aufbau der Oberfläche ungestört; der Scan
 * selbst läuft in einem Rust-Thread und blockiert nichts.
 */
export function useLocalStartupCheck(delayMs: number = STARTUP_CHECK_DELAY_MS): void {
  useEffect(() => {
    if (!isTauri()) {
      return undefined;
    }
    const timer = setTimeout(() => {
      void runStartupCheck();
    }, delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);
}
