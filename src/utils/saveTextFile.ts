import { isTauri } from '../platform/isTauri';
import { downloadTextFile } from './download';

/**
 * Speichert Text als Datei: in der macOS-App über den Sichern-Dialog (`save_text_file`; die Webview verwirft Downloads
 * ohne Fehlermeldung), im Browser als Download. `false`: Der Nutzer hat abgebrochen. Wirft, wenn das Schreiben scheitert.
 */
export async function saveTextFile(fileName: string, text: string, mimeType?: string): Promise<boolean> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<boolean>('save_text_file', { fileName, text });
  }
  downloadTextFile(fileName, text, mimeType);
  return true;
}
