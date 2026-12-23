import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLocalCoverRef, makeLocalCoverRef } from '../adapters/localCovers';
import { loadLocalCover } from '../adapters/localFileStore';
import { MusicBrainzError } from '../adapters/musicBrainz';
import type { MusicBrainzSuggestion } from '../adapters/musicBrainz';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { EditMetadataDialog, canReplaceCover } from './EditMetadataDialog';
import { TrackTable } from './TrackTable';

const state = () => useCodaStore.getState();
const track = makeTrack('t1', { title: 'Lied', artist: 'Ich', album: 'Alt', albumArtist: 'AA', year: 2000 });

const suggestion: MusicBrainzSuggestion = {
  id: 'rec:rel',
  recordingId: 'rec',
  releaseId: 'rel',
  title: 'Nachtfahrt',
  artist: 'Lena Marrow',
  album: 'Nachtfahrt (Deluxe)',
  year: 2021,
  durationSec: 215,
  trackNumber: 3,
  discNumber: 1,
};

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

beforeEach(() => {
  resetStore([track]);
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test/cover', configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(URL, 'createObjectURL');
});

describe('canReplaceCover', () => {
  it('erlaubt fehlende und lokale Cover, sperrt Online-Cover von Quellen', () => {
    expect(canReplaceCover(makeTrack('a', { coverUrl: '' }))).toBe(true);
    expect(canReplaceCover(makeTrack('a', { coverUrl: makeLocalCoverRef('a', 'v') }))).toBe(true);
    expect(canReplaceCover(makeTrack('a', { coverUrl: 'https://example.test/c.jpg', sources: ['spotify'] }))).toBe(false);
    expect(canReplaceCover(makeTrack('a', { coverUrl: 'https://example.test/c.jpg', sources: ['local', 'spotify'] }))).toBe(false);
    expect(canReplaceCover(makeTrack('a', { coverUrl: 'https://example.test/c.jpg', sources: ['local'] }))).toBe(true);
  });
});

describe('EditMetadataDialog: Bearbeiten', () => {
  it('zeigt die aktuellen Werte und weist darauf hin, dass nur Coda geändert wird', () => {
    render(<EditMetadataDialog track={track} onClose={() => undefined} />);
    expect(screen.getByRole('dialog', { name: 'Metadaten bearbeiten' })).toBeTruthy();
    expect([field('Titel').value, field('Künstler').value, field('Album').value]).toEqual(['Lied', 'Ich', 'Alt']);
    expect([field('Album-Künstler').value, field('Jahr').value, field('Titelnummer').value]).toEqual(['AA', '2000', '']);
    expect(screen.getByText(/gelten nur in Coda/)).toBeTruthy();
  });

  it('speichert über updateTrackMetadata, vermerkt bearbeitete Felder und schließt', () => {
    const onClose = vi.fn();
    render(<EditMetadataDialog track={track} onClose={onClose} />);
    type('Titel', ' Neuer Titel ');
    type('Album-Künstler', '');
    type('Titelnummer', '4');
    type('Jahr', '2021');
    expect(state().tracks[0].title).toBe('Lied'); // noch nichts gespeichert
    save();
    expect(state().tracks[0]).toMatchObject({ title: 'Neuer Titel', artist: 'Ich', trackNumber: 4, year: 2021 });
    expect(state().tracks[0]).not.toHaveProperty('albumArtist');
    expect(state().tracks[0].editedFields).toEqual(['title', 'albumArtist', 'trackNumber', 'year']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('verwirft Eingaben beim Abbrechen und mit Escape', () => {
    const onClose = vi.fn();
    render(<EditMetadataDialog track={track} onClose={onClose} />);
    type('Titel', 'Verworfen');
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(state().tracks[0].title).toBe('Lied');
  });

  it('prüft die Eingaben und speichert nichts bei Fehlern', () => {
    const onClose = vi.fn();
    render(<EditMetadataDialog track={track} onClose={onClose} />);
    type('Titel', ' ');
    type('Jahr', 'abc');
    save();
    expect(screen.getByText('Bitte einen Titel angeben.')).toBeTruthy();
    expect(screen.getByText(/vierstelliges Jahr/)).toBeTruthy();
    expect(field('Titel').getAttribute('aria-invalid')).toBe('true');
    expect(state().tracks[0].title).toBe('Lied');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('weist bei Spotify-Titeln auf den Sync hin und sperrt das Online-Cover', () => {
    const spotify = makeTrack('sp', {
      sources: ['spotify'],
      activeSource: 'spotify',
      coverUrl: 'https://example.test/c.jpg',
    });
    resetStore([spotify]);
    render(<EditMetadataDialog track={spotify} onClose={() => undefined} />);
    expect(screen.getByText(/stammt auch aus Spotify.*bleiben beim Sync erhalten/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cover ersetzen' })).toBeNull();
    expect(screen.getByText(/nur ansehen, nicht ersetzen/)).toBeTruthy();
  });

  it('übernimmt eine gewählte Cover-Datei beim Speichern lokal', async () => {
    render(<EditMetadataDialog track={track} onClose={() => undefined} />);
    const file = new File(['png'], 'cover.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Cover-Datei auswählen'), { target: { files: [file] } });
    expect(screen.getByText(/Neues Cover ausgewählt/)).toBeTruthy();
    save();
    await waitFor(() => expect(isLocalCoverRef(state().tracks[0].coverUrl)).toBe(true));
    expect(state().tracks[0].coverUrl.startsWith('coda-cover:t1#')).toBe(true);
    expect(state().tracks[0].editedFields).toEqual(['coverUrl']);
    expect(await loadLocalCover('t1')).not.toBeNull();
  });

  it('lehnt Nicht-Bilder als Cover ab', () => {
    render(<EditMetadataDialog track={track} onClose={() => undefined} />);
    const file = new File(['x'], 'text.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Cover-Datei auswählen'), { target: { files: [file] } });
    expect(screen.getByRole('alert').textContent).toContain('Bilddatei');
  });
});

describe('EditMetadataDialog: Vorschläge', () => {
  it('sucht mit den Formularwerten, zeigt Treffer und übernimmt die Felder erst nach Speichern', async () => {
    const search = vi.fn(async () => [suggestion]);
    const loadCover = vi.fn(async () => null);
    render(<EditMetadataDialog track={track} onClose={() => undefined} search={search} loadCover={loadCover} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    expect(search).toHaveBeenCalledWith({ title: 'Lied', artist: 'Ich', album: 'Alt' });
    const item = await screen.findByRole('button', { name: /Nachtfahrt – Lena Marrow/ });
    expect(within(item).getByText('Nachtfahrt (Deluxe) · 2021 · 3:35')).toBeTruthy();

    fireEvent.click(item);
    expect([field('Titel').value, field('Künstler').value, field('Album').value]).toEqual([
      'Nachtfahrt',
      'Lena Marrow',
      'Nachtfahrt (Deluxe)',
    ]);
    expect([field('Jahr').value, field('Titelnummer').value, field('Disc').value]).toEqual(['2021', '3', '1']);
    expect(field('Album-Künstler').value).toBe('AA'); // nicht geliefert: bleibt
    expect(state().tracks[0].title).toBe('Lied');

    save();
    expect(state().tracks[0]).toMatchObject({ title: 'Nachtfahrt', year: 2021, trackNumber: 3, discNumber: 1 });
  });

  it('lässt das Album aus der Suche, wenn "Album einbeziehen" abgewählt ist', () => {
    const search = vi.fn(async () => []);
    render(<EditMetadataDialog track={track} onClose={() => undefined} search={search} />);
    fireEvent.click(screen.getByLabelText('Album einbeziehen'));
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    expect(search).toHaveBeenCalledWith({ title: 'Lied', artist: 'Ich', album: '' });
  });

  it('meldet fehlende Treffer', async () => {
    render(<EditMetadataDialog track={track} onClose={() => undefined} search={async () => []} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    expect(await screen.findByText(/Keine Treffer/)).toBeTruthy();
  });

  it('zeigt Fehler als verständliche Meldung und blockiert den Dialog nicht', async () => {
    const search = vi.fn(async () => {
      throw new MusicBrainzError('Keine Verbindung zu MusicBrainz.', 'offline');
    });
    render(<EditMetadataDialog track={track} onClose={() => undefined} search={search} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Keine Verbindung zu MusicBrainz.');
    type('Titel', 'Weiter bearbeitbar');
    save();
    expect(state().tracks[0].title).toBe('Weiter bearbeitbar');
  });

  it('deaktiviert die Suche ohne Titel', () => {
    render(<EditMetadataDialog track={track} onClose={() => undefined} search={async () => []} />);
    type('Titel', '');
    expect((screen.getByRole('button', { name: 'Vorschläge suchen' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('zeigt ein Cover als Vorschau und speichert es erst nach "Cover übernehmen" und "Speichern" lokal', async () => {
    const blob = new Blob(['jpg'], { type: 'image/jpeg' });
    const loadCover = vi.fn(async () => blob);
    render(
      <EditMetadataDialog track={track} onClose={() => undefined} search={async () => [suggestion]} loadCover={loadCover} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    fireEvent.click(await screen.findByRole('button', { name: /Nachtfahrt – Lena Marrow/ }));
    expect(loadCover).toHaveBeenCalledWith('rel');
    expect(await screen.findByAltText('Cover-Vorschlag')).toBeTruthy();
    expect(state().tracks[0].coverUrl).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Cover übernehmen' }));
    expect(screen.getByRole('button', { name: 'Cover übernommen' })).toBeTruthy();
    save();
    await waitFor(() => expect(state().tracks[0].coverUrl.startsWith('coda-cover:t1#')).toBe(true));
    expect(await loadLocalCover('t1')).not.toBeNull();
  });

  it('behandelt ein fehlendes Cover (404) still', async () => {
    render(
      <EditMetadataDialog track={track} onClose={() => undefined} search={async () => [suggestion]} loadCover={async () => null} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    fireEvent.click(await screen.findByRole('button', { name: /Nachtfahrt – Lena Marrow/ }));
    expect(await screen.findByText('Für dieses Release gibt es kein Cover.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lädt für Titel mit gesperrtem Online-Cover kein Cover-Angebot', async () => {
    const spotify = makeTrack('sp', { sources: ['spotify'], activeSource: 'spotify', coverUrl: 'https://example.test/c.jpg' });
    resetStore([spotify]);
    const loadCover = vi.fn(async () => new Blob(['x'], { type: 'image/png' }));
    render(
      <EditMetadataDialog track={spotify} onClose={() => undefined} search={async () => [suggestion]} loadCover={loadCover} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vorschläge suchen' }));
    fireEvent.click(await screen.findByRole('button', { name: /Nachtfahrt – Lena Marrow/ }));
    expect(loadCover).not.toHaveBeenCalled();
    expect(field('Titel').value).toBe('Nachtfahrt');
  });
});

describe('Metadaten bearbeiten in der Tabelle', () => {
  it('öffnet den Dialog aus der Zeile, ohne den Titel abzuspielen, und speichert', () => {
    render(<TrackTable tracks={state().tracks} title="Bibliothek" />);
    fireEvent.click(screen.getByLabelText('Metadaten von Lied bearbeiten'));
    const dialog = screen.getByRole('dialog', { name: 'Metadaten bearbeiten' });
    fireEvent.click(within(dialog).getByRole('heading', { name: 'Metadaten bearbeiten' }));
    type('Titel', 'Umbenannt');
    save();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().currentTrack).toBeNull();
    expect(state().tracks[0].title).toBe('Umbenannt');
    expect(state().tracks[0].editedFields).toEqual(['title']);
  });
});
