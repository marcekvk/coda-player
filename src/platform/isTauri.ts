/**
 * Läuft Coda in der Tauri-Hülle (macOS-App)? Reiner Laufzeit-Check ohne Import von
 * `@tauri-apps/*`, damit Browser-Build und Tests (jsdom) unverändert bleiben. Alles
 * Tauri-Spezifische lädt seine Module erst nach diesem Check per dynamischem Import.
 */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
