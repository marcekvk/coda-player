import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveTextFile } from './saveTextFile';

const { invoke, download, tauri } = vi.hoisted(() => ({ invoke: vi.fn(), download: vi.fn(), tauri: { on: false } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../platform/isTauri', () => ({ isTauri: () => tauri.on }));
vi.mock('./download', () => ({ downloadTextFile: download }));

describe('saveTextFile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lädt die Datei im Browser herunter', async () => {
    tauri.on = false;
    await expect(saveTextFile('a.csv', 'x', 'text/csv')).resolves.toBe(true);
    expect(download).toHaveBeenCalledWith('a.csv', 'x', 'text/csv');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('nutzt in der App den Sichern-Dialog und meldet Abbruch und Fehler', async () => {
    tauri.on = true;
    invoke.mockResolvedValueOnce(false);
    await expect(saveTextFile('a.csv', 'x')).resolves.toBe(false);
    expect(invoke).toHaveBeenCalledWith('save_text_file', { fileName: 'a.csv', text: 'x' });
    expect(download).not.toHaveBeenCalled();
    invoke.mockRejectedValueOnce('write_failed');
    await expect(saveTextFile('a.csv', 'x')).rejects.toBe('write_failed');
  });
});
