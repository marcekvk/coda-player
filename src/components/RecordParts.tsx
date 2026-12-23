import { FileAudio, FolderSearch, ImagePlus, Pencil, Share, Trash2, User } from 'lucide-react';
import { deleteRecordCover } from '../adapters/recordCovers';
import { useT } from '../i18n/react';
import type { TFunction } from '../i18n/react';
import { canRevealInFinder, revealInFinder } from '../localSources/revealInFinder';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import type { CodaTrack, CollectionRecord } from '../types/music';
import { artistKey } from '../utils/artists';
import { RECORD_FORMAT_LABEL_KEYS } from '../utils/recordsCsv';
import { shareAlbumText } from '../utils/shareText';
import { PopupMenu } from './PopupMenu';
import type { PopupMenuItem } from './PopupMenu';
import { shareWithNotice } from './ShareButton';

/** Bausteine der Plattensammlung, die Liste, Kacheln und die Platten-Detailansicht gemeinsam nutzen. */

const CHIP = 'inline-block max-w-full break-words rounded-full border border-coda-border px-2.5 py-0.5 text-xs text-coda-textMuted';

/** Format als kleine Kapsel (Vinyl, Single, EP, Kassette, CD, Sonstiges). */
export function FormatPill({ record, t }: { record: CollectionRecord; t: TFunction }) {
  return (
    <span className="inline-block rounded-full border border-coda-border px-2 py-0.5 text-xs text-coda-textMuted">
      {t(RECORD_FORMAT_LABEL_KEYS[record.format])}
    </span>
  );
}

/** Badge "Dateien": zeigt, dass zur Platte Audiodateien verknüpft sind (Titel desselben Albums mit lokaler Quelle). */
export function FilesBadge({ count, t }: { count: number; t: TFunction }) {
  if (count === 0) {
    return null;
  }
  return (
    <span
      data-testid="record-files-badge"
      title={t('records.files.count', { count })}
      className="inline-flex items-center gap-1 rounded-full bg-coda-accent/15 px-2 py-0.5 text-xs font-medium text-coda-accentText"
    >
      <FileAudio className="h-3 w-3" aria-hidden="true" />
      {t('records.badge.files')}
    </span>
  );
}

/** Größe wie im Formular ("12\""), typografisch als 12″. */
export const displaySize = (size: string): string => size.replace(/"/g, '″');

/**
 * Angaben der Platte auf der Vorderseite der Detailansicht: Format-Kapseln (Format, Größe, RPM, LP-Anzahl, LP-Nr, Dateien),
 * Genre- und Stil-Chips und die Notiz. Felder ohne Angabe entfallen.
 */
export function RecordFacts({ record, fileCount }: { record: CollectionRecord; fileCount: number }) {
  const t = useT();
  const badges = [
    t(RECORD_FORMAT_LABEL_KEYS[record.format]),
    record.formatSize ? displaySize(record.formatSize) : '',
    record.rpm ? t('records.detail.rpm', { rpm: record.rpm }) : '',
    record.discCount ? t('records.detail.discs', { count: record.discCount }) : '',
    record.lpNumber ? t('records.lpShort', { number: record.lpNumber }) : '',
  ].filter(Boolean);
  const genres = record.genres ?? [];
  const styles = record.styles ?? [];
  const chipList = (label: string, values: readonly string[]) =>
    values.length > 0 ? (
      <ul aria-label={label} className="flex flex-wrap gap-1.5">
        {values.map((value) => (
          <li key={value} className={CHIP}>
            {value}
          </li>
        ))}
      </ul>
    ) : null;
  return (
    <div data-testid="record-facts" role="group" aria-label={t('records.detail.facts')} className="mt-4 space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {badges.map((badge, index) => (
          <span key={`${badge}-${index}`} className={CHIP}>
            {badge}
          </span>
        ))}
        <FilesBadge count={fileCount} t={t} />
      </div>
      {chipList(t('records.detail.genres'), genres)}
      {chipList(t('records.detail.styles'), styles)}
      {record.notes ? (
        <p data-testid="record-notes" className="max-w-prose whitespace-pre-line break-words text-sm text-coda-text/90">
          <span className="text-coda-textMuted">{t('records.form.notes')}: </span>
          {record.notes}
        </p>
      ) : null}
    </div>
  );
}

/** Löschen mit Rückfrage; entfernt auch das gespeicherte Cover. Gibt zurück, ob gelöscht wurde. Titel der Kollektion bleiben unberührt. */
export function useDeleteRecord(): (record: CollectionRecord) => boolean {
  const t = useT();
  const removeRecord = useCodaStore((s) => s.removeRecord);
  return (record) => {
    if (!window.confirm(t('records.confirmDelete', { album: record.album, artist: record.artist }))) {
      return false;
    }
    removeRecord(record.id);
    void deleteRecordCover(record.id);
    return true;
  };
}

export interface RecordMenuProps {
  record: CollectionRecord;
  /** Verknüpfte Dateien der Platte; "Im Finder zeigen" gibt es nur mit Dateien (nur macOS-App). */
  files: readonly CodaTrack[];
  /** `cover`: das Formular öffnet beim Cover (suchen oder ändern). */
  onEdit: (options: { cover: boolean }) => void;
  onAddFiles: () => void;
  onDelete: () => void;
  buttonClassName: string;
  className?: string;
}

/**
 * Drei-Punkte-Menü einer Platte (Liste, Kachel, Detailansicht): Künstler öffnen, Platte bearbeiten, Audiodateien hinzufügen,
 * Cover suchen oder ändern, Teilen (Künstler, Album), Im Finder zeigen (nur macOS-App, nur mit Dateien) und Löschen
 * (mit Rückfrage, durch den Aufrufer).
 */
export function RecordMenu({
  record,
  files,
  onEdit,
  onAddFiles,
  onDelete,
  buttonClassName,
  className,
}: RecordMenuProps) {
  const t = useT();
  const openArtist = useNavStore((s) => s.openArtist);
  const params = { album: record.album, artist: record.artist };
  const revealTrack = files.find((track) => canRevealInFinder(track));
  const items: PopupMenuItem[] = [
    {
      id: 'artist',
      label: t('records.menu.artist'),
      icon: <User className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openArtist(artistKey({ artist: record.artist })),
    },
    {
      id: 'edit',
      label: t('records.menu.edit'),
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onEdit({ cover: false }),
    },
    {
      id: 'add-files',
      label: t('records.files.add'),
      icon: <FileAudio className="h-4 w-4" aria-hidden="true" />,
      onSelect: onAddFiles,
    },
    {
      id: 'cover',
      label: t('records.menu.cover'),
      icon: <ImagePlus className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onEdit({ cover: true }),
    },
    {
      id: 'share',
      label: t('share.label'),
      icon: <Share className="h-4 w-4" aria-hidden="true" />,
      onSelect: (trigger) => void shareWithNotice(shareAlbumText({ artist: record.artist, title: record.album }), trigger),
    },
    ...(revealTrack
      ? [
          {
            id: 'reveal',
            label: t('albums.reveal'),
            icon: <FolderSearch className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => void revealInFinder(revealTrack.localPath ?? ''),
          },
        ]
      : []),
    {
      id: 'delete',
      label: t('common.delete'),
      icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
      onSelect: onDelete,
    },
  ];
  return (
    <PopupMenu
      buttonLabel={t('records.menuAria', params)}
      tooltip={t('trackMenu.tooltip')}
      items={items}
      buttonClassName={buttonClassName}
      {...(className !== undefined ? { className } : {})}
    />
  );
}
