import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import type { CollectionRecord } from '../types/music';
import { CSV_BOM, MAX_CSV_BYTES, parseRecordsCsv } from '../utils/recordsCsv';
import { RecordsCsvTools, RecordsEnabledSwitch } from './RecordsSettings';

/** Schalter und CSV-Werkzeuge, wie sie in der Karte "Plattensammlung" unter "Quellen & Sync" stehen (siehe SourcesSection). */
function RecordsSettings() {
  return (
    <>
      <RecordsEnabledSwitch />
      <RecordsCsvTools />
    </>
  );
}

const downloads = vi.hoisted(() => vi.fn());
vi.mock('../utils/download', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/download')>()),
  downloadTextFile: downloads,
}));

const state = () => useCodaStore.getState();
const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
const rec = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Künstler ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const chooseFile = async (content: string | BlobPart[], name = 'platten.csv') => {
  const file = new File(Array.isArray(content) ? content : [content], name, { type: 'text/csv' });
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
};
const preview = () => screen.findByRole('group', { name: /Vorschau/ });

beforeEach(() => {
  resetStore();
  downloads.mockReset();
});

describe('Plattensammlung in Quellen & Sync: Sichtbarkeit', () => {
  it('Schalter immer da (Standard aus); CSV-Knöpfe nur, wenn eingeschaltet oder Einträge vorhanden', () => {
    render(<RecordsSettings />);
    const toggle = screen.getByRole('checkbox', { name: /Plattensammlung anzeigen/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.queryByRole('button', { name: 'CSV importieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Vorlage herunterladen' })).toBeNull();
    fireEvent.click(toggle);
    expect(useProfileStore.getState().recordsEnabled).toBe(true);
    expect(stored()?.recordsEnabled).toBe(true);
    for (const name of ['Vorlage herunterladen', 'CSV importieren', 'Exportieren']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('mit Einträgen sind die CSV-Knöpfe auch bei ausgeschaltetem Schalter da', () => {
    useCodaStore.setState({ records: [rec('1')] });
    render(<RecordsSettings />);
    expect((screen.getByRole('checkbox', { name: /Plattensammlung anzeigen/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('button', { name: 'CSV importieren' })).toBeTruthy();
  });

  it('Englisch', () => {
    useProfileStore.getState().setLocale('en');
    useProfileStore.getState().setRecordsEnabled(true);
    render(<RecordsSettings />);
    expect(screen.getByRole('button', { name: 'Download template' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });
});

describe('Vorlage und Export', () => {
  beforeEach(() => useProfileStore.getState().setRecordsEnabled(true));

  it('Vorlage herunterladen: CSV mit BOM, Kopfzeile und zwei Beispielzeilen', async () => {
    render(<RecordsSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Vorlage herunterladen' }));
    expect(downloads).toHaveBeenCalledTimes(1);
    const [file, text, mime] = downloads.mock.calls[0] as [string, string, string];
    expect(file).toMatch(/\.csv$/);
    expect(mime).toContain('text/csv');
    expect(text.startsWith(CSV_BOM)).toBe(true);
    expect(text.trimEnd().split('\r\n')).toHaveLength(3);
    expect(await screen.findByText(/Vorlage gespeichert/)).toBeTruthy();
  });

  it('Exportieren: alle Einträge im Format der Vorlage; ohne Einträge gesperrt', async () => {
    const { unmount } = render(<RecordsSettings />);
    expect((screen.getByRole('button', { name: 'Exportieren' }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    useCodaStore.setState({ records: [rec('1', { artist: '=EVIL', year: 1999 }), rec('2', { format: 'cd' })] });
    render(<RecordsSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Exportieren' }));
    const [, text] = downloads.mock.calls[0] as [string, string];
    expect(text.split('\r\n')[0]).toBe(`${CSV_BOM}LP-Nr;Künstler;Album;Jahr;Label;Format;Größe;RPM;LP's;Genre;Stil;Notiz`);
    expect(text).toContain("'=EVIL;Album 1;1999;;Vinyl;");
    expect(text).toContain('Künstler 2;Album 2;;;CD;');
    expect(await screen.findByText(/Exportiert: .*\(2\)/)).toBeTruthy();
    // Der Export lässt sich wieder einlesen.
    expect(parseRecordsCsv(text).ok).toBe(true);
  });
});

describe('CSV-Import: Vorschau, Bestätigung, Ergebnis', () => {
  beforeEach(() => useProfileStore.getState().setRecordsEnabled(true));

  it('Vorschau zeigt erkannte Spalten, ignorierte Spalten, Zähler und die ersten 10 Zeilen; erst die Bestätigung importiert', async () => {
    render(<RecordsSettings />);
    const rows = Array.from({ length: 12 }, (_, i) => `Künstler ${i};Album ${i};${1990 + i};LP;x`);
    await chooseFile(`Künstler;Album;Jahr;Format;Preis\n${rows.join('\n')}\n`);
    const group = await preview();
    expect(group.textContent).toContain('platten.csv');
    expect(group.textContent).toContain('Erkannte Spalten: Künstler, Album, Jahr, Format');
    expect(group.textContent).toContain('1 Spalte wird ignoriert: Preis');
    expect(group.textContent).toContain('Neu: 12 · Doppelt (wird übersprungen): 0 · Fehlerhaft: 0');
    expect(within(group).getAllByRole('row').length - 1).toBe(10); // Kopfzeile abziehen
    expect(group.textContent).toContain('Die ersten 10 Zeilen');
    expect(state().records).toEqual([]); // noch nichts importiert
    fireEvent.click(within(group).getByRole('button', { name: 'Importieren (12)' }));
    expect(state().records).toHaveLength(12);
    expect(state().records[0]).toMatchObject({ artist: 'Künstler 0', album: 'Album 0', year: 1990, format: 'vinyl' });
    expect(screen.queryByRole('group', { name: /Vorschau/ })).toBeNull();
    expect(screen.getByText(/Importiert: 12 · Doppelt übersprungen: 0 · Fehlerhaft: 0/)).toBeTruthy();
  });

  it('Abbrechen verwirft die Vorschau, importiert nichts', async () => {
    render(<RecordsSettings />);
    await chooseFile('Künstler;Album\nA;B\n');
    const group = await preview();
    fireEvent.click(within(group).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('group', { name: /Vorschau/ })).toBeNull();
    expect(state().records).toEqual([]);
  });

  it('Dubletten werden übersprungen und gezählt, vorhandene Einträge nicht überschrieben', async () => {
    useCodaStore.setState({ records: [rec('1', { artist: 'Sigur Rós', album: 'Takk', notes: 'alt' })] });
    render(<RecordsSettings />);
    await chooseFile('Artist,Album,Notes\nsigur ros,TAKK,neu\nNeu,Platte,\nNeu,platte,\n');
    const group = await preview();
    expect(group.textContent).toContain('Neu: 1 · Doppelt (wird übersprungen): 2 · Fehlerhaft: 0');
    fireEvent.click(within(group).getByRole('button', { name: 'Importieren (1)' }));
    expect(state().records).toHaveLength(2);
    expect(state().records[0].notes).toBe('alt');
    expect(screen.getByText(/Importiert: 1 · Doppelt übersprungen: 2/)).toBeTruthy();
  });

  it('fehlerhafte Zeilen: Liste mit Zeilennummer und Grund; die gültigen werden trotzdem importiert', async () => {
    render(<RecordsSettings />);
    await chooseFile('Künstler;Album;Jahr\nA;B;1999\n;Ohne Künstler;1999\nC;D;zwölf\nE;F;2001\n');
    const group = await preview();
    expect(group.textContent).toContain('Neu: 2 · Doppelt (wird übersprungen): 0 · Fehlerhaft: 2');
    expect(within(group).getByText('Zeile 3: Künstler fehlt')).toBeTruthy();
    expect(within(group).getByText(/Zeile 4: Jahr ungültig/)).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Importieren (2)' }));
    expect(state().records.map((r) => r.artist)).toEqual(['A', 'E']);
    // Die Liste bleibt nach dem Import sichtbar.
    expect(screen.getByText('Zeile 3: Künstler fehlt')).toBeTruthy();
    expect(screen.getByText(/Importiert: 2 · Doppelt übersprungen: 0 · Fehlerhaft: 2/)).toBeTruthy();
  });

  it('nichts Neues: Bestätigen ist gesperrt', async () => {
    useCodaStore.setState({ records: [rec('1', { artist: 'A', album: 'B' })] });
    render(<RecordsSettings />);
    await chooseFile('Künstler;Album\nA;B\n');
    const group = await preview();
    expect((within(group).getByRole('button', { name: 'Importieren (0)' }) as HTMLButtonElement).disabled).toBe(true);
    expect(group.textContent).toContain('Es gibt nichts zu importieren');
  });

  it('der Import schaltet die Plattensammlung selbst ein (auch wenn sie aus war)', async () => {
    useProfileStore.getState().setRecordsEnabled(false);
    useCodaStore.setState({ records: [rec('0')] }); // CSV-Knöpfe sichtbar
    render(<RecordsSettings />);
    await chooseFile('Künstler;Album\nA;B\n');
    fireEvent.click(within(await preview()).getByRole('button', { name: 'Importieren (1)' }));
    expect(useProfileStore.getState().recordsEnabled).toBe(true);
    expect(stored()?.recordsEnabled).toBe(true);
  });

  it('Dateifehler: leer, Pflichtspalten fehlen, zu groß, zu viele Zeilen, nicht lesbar', async () => {
    render(<RecordsSettings />);
    await chooseFile('');
    expect((await screen.findByRole('alert')).textContent).toBe('Die Datei ist leer.');
    await chooseFile('Jahr;Label\n1999;x\n');
    expect((await screen.findByRole('alert')).textContent).toBe('Pflichtspalten fehlen: Künstler, Album');
    await chooseFile('Album;Jahr\nA;1999\n');
    expect((await screen.findByRole('alert')).textContent).toBe('Pflichtspalten fehlen: Künstler');
    await chooseFile([new Uint8Array(MAX_CSV_BYTES + 1)]);
    expect((await screen.findByRole('alert')).textContent).toBe('Die Datei ist größer als 5 MB.');
    await chooseFile(`Künstler;Album\n${Array.from({ length: 20_001 }, (_, i) => `A${i};B${i}`).join('\n')}`);
    expect((await screen.findByRole('alert')).textContent).toBe('Die Datei hat mehr als 20.000 Zeilen.');
    expect(state().records).toEqual([]);
  });

  it('Windows-1252-Dateien (Excel) behalten ihre Umlaute', async () => {
    render(<RecordsSettings />);
    // "Künstler;Album\nBjörk;Homogénic" in Windows-1252
    const bytes = new Uint8Array([
      ...[...'Künstler;Album\n'].map((c) => (c === 'ü' ? 0xfc : c.charCodeAt(0))),
      ...[...'Björk;Homogénic'].map((c) => (c === 'ö' ? 0xf6 : c === 'é' ? 0xe9 : c.charCodeAt(0))),
    ]);
    await chooseFile([bytes]);
    fireEvent.click(within(await preview()).getByRole('button', { name: 'Importieren (1)' }));
    expect(state().records[0]).toMatchObject({ artist: 'Björk', album: 'Homogénic' });
  });

  it('Englisch: Vorschau und Ergebnis in der aktiven Sprache', async () => {
    useProfileStore.getState().setLocale('en');
    render(<RecordsSettings />);
    await chooseFile('Artist;Album\nA;B\n;X\n');
    const group = await screen.findByRole('group', { name: /Preview/ });
    expect(group.textContent).toContain('New: 1 · Duplicate (skipped): 0 · Invalid: 1');
    expect(within(group).getByText('Line 3: Artist is missing')).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Import (1)' }));
    expect(screen.getByText(/Imported: 1 · Skipped as duplicates: 0 · Invalid: 1/)).toBeTruthy();
  });
});

describe('CSV-Import: Notion-Export', () => {
  beforeEach(() => useProfileStore.getState().setRecordsEnabled(true));

  const NOTION = [
    `"LP Nr.",Titel,Interpret,Label,LP's,Format,RPM,Veröffentlichung,Genre,Stil,Notiz,COVER,Songs (Relation)`,
    `12,The Dark Side of the Moon,Pink Floyd,Harvest,1,12″,33,"March 1, 1973","Rock, Progressive Rock",Konzeptalbum,Erstpressung,https://example.test/c.jpg,"Money (https://notion.so/x)"`,
    `A-07,Discovery,Daft Punk,Virgin,2,12″,33,2001,Electronic;House,French House,,,`,
  ].join('\n');

  it('Vorschau meldet COVER und die Relation als ignoriert; der Import übernimmt die neuen Felder', async () => {
    render(<RecordsSettings />);
    await chooseFile(NOTION, 'notion.csv');
    const group = await preview();
    expect(group.textContent).toContain('Erkannte Spalten: LP Nr., Titel, Interpret, Label, LP\'s, Format, RPM, Veröffentlichung, Genre, Stil, Notiz');
    expect(group.textContent).toContain('2 Spalten werden ignoriert: COVER, Songs (Relation)');
    expect(group.textContent).toContain('Neu: 2 · Doppelt (wird übersprungen): 0 · Fehlerhaft: 0');
    // Die Vorschau zeigt LP-Nr, Größe und Genre.
    expect(group.textContent).toContain('A-07');
    expect(group.textContent).toContain('Electronic, House');
    fireEvent.click(within(group).getByRole('button', { name: 'Importieren (2)' }));
    expect(state().records.map((r) => r.lpNumber)).toEqual(['12', 'A-07']);
    expect(state().records[0]).toMatchObject({
      artist: 'Pink Floyd',
      album: 'The Dark Side of the Moon',
      year: 1973,
      formatSize: '12"',
      format: 'vinyl',
      rpm: 33,
      discCount: 1,
      genres: ['Rock', 'Progressive Rock'],
      styles: ['Konzeptalbum'],
      notes: 'Erstpressung',
    });
    expect(state().records[0].coverUrl).toBeUndefined(); // COVER wird nicht importiert
    expect(screen.getByText(/Importiert: 2 · Doppelt übersprungen: 0 · Fehlerhaft: 0/)).toBeTruthy();
  });

  it('Round-Trip über die Oberfläche: Export und erneuter Import ergeben dieselben Einträge (Dubletten werden übersprungen)', async () => {
    render(<RecordsSettings />);
    await chooseFile(NOTION, 'notion.csv');
    fireEvent.click(within(await preview()).getByRole('button', { name: 'Importieren (2)' }));
    const before = state().records;
    fireEvent.click(screen.getByRole('button', { name: 'Exportieren' }));
    const [, text] = downloads.mock.calls[0] as [string, string];
    const parsed = parseRecordsCsv(text);
    expect(parsed.ok && parsed.rows.map((row) => row.record?.genres)).toEqual(before.map((r) => r.genres));
    await chooseFile(text, 'export.csv');
    const group = await preview();
    expect(group.textContent).toContain('Neu: 0 · Doppelt (wird übersprungen): 2 · Fehlerhaft: 0');
  });
});
