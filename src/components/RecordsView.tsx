import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { VIRTUALIZE_MIN_ROWS, useWindowedRows } from '../hooks/useWindowedRows';
import { VIRTUALIZE_MIN_ALBUMS, gridSpacerHeight, useWindowedGrid } from '../hooks/useWindowedGrid';
import { useT } from '../i18n/react';
import { selectRecordLayout, useProfileStore } from '../profile/useProfileStore';
import type { PlaylistLayout } from '../profile/profile';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import type { CodaTrack, CollectionRecord } from '../types/music';
import { RECORD_SORT_KEYS, filterRecords, sortRecords } from '../utils/records';
import type { RecordSortKey } from '../utils/records';
import { recordLinks } from '../utils/recordAlbums';
import { ArtistLink } from './ArtistLink';
import { CoverImage } from './CoverImage';
import { PageHeader, PageToolbar, SegmentedToggle } from './PageHeader';
import { RecordDialog } from './RecordDialog';
import { useRecordFilesImport } from './RecordFilesImport';
import { FilesBadge, FormatPill, RecordMenu, useDeleteRecord } from './RecordParts';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const LAYOUTS: readonly PlaylistLayout[] = ['grid', 'list'];
const MENU_BUTTON = `rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`;
/** Feste Zeilenhöhe der Liste (py-2 + 40-px-Cover + 1 px Rahmen) für das Windowing, wie bei der Titelliste. */
export const RECORD_ROW_HEIGHT = 57;
const COLUMN_COUNT = 14;
const HIGHLIGHT = 'bg-coda-raised ring-1 ring-inset ring-coda-accentText';

function RecordLayoutToggle() {
  const t = useT();
  const layout = useProfileStore(selectRecordLayout);
  const setLayout = useProfileStore((s) => s.setRecordLayout);
  return (
    <SegmentedToggle
      label={t('records.layout.group')}
      value={layout}
      options={LAYOUTS.map((id) => ({ id, label: t(id === 'grid' ? 'records.layout.grid' : 'records.layout.list') }))}
      onChange={setLayout}
    />
  );
}

/** Sortierung der Plattensammlung als Kapseln links in der Werkzeugzeile (Standard: LP-Nummer, natürlich: "2" vor "10"). */
function RecordSortChips({ value, onChange }: { value: RecordSortKey; onChange: (key: RecordSortKey) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t('records.sort.group')} className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-coda-textMuted">{t('records.sort.label')}</span>
      {RECORD_SORT_KEYS.map((key) => {
        const active = key === value;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(key)}
            className={`rounded-full border px-3.5 py-1 text-sm transition-colors duration-150 ${FOCUS_RING} ${
              active
                ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                : 'border-coda-border text-coda-textMuted hover:text-coda-text'
            }`}
          >
            {t(`records.sort.${key}`)}
          </button>
        );
      })}
    </div>
  );
}

export interface RecordsViewProps {
  /** Eintrag, der hervorgehoben und in den Blick gerückt wird (Sprung vom Album aus). */
  highlightId?: string | null;
}

/** Zustand des Formulars: neu (`record` fehlt) oder bearbeiten; `cover` = Fokus beim Cover. */
interface FormState {
  record?: CollectionRecord;
  cover?: boolean;
}

const joinList = (values: readonly string[] | undefined): string => (values ?? []).join(', ');

/**
 * Plattensammlung: eigene Liste physischer Tonträger (Store-Feld `records`), standardmäßig nach LP-Nummer (natürlich
 * sortiert) geordnet, wählbar nach Künstler, Album und Jahr. Ansicht als Liste (Tabelle mit LP-Nr, Künstler, Album, Jahr,
 * Label, Größe, RPM, LP-Anzahl, Genre, Stil, Format, Cover und Dateien-Badge; Standard) oder Kacheln (Cover groß,
 * darunter Künstler, Album, LP-Nr); der Umschalter sitzt rechts in der Werkzeugzeile, die Sortierung links. Die globale
 * Suche (Vorfilter "Plattensammlung") filtert über Künstler, Album, Label, LP-Nr, Genre, Stil, Jahr und Notiz.
 * Ein Klick auf Zeile oder Kachel öffnet die Platten-Detailansicht (`AlbumDetail` im Platten-Modus, mit Umdrehen, Aktionen,
 * Titelliste der Dateien); der Künstlername führt zur Künstlerseite. Hinzufügen und Bearbeiten laufen über die Maske
 * `RecordDialog`; das Drei-Punkte-Menü (`RecordMenu`) bietet Künstler öffnen, Platte bearbeiten, Audiodateien hinzufügen,
 * Cover suchen oder ändern, Teilen, (nur App, nur mit Dateien) Im Finder zeigen und Löschen (mit Rückfrage). Es gibt keine
 * Quellen-Chips: Platten haben keine Quelle.
 */
export function RecordsView({ highlightId = null }: RecordsViewProps) {
  const t = useT();
  const records = useCodaStore((s) => s.records);
  const tracks = useCodaStore((s) => s.tracks);
  const openRecordDetail = useNavStore((s) => s.openRecordDetail);
  const deleteRecord = useDeleteRecord();
  const searchQuery = useCodaStore((s) => s.searchQuery);
  const layout = useProfileStore(selectRecordLayout);
  const [sortKey, setSortKey] = useState<RecordSortKey>('lp');
  const [dialog, setDialog] = useState<FormState | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const highlightedRef = useRef<HTMLElement | null>(null);
  const filesImport = useRecordFilesImport();

  const visible = useMemo(() => sortRecords(filterRecords(records, searchQuery), sortKey), [records, searchQuery, sortKey]);
  const links = useMemo(() => recordLinks(records, tracks), [records, tracks]);
  const filesOf = (record: CollectionRecord): readonly CodaTrack[] => links.get(record.id)?.files ?? [];

  // Große Sammlungen (ein CSV-Import erlaubt bis zu 20.000 Einträge): nur den sichtbaren Ausschnitt rendern. Ein Sprung
  // zu einem Eintrag (Hervorhebung) rendert alles, damit sich das Ziel in den Blick rücken lässt.
  const windowed = highlightId === null;
  const tableVirtualized = windowed && layout === 'list' && visible.length >= VIRTUALIZE_MIN_ROWS;
  const gridVirtualized = windowed && layout === 'grid' && visible.length >= VIRTUALIZE_MIN_ALBUMS;
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const rows = useWindowedRows({ count: visible.length, rowHeight: RECORD_ROW_HEIGHT, enabled: tableVirtualized, anchorRef: bodyRef });
  const grid = useWindowedGrid({
    count: visible.length,
    enabled: gridVirtualized,
    anchorRef: gridRef,
    itemSelector: 'li[data-record-card]',
  });
  const gridSpacer = (count: number) => ({ gridColumn: '1 / -1', height: gridSpacerHeight(count, grid.rowPitch) });

  // Sprung vom Album aus: den Eintrag in den Blick rücken und fokussieren.
  useEffect(() => {
    const element = highlightedRef.current;
    if (highlightId !== null && element) {
      element.scrollIntoView?.({ block: 'center' });
      element.focus({ preventScroll: true });
    }
  }, [highlightId, visible]);

  const openDetail = (record: CollectionRecord, trigger: HTMLElement) => openRecordDetail(record.id, trigger);

  /** Drei-Punkte-Menü einer Zeile bzw. Kachel (dasselbe wie in der Detailansicht). */
  const menu = (record: CollectionRecord, files: readonly CodaTrack[], className?: string) => (
    <RecordMenu
      record={record}
      files={files}
      onEdit={(options) => setDialog({ record, ...(options.cover ? { cover: true } : {}) })}
      onAddFiles={() => filesImport.start(record)}
      onDelete={() => deleteRecord(record)}
      buttonClassName={MENU_BUTTON}
      {...(className !== undefined ? { className } : {})}
    />
  );

  const bindHighlight = (record: CollectionRecord) =>
    record.id === highlightId
      ? { ref: (element: HTMLElement | null) => { highlightedRef.current = element; }, 'data-highlighted': 'true' }
      : {};

  const th = 'px-2 py-2 font-medium';

  return (
    <section aria-labelledby="records-heading">
      <PageHeader headingId="records-heading" title={t('records.heading')} subtitle={t('records.subtitle')} />
      <PageToolbar
        filters={<RecordSortChips value={sortKey} onChange={setSortKey} />}
        actions={
          <>
            <RecordLayoutToggle />
            <button
              ref={addButtonRef}
              type="button"
              aria-haspopup="dialog"
              onClick={() => setDialog({})}
              className={`inline-flex items-center gap-1.5 rounded-full bg-coda-accent px-4 py-1.5 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover ${FOCUS_RING}`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('records.add')}
            </button>
          </>
        }
      />

      {visible.length === 0 ? (
        <p className="mt-10 text-center text-sm text-coda-textMuted">
          {records.length === 0 ? t('records.empty') : t('records.none')}
        </p>
      ) : layout === 'grid' ? (
        <ul
          ref={gridRef}
          aria-label={t('records.list')}
          className="mt-6 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          style={gridVirtualized ? { overflowAnchor: 'none' } : undefined}
        >
          {gridVirtualized && grid.start > 0 ? <li aria-hidden="true" style={gridSpacer(grid.start / grid.columns)} /> : null}
          {visible.slice(grid.start, gridVirtualized ? grid.end : visible.length).map((record) => {
            const files = filesOf(record);
            return (
              <li
                key={record.id}
                data-record-id={record.id}
                data-record-card=""
                tabIndex={-1}
                {...bindHighlight(record)}
                className={`flex flex-col gap-2 rounded-card p-2.5 outline-none ${record.id === highlightId ? HIGHLIGHT : ''}`}
              >
                <div className="relative">
                  {/* Das Cover öffnet die Detailansicht mit der Maus; für Tastatur und Hilfstechnik gilt der Albumtitel darunter. */}
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    data-testid="record-card-cover"
                    onClick={(event) => openDetail(record, event.currentTarget)}
                    className="block w-full cursor-pointer rounded-lg"
                  >
                    <CoverImage
                      src={record.coverUrl ?? ''}
                      alt=""
                      className="aspect-square w-full rounded-lg shadow-card"
                      seed={record.id}
                    />
                  </button>
                  {files.length > 0 ? (
                    <span className="pointer-events-none absolute bottom-2 left-2">
                      <FilesBadge count={files.length} t={t} />
                    </span>
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs text-coda-textMuted">
                    <ArtistLink name={record.artist} />
                  </p>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={t('records.openAria', { album: record.album, artist: record.artist })}
                    onClick={(event) => openDetail(record, event.currentTarget)}
                    className={`mt-0.5 block max-w-full truncate rounded text-left text-sm font-semibold text-coda-text hover:underline ${FOCUS_RING}`}
                  >
                    {record.album}
                  </button>
                  <p className="mt-0.5 h-4 truncate text-xs text-coda-textMuted/70">
                    {record.lpNumber ? t('records.lpShort', { number: record.lpNumber }) : ''}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <FormatPill record={record} t={t} />
                  {menu(record, files)}
                </div>
              </li>
            );
          })}
          {gridVirtualized && grid.end < visible.length ? (
            <li aria-hidden="true" style={gridSpacer(Math.ceil((visible.length - grid.end) / grid.columns))} />
          ) : null}
        </ul>
      ) : (
        <div className="mt-4">
          {/* Die Album-Spalte bekommt den Rest der Breite. Neben der Seitenleiste ist die Tabelle rund 350 px schmaler als das
              Fenster; weitere Spalten kommen deshalb erst dazu, wenn für das Album mindestens etwa 100 px bleiben. */}
          <table aria-label={t('records.list')} className="w-full table-fixed border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-coda-border text-xs uppercase tracking-wider text-coda-textMuted">
                <th scope="col" className={`w-16 py-2 pl-2 pr-1 font-medium`}>
                  {t('records.col.lp')}
                </th>
                <th scope="col" className={`hidden w-1/6 sm:table-cell ${th}`}>
                  {t('records.col.artist')}
                </th>
                <th scope="col" className={th}>
                  {t('records.col.album')}
                </th>
                <th scope="col" className={`hidden w-16 lg:table-cell ${th}`}>
                  {t('records.col.year')}
                </th>
                <th scope="col" className={`hidden w-1/12 xl:table-cell ${th}`}>
                  {t('records.col.label')}
                </th>
                <th scope="col" className={`hidden w-16 2xl:table-cell ${th}`}>
                  {t('records.col.size')}
                </th>
                <th scope="col" className={`hidden w-14 2xl:table-cell ${th}`}>
                  {t('records.col.rpm')}
                </th>
                <th scope="col" className={`hidden w-14 2xl:table-cell ${th}`}>
                  {t('records.col.discs')}
                </th>
                <th scope="col" className={`hidden w-1/12 xl:table-cell ${th}`}>
                  {t('records.col.genre')}
                </th>
                <th scope="col" className={`hidden w-1/12 min-[1800px]:table-cell ${th}`}>
                  {t('records.col.style')}
                </th>
                <th scope="col" className={`hidden w-24 lg:table-cell ${th}`}>
                  {t('records.col.format')}
                </th>
                <th scope="col" className="w-14 px-2 py-2 font-medium">
                  <span className="sr-only">{t('records.col.cover')}</span>
                </th>
                <th scope="col" className={`w-24 ${th}`}>
                  <span className="sr-only">{t('records.col.files')}</span>
                </th>
                <th scope="col" className="w-14 px-1 py-2">
                  <span className="sr-only">{t('records.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody ref={bodyRef}>
              {tableVirtualized && rows.start > 0 ? (
                <tr aria-hidden="true" style={{ height: rows.start * RECORD_ROW_HEIGHT }}>
                  <td colSpan={COLUMN_COUNT} className="p-0" />
                </tr>
              ) : null}
              {visible.slice(rows.start, rows.end).map((record) => {
                const files = filesOf(record);
                return (
                  <tr
                    key={record.id}
                    data-record-id={record.id}
                    style={tableVirtualized ? { height: RECORD_ROW_HEIGHT } : undefined}
                    tabIndex={-1}
                    {...bindHighlight(record)}
                    onClick={(event) => openDetail(record, (event.target as HTMLElement).closest('button') ?? event.currentTarget)}
                    className={`cursor-pointer border-b border-coda-border outline-none transition-colors hover:bg-coda-surface ${record.id === highlightId ? HIGHLIGHT : ''}`}
                  >
                    <td className="truncate py-2 pl-2 pr-1 tabular-nums text-coda-textMuted">{record.lpNumber ?? ''}</td>
                    <td className="hidden truncate px-2 py-2 text-coda-textMuted sm:table-cell">
                      <ArtistLink name={record.artist} stopPropagation />
                    </td>
                    <td className="min-w-0 px-2 py-2">
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={t('records.openAria', { album: record.album, artist: record.artist })}
                        className={`block max-w-full truncate rounded text-left font-medium text-coda-text hover:underline ${FOCUS_RING}`}
                      >
                        {record.album}
                      </button>
                      {/* Schmal fehlt die Künstlerspalte: Künstler unter dem Album. */}
                      <span className="block truncate text-xs text-coda-textMuted sm:hidden">
                        <ArtistLink name={record.artist} stopPropagation />
                      </span>
                    </td>
                    <td className="hidden px-2 py-2 tabular-nums text-coda-textMuted lg:table-cell">{record.year ?? ''}</td>
                    <td className="hidden truncate px-2 py-2 text-coda-textMuted xl:table-cell">{record.label ?? ''}</td>
                    <td className="hidden px-2 py-2 text-coda-textMuted 2xl:table-cell">{record.formatSize ?? ''}</td>
                    <td className="hidden px-2 py-2 tabular-nums text-coda-textMuted 2xl:table-cell">{record.rpm ?? ''}</td>
                    <td className="hidden px-2 py-2 tabular-nums text-coda-textMuted 2xl:table-cell">{record.discCount ?? 1}</td>
                    <td className="hidden truncate px-2 py-2 text-coda-textMuted xl:table-cell" title={joinList(record.genres)}>
                      {joinList(record.genres)}
                    </td>
                    <td className="hidden truncate px-2 py-2 text-coda-textMuted min-[1800px]:table-cell" title={joinList(record.styles)}>
                      {joinList(record.styles)}
                    </td>
                    <td className="hidden px-2 py-2 lg:table-cell">
                      <FormatPill record={record} t={t} />
                    </td>
                    <td className="px-2 py-2">
                      <CoverImage src={record.coverUrl ?? ''} alt="" className="h-10 w-10" seed={record.id} />
                    </td>
                    <td className="px-2 py-2">
                      <FilesBadge count={files.length} t={t} />
                    </td>
                    <td className="px-1 py-2" onClick={(event) => event.stopPropagation()}>
                      {menu(record, files, 'flex justify-end')}
                    </td>
                  </tr>
                );
              })}
              {tableVirtualized && rows.end < visible.length ? (
                <tr aria-hidden="true" style={{ height: (visible.length - rows.end) * RECORD_ROW_HEIGHT }}>
                  <td colSpan={COLUMN_COUNT} className="p-0" />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      {filesImport.element}
      {dialog !== null ? (
        <RecordDialog
          {...(dialog.record ? { record: dialog.record } : {})}
          {...(dialog.cover ? { initialFocus: 'cover' as const } : {})}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </section>
  );
}
