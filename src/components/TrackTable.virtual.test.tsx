import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDataTransfer } from '../test/dataTransfer';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { TrackTable } from './TrackTable';

/** Auswahl, Tastatur und Drag & Drop in der virtualisierten Liste (ab 200 Titeln). */
const COUNT = 500;
const tracks = Array.from({ length: COUNT }, (_, i) => makeTrack(`t${String(i).padStart(3, '0')}`, { title: `Lied ${i}` }));
const state = () => useCodaStore.getState();
const checkbox = (id: string) => screen.getByLabelText(`Lied ${Number(id.slice(1))} auswählen`) as HTMLInputElement;
const row = (id: string) => checkbox(id).closest('tr') as HTMLTableRowElement;
const selectedText = () => screen.queryByText(/\d+ ausgewählt/)?.textContent ?? null;
const rowCount = () => document.querySelectorAll('tbody tr[draggable]').length;

function dragOver(target: Element, dataTransfer: unknown, clientY = 0) {
  const event = createEvent.dragOver(target, { dataTransfer });
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(target, event);
}

beforeEach(() => {
  // jsdom hat kein Layout: die Tabelle beginnt 120 px unter dem Dokumentanfang.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = this.tagName === 'TBODY' ? 120 - window.scrollY : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
  });
  resetStore(tracks);
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
});

afterEach(() => vi.restoreAllMocks());

describe('virtualisierte Titelliste', () => {
  it('rendert nur einen Ausschnitt, kennzeichnet aber die Gesamtzahl für Hilfstechnik', () => {
    const { container } = render(<TrackTable tracks={tracks} title="Bibliothek" />);
    expect(rowCount()).toBeLessThan(60);
    expect(container.querySelector('table')?.getAttribute('aria-rowcount')).toBe(String(COUNT + 1));
    expect(row('t000').getAttribute('aria-rowindex')).toBe('2');
  });

  it('"Alle auswählen" wählt alle 500 Titel, nicht nur die gerenderten', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    fireEvent.click(screen.getByLabelText('Alle Titel auswählen'));
    expect(selectedText()).toBe('500 ausgewählt');
    expect(checkbox('t000').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Alle Titel auswählen'));
    expect(selectedText()).toBeNull();
  });

  it('Shift-Klick wählt den Bereich zwischen zwei Zeilen', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    fireEvent.click(checkbox('t002'));
    fireEvent.click(checkbox('t009'), { shiftKey: true });
    expect(selectedText()).toBe('8 ausgewählt');
    expect(checkbox('t005').checked).toBe(true);
    expect(checkbox('t010').checked).toBe(false);
  });

  it('Auswahl bleibt erhalten, wenn die Zeile aus dem Ausschnitt scrollt und zurückkehrt', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    fireEvent.click(checkbox('t001'));
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 120 + 57 * 400, configurable: true });
      fireEvent.scroll(window);
    });
    expect(screen.queryByLabelText('Lied 1 auswählen')).toBeNull();
    expect(selectedText()).toBe('1 ausgewählt');
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      fireEvent.scroll(window);
    });
    expect(checkbox('t001').checked).toBe(true);
  });

  it('Klick auf eine Zeile startet die Wiedergabe mit der gesamten Liste als Kontext', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    fireEvent.click(row('t003'));
    expect(state().currentTrack?.id).toBe('t003');
    expect(state().contextIds).toHaveLength(COUNT);
    fireEvent.click(row('t003')); // läuft -> Pause
    expect(state().isPlaying).toBe(false);
  });

  it('Tastatur: Play-Button einer Zeile ist per Tab/Enter bedienbar', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    const button = screen.getByRole('button', { name: /Abspielen: Lied 4/ });
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(state().currentTrack?.id).toBe('t004');
  });

  it('sortiert in einer Playlist per Drag um und zieht ausgewählte Gruppen gemeinsam', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTracksToPlaylist(playlistId, tracks.map((t) => t.id));
    render(<TrackTable tracks={tracks} title="Mix" playlistId={playlistId} />);
    const transfer = fakeDataTransfer();

    fireEvent.dragStart(row('t005'), { dataTransfer: transfer });
    dragOver(row('t001'), transfer, -1);
    expect(row('t001').getAttribute('data-drop')).toBe('before');
    fireEvent.drop(row('t001'), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds.slice(0, 3)).toEqual(['t000', 't005', 't001']);

    fireEvent.click(checkbox('t002'));
    fireEvent.click(checkbox('t003'));
    const group = fakeDataTransfer();
    fireEvent.dragStart(row('t002'), { dataTransfer: group });
    dragOver(row('t010'), group, 1);
    fireEvent.drop(row('t010'), { dataTransfer: group });
    const order = state().playlists[0].trackIds;
    expect(order.indexOf('t010')).toBeLessThan(order.indexOf('t002'));
    expect(order.indexOf('t003')).toBe(order.indexOf('t002') + 1);
  });

  it('unter 200 Titeln werden alle Zeilen gerendert (kein Windowing)', () => {
    resetStore(tracks.slice(0, 150));
    render(<TrackTable tracks={tracks.slice(0, 150)} title="Bibliothek" />);
    expect(rowCount()).toBe(150);
    expect(vi.isMockFunction(window.scrollTo)).toBe(false);
  });
});
