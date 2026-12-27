import { saveTextFile } from '../utils/saveTextFile';
import { backupFileName, buildBackup, serializeBackup } from './backup';
import type { BackupFile } from './backup';

/** Speichert den aktuellen Stand als Backup-Datei; `null`, wenn der Nutzer den Sichern-Dialog abbricht. */
export async function saveBackup(): Promise<{ file: string; backup: BackupFile } | null> {
  const now = new Date();
  const backup = buildBackup(undefined, now);
  const file = backupFileName(now);
  return (await saveTextFile(file, serializeBackup(backup))) ? { file, backup } : null;
}
