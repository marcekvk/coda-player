import { useCallback, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { AUDIO_ACCEPT, importLocalFiles } from '../adapters/localImport';
import { useT } from '../i18n/react';
import { pickAudioFiles } from '../localSources/importFiles';
import type { ImportReport } from '../localSources/importFiles';
import { isTauri } from '../platform/isTauri';
import { announce } from '../store/useNoticeStore';
import { useCodaStore } from '../store/useCodaStore';
import type { CollectionRecord } from '../types/music';
import { linkKeyForImport } from '../utils/recordAlbums';
import { LocalImportDialog } from './LocalImportDialog';

export interface RecordFilesImport {
  /** Startet "Audiodateien hinzufügen" für die Platte: Browser = Dateiwahl, macOS-App = Dateidialog und Wahl verbinden/kopieren/verschieben. */
  start: (record: CollectionRecord) => void;
  /** Dateifeld und Dialog; einmal in der Ansicht rendern. */
  element: ReactNode;
}

/**
 * "Audiodateien hinzufügen" einer Platte: derselbe Import wie "Lokale Dateien hinzufügen" im +-Menü (Browser: Dateifeld,
 * App: Dateidialog + `LocalImportDialog`). Künstler und Album der Platte gelten für Dateien, deren Tags beides nicht
 * nennen; sonst gewinnen die Tags. Danach bleibt die Platte über den Album-Schlüssel verknüpft: nennen die Tags ein anderes
 * Album, wird dessen Schlüssel als `linkedAlbumKey` an der Platte gemerkt (siehe `linkKeyForImport`).
 */
export function useRecordFilesImport(): RecordFilesImport {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<CollectionRecord | null>(null);
  const [paths, setPaths] = useState<string[] | null>(null);

  const finish = useCallback(
    (added: number, failed: string[], imported: { ids?: readonly string[]; paths?: readonly string[] }) => {
      const record = targetRef.current;
      if (record) {
        const store = useCodaStore.getState();
        const ids = new Set(imported.ids ?? []);
        const filePaths = new Set(imported.paths ?? []);
        const tracks = store.tracks.filter((track) => ids.has(track.id) || (track.localPath && filePaths.has(track.localPath)));
        const key = linkKeyForImport(record, tracks);
        if (key && store.records.some((entry) => entry.id === record.id)) {
          store.updateRecord(record.id, { linkedAlbumKey: key });
        }
      }
      const parts = [t('records.files.done', { count: added, album: record?.album ?? '' })];
      if (failed.length > 0) {
        parts.push(t('app.import.failed', { names: failed.join(', ') }));
      }
      announce(parts.join(' · '));
    },
    [t],
  );

  const start = useCallback(
    (record: CollectionRecord) => {
      targetRef.current = record;
      if (!isTauri()) {
        inputRef.current?.click();
        return;
      }
      void (async () => {
        try {
          const picked = await pickAudioFiles(t('import.pick.title'));
          if (picked && picked.length > 0) {
            setPaths(picked);
          }
        } catch {
          announce(t('import.pick.error'));
        }
      })();
    },
    [t],
  );

  const handleFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    const record = targetRef.current;
    if (files.length === 0 || !record) {
      return;
    }
    announce(t('app.import.running', { count: files.length }));
    const summary = await importLocalFiles(files, undefined, { artist: record.artist, album: record.album });
    finish(summary.added, summary.failed, { ids: summary.trackIds });
  };

  const handleDone = (report: ImportReport) => {
    setPaths(null);
    if (report.noLibrary) {
      announce(t('import.choice.noLibrary'));
      return;
    }
    finish(report.added, report.failed, { paths: report.paths });
  };

  const element = (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        className="hidden"
        aria-label={t('records.files.input')}
        data-testid="record-files-input"
        onChange={handleFiles}
      />
      {paths ? (
        <LocalImportDialog
          paths={paths}
          onClose={() => setPaths(null)}
          onDone={handleDone}
          fallback={
            targetRef.current ? { artist: targetRef.current.artist, album: targetRef.current.album } : undefined
          }
        />
      ) : null}
    </>
  );

  return { start, element };
}
