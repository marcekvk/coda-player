import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { usePlaylistDrop } from '../hooks/usePlaylistDrop';
import { fakeDataTransfer } from '../test/dataTransfer';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { TrackTable } from './TrackTable';

const state = () => useCodaStore.getState();
const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => makeTrack(id));
const checkbox = (id: string) => screen.getByLabelText(`Titel ${id} auswählen`) as HTMLInputElement;
const row = (id: string) => checkbox(id).closest('tr') as HTMLTableRowElement;
const selectedCount = () => screen.queryByText(/\d+ ausgewählt/)?.textContent ?? null;
const check = (id: string, shiftKey = false) => fireEvent.click(checkbox(id), { shiftKey });

/** jsdom kennt kein DragEvent und übernimmt `clientY` nicht aus den Optionen; daher von Hand setzen. */
function dragOver(target: Element, dataTransfer: unknown, clientY = 0) {
  const event = createEvent.dragOver(target, { dataTransfer });
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(target, event);
}

beforeEach(() => resetStore(tracks));

describe('Mehrfachauswahl', () => {
  it('wählt Titel per Checkbox aus, ohne die Wiedergabe zu starten', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    expect(screen.queryByRole('region', { name: 'Sammelaktionen' })).toBeNull();
    check('b');
    expect(checkbox('b').checked).toBe(true);
    expect(checkbox('a').checked).toBe(false);
    expect(selectedCount()).toBe('1 ausgewählt');
    expect(state().currentTrack).toBeNull();
    check('b');
    expect(screen.queryByRole('region', { name: 'Sammelaktionen' })).toBeNull();
  });

  it('wählt mit Umschalt-Klick einen Bereich ab dem zuletzt gewählten Titel', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('b');
    check('d', true);
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => checkbox(id).checked)).toEqual([false, true, true, true, false]);
    expect(selectedCount()).toBe('3 ausgewählt');
    // rückwärts vom neuen Anker d
    check('a', true);
    expect(selectedCount()).toBe('4 ausgewählt');
    expect(checkbox('e').checked).toBe(false);
  });

  it('"Alle auswählen" im Kopf wählt alle sichtbaren Titel und hebt sie wieder auf', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    const all = screen.getByLabelText('Alle Titel auswählen') as HTMLInputElement;
    check('a');
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect(selectedCount()).toBe('5 ausgewählt');
    expect(all.checked).toBe(true);
    expect(all.indeterminate).toBe(false);
    fireEvent.click(all);
    expect(selectedCount()).toBeNull();
  });

  it('beschränkt die Auswahl auf sichtbare Titel, wenn Suche oder Filter wechseln', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    check('b');
    check('c');
    act(() => state().setSearchQuery('Titel a'));
    expect(selectedCount()).toBe('1 ausgewählt');
    act(() => state().setSearchQuery(''));
    // b und c kommen nicht automatisch zurück
    expect(selectedCount()).toBe('1 ausgewählt');
    expect(checkbox('b').checked).toBe(false);
  });

  it('hebt die Auswahl über die Leiste auf', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    fireEvent.click(screen.getByRole('button', { name: 'Auswahl aufheben' }));
    expect(selectedCount()).toBeNull();
    expect(checkbox('a').checked).toBe(false);
  });
});

describe('Sammelleiste', () => {
  const bar = () => within(screen.getByRole('region', { name: 'Sammelaktionen' }));

  it('setzt Album für alle ausgewählten Titel in einem Schritt', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    check('c');
    fireEvent.click(bar().getByRole('button', { name: 'Album ändern' }));
    fireEvent.change(screen.getByLabelText('Neues Album'), { target: { value: ' Sammlung ' } });
    fireEvent.click(bar().getByRole('button', { name: 'Übernehmen' }));
    expect(state().tracks.map((t) => t.album)).toEqual(['Sammlung', 'Album b', 'Sammlung', 'Album d', 'Album e']);
    expect(state().tracks[0].editedFields).toEqual(['album']);
    expect(bar().getByRole('status').textContent).toBe('Album bei 2 Titeln geändert.');
    expect(selectedCount()).toBe('2 ausgewählt');
  });

  it('setzt den Künstler und lässt bei leerer Eingabe alles unverändert', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    check('b');
    fireEvent.click(bar().getByRole('button', { name: 'Künstler ändern' }));
    const apply = bar().getByRole('button', { name: 'Übernehmen' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Neuer Künstler'), { target: { value: '   ' } });
    expect(apply.disabled).toBe(true);
    fireEvent.submit(screen.getByLabelText('Neuer Künstler').closest('form')!);
    expect(state().tracks.map((t) => t.artist)).toEqual(['Artist a', 'Artist b', 'Artist c', 'Artist d', 'Artist e']);
    fireEvent.change(screen.getByLabelText('Neuer Künstler'), { target: { value: 'Various' } });
    fireEvent.click(apply);
    expect(state().tracks.map((t) => t.artist)).toEqual(['Various', 'Various', 'Artist c', 'Artist d', 'Artist e']);
    expect(state().tracks[2].album).toBe('Album c'); // Album unberührt
  });

  it('fügt die Auswahl zu einer Playlist hinzu', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTrackToPlaylist(playlistId, 'a');
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    check('b');
    check('c');
    fireEvent.click(bar().getByRole('button', { name: 'Zu Playlist hinzufügen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mix' }));
    expect(state().playlists[0].trackIds).toEqual(['a', 'b', 'c']);
    expect(bar().getByRole('status').textContent).toBe('2 Titel zu „Mix“ hinzugefügt.');
  });

  it('legt aus der Sammelleiste eine neue Playlist an', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('d');
    check('e');
    fireEvent.click(bar().getByRole('button', { name: 'Zu Playlist hinzufügen' }));
    fireEvent.change(screen.getByPlaceholderText('Neue Playlist …'), { target: { value: 'Neu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Neu' }));
    expect(state().playlists[0]).toMatchObject({ name: 'Neu', trackIds: ['d', 'e'] });
  });

  it('zeigt "Aus Playlist entfernen" nur in einer Playlist und entfernt die Auswahl daraus', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c']);
    const { unmount } = render(<TrackTable tracks={tracks} title="Bibliothek" />);
    check('a');
    expect(bar().queryByRole('button', { name: 'Aus Playlist entfernen' })).toBeNull();
    unmount();

    render(<TrackTable tracks={tracks.slice(0, 3)} title="Mix" playlistId={playlistId} />);
    check('a');
    check('c');
    fireEvent.click(bar().getByRole('button', { name: 'Aus Playlist entfernen' }));
    expect(state().playlists[0].trackIds).toEqual(['b']);
    expect(selectedCount()).toBeNull();
    expect(state().tracks).toHaveLength(5); // Bibliothek bleibt unberührt
  });
});

describe('Drag & Drop', () => {
  it('sortiert in einer Playlist per Drag um (Marke vor/nach der Zielzeile)', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c']);
    render(<TrackTable tracks={tracks.slice(0, 3)} title="Mix" playlistId={playlistId} />);
    const transfer = fakeDataTransfer();

    fireEvent.dragStart(row('c'), { dataTransfer: transfer });
    dragOver(row('a'), transfer, -1);
    expect(row('a').getAttribute('data-drop')).toBe('before');
    fireEvent.drop(row('a'), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds).toEqual(['c', 'a', 'b']);
    expect(row('a').getAttribute('data-drop')).toBeNull();

    fireEvent.dragStart(row('c'), { dataTransfer: transfer });
    dragOver(row('b'), transfer, 1);
    expect(row('b').getAttribute('data-drop')).toBe('after');
    fireEvent.drop(row('b'), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds).toEqual(['a', 'b', 'c']);
  });

  it('verschiebt eine ausgewählte Gruppe gemeinsam', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c', 'd', 'e']);
    render(<TrackTable tracks={tracks} title="Mix" playlistId={playlistId} />);
    check('a');
    check('c');
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row('a'), { dataTransfer: transfer });
    dragOver(row('e'), transfer, 1);
    fireEvent.drop(row('e'), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds).toEqual(['b', 'd', 'e', 'a', 'c']);
  });

  it('zieht ohne Playlist nicht um und ignoriert fremde Drags', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row('a'), { dataTransfer: transfer });
    fireEvent.dragOver(row('b'), { dataTransfer: transfer });
    expect(row('b').getAttribute('data-drop')).toBeNull();

    const playlistId = state().createPlaylist('Mix');
    state().addTracksToPlaylist(playlistId, ['a', 'b']);
    const other = render(<TrackTable tracks={tracks.slice(0, 2)} title="Mix" playlistId={playlistId} />);
    const foreign = fakeDataTransfer();
    foreign.setData('text/plain', 'Text');
    const target = within(other.container).getByLabelText('Titel b auswählen').closest('tr')!;
    fireEvent.drop(target, { dataTransfer: foreign });
    expect(state().playlists[0].trackIds).toEqual(['a', 'b']);
  });

  function DropHarness() {
    const drop = usePlaylistDrop();
    const playlists = useCodaStore((s) => s.playlists);
    return (
      <>
        <p role="status">{drop.message}</p>
        <ul>
          {playlists.map((p) => (
            <li key={p.id} data-testid={p.id} data-over={drop.overId === p.id} {...drop.bind(p)}>
              {p.name}
            </li>
          ))}
        </ul>
      </>
    );
  }

  it('legt gezogene (auch mehrere ausgewählte) Titel auf eine Playlist ab', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTrackToPlaylist(playlistId, 'a');
    render(
      <>
        <TrackTable tracks={tracks} title="Bibliothek" />
        <DropHarness />
      </>,
    );
    check('a');
    check('b');
    check('c');
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row('b'), { dataTransfer: transfer });
    const target = screen.getByTestId(playlistId);
    fireEvent.dragOver(target, { dataTransfer: transfer });
    expect(target.getAttribute('data-over')).toBe('true');
    fireEvent.drop(target, { dataTransfer: transfer });
    expect(target.getAttribute('data-over')).toBe('false');
    expect(state().playlists[0].trackIds).toEqual(['a', 'b', 'c']);
    expect(screen.getAllByRole('status').some((el) => el.textContent === '2 Titel zu „Mix“ hinzugefügt.')).toBe(true);
  });

  it('zieht einen nicht ausgewählten Titel allein, auch wenn andere ausgewählt sind', () => {
    const playlistId = state().createPlaylist('Mix');
    render(
      <>
        <TrackTable tracks={tracks} title="Bibliothek" />
        <DropHarness />
      </>,
    );
    check('a');
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row('d'), { dataTransfer: transfer });
    fireEvent.drop(screen.getByTestId(playlistId), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds).toEqual(['d']);
  });

  it('meldet, wenn alle Titel schon enthalten sind', () => {
    const playlistId = state().createPlaylist('Mix');
    state().addTrackToPlaylist(playlistId, 'a');
    render(
      <>
        <TrackTable tracks={tracks} title="Bibliothek" />
        <DropHarness />
      </>,
    );
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row('a'), { dataTransfer: transfer });
    fireEvent.drop(screen.getByTestId(playlistId), { dataTransfer: transfer });
    expect(state().playlists[0].trackIds).toEqual(['a']);
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'Bereits in „Mix“ enthalten.')).toBe(true);
  });
});
