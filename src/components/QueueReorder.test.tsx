import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { fakeDataTransfer } from '../test/dataTransfer';
import { QueueView } from './QueueView';

const state = () => useCodaStore.getState();
const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => makeTrack(id, { title: `T-${id}` }));

const list = () => screen.getByRole('list', { name: 'Reihenfolge ändern' });
const rows = () => within(list()).getAllByRole('listitem');
const row = (id: string) => rows().find((item) => item.getAttribute('aria-label')?.startsWith(`T-${id},`)) as HTMLElement;
const titles = () => rows().map((item) => item.querySelector('p.truncate')?.textContent);
const up = (id: string) => within(row(id)).getByRole('button', { name: `T-${id} in der Warteschlange nach oben verschieben` });
const down = (id: string) => within(row(id)).getByRole('button', { name: `T-${id} in der Warteschlange nach unten verschieben` });

/** jsdom hat keine Layout-Maße: Zeile mit Höhe 100 bei y = 0. */
function stubRect(el: HTMLElement) {
  el.getBoundingClientRect = () => ({ top: 0, height: 100, bottom: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
}

/** jsdom kennt kein DragEvent: `clientY` und `dataTransfer` werden direkt am Ereignis gesetzt. */
function dragFire(type: 'dragOver' | 'drop', el: HTMLElement, dataTransfer: unknown, clientY: number): boolean {
  const event = createEvent[type](el, { dataTransfer });
  Object.defineProperty(event, 'clientY', { value: clientY });
  return fireEvent(el, event);
}

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  document.body.innerHTML = '';
  window.confirm = vi.fn(() => true);
});

function renderQueue(queue: string[]) {
  useCodaStore.setState({ queue });
  return render(<QueueView />);
}

describe('Warteschlange umsortieren: Knöpfe', () => {
  it('Knöpfe sind an den Rändern deaktiviert', () => {
    renderQueue(['a', 'b', 'c']);
    expect((up('a') as HTMLButtonElement).disabled).toBe(true);
    expect((down('a') as HTMLButtonElement).disabled).toBe(false);
    expect((up('b') as HTMLButtonElement).disabled).toBe(false);
    expect((down('b') as HTMLButtonElement).disabled).toBe(false);
    expect((up('c') as HTMLButtonElement).disabled).toBe(false);
    expect((down('c') as HTMLButtonElement).disabled).toBe(true);
  });

  it('eine einzelne Zeile hat beide Knöpfe deaktiviert', () => {
    renderQueue(['a']);
    expect((up('a') as HTMLButtonElement).disabled).toBe(true);
    expect((down('a') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Klick verschiebt den Titel im Store und in der Anzeige', () => {
    renderQueue(['a', 'b', 'c']);
    fireEvent.click(down('a'));
    expect(state().queue).toEqual(['b', 'a', 'c']);
    expect(titles()).toEqual(['T-b', 'T-a', 'T-c']);
    fireEvent.click(up('c'));
    expect(state().queue).toEqual(['b', 'c', 'a']);
    expect(titles()).toEqual(['T-b', 'T-c', 'T-a']);
  });

  it('Knöpfe haben Tooltip-Text und die Zeile Position und Kurzbefehl', () => {
    renderQueue(['a', 'b']);
    expect(within(row('a')).getByText('Nach unten')).toBeTruthy();
    expect(within(row('b')).getByText('Nach oben')).toBeTruthy();
    expect(row('a').getAttribute('aria-label')).toBe('T-a, Position 1 von 2');
    expect(row('a').getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown');
    expect(within(row('a')).getByText('Zum Umsortieren ziehen')).toBeTruthy();
  });

  it('bestehende Aktionen bleiben: Entfernen, Abspielen', () => {
    renderQueue(['a', 'b', 'c']);
    fireEvent.click(within(row('b')).getByRole('button', { name: 'T-b aus Warteschlange entfernen' }));
    expect(state().queue).toEqual(['a', 'c']);
    fireEvent.click(within(row('c')).getByRole('button', { name: 'T-c jetzt abspielen' }));
    expect(state().currentTrack?.id).toBe('c');
    expect(state().queue).toEqual(['a']);
  });

  it('Weiter spielt nach dem Verschieben den neuen nächsten Titel', () => {
    state().play(tracks[4], ['e']);
    renderQueue(['a', 'b', 'c']);
    fireEvent.click(up('c'));
    fireEvent.click(up('c'));
    state().next();
    expect(state().currentTrack?.id).toBe('c');
    expect(state().queue).toEqual(['a', 'b']);
  });

  it('mit aktiver Suche gelten die sichtbaren Nachbarn (Index der echten Warteschlange bleibt)', () => {
    useCodaStore.setState({ searchQuery: 'T-' });
    // T-b passt nicht zur Suche
    useCodaStore.setState({ tracks: tracks.map((track) => (track.id === 'b' ? { ...track, title: 'Zzz', artist: 'Q', album: 'Q' } : track)) });
    renderQueue(['a', 'b', 'c']);
    expect(titles()).toEqual(['T-a', 'T-c']);
    expect((down('c') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(down('a'));
    expect(state().queue).toEqual(['b', 'c', 'a']);
    expect(titles()).toEqual(['T-c', 'T-a']);
  });
});

describe('Warteschlange umsortieren: Fokus', () => {
  it('der Knopf behält den Fokus auf der bewegten Zeile', () => {
    renderQueue(['a', 'b', 'c']);
    down('a').focus();
    fireEvent.click(down('a'));
    expect(document.activeElement).toBe(down('a'));
    expect(titles()).toEqual(['T-b', 'T-a', 'T-c']);
  });

  it('erreicht die Zeile den Rand, wandert der Fokus auf die Zeile (Knopf ist dann deaktiviert)', () => {
    renderQueue(['a', 'b']);
    down('a').focus();
    fireEvent.click(down('a'));
    expect((down('a') as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(row('a'));
  });

  it('Alt + Pfeil hoch/runter verschiebt die fokussierte Zeile und behält den Fokus', () => {
    renderQueue(['a', 'b', 'c']);
    row('b').focus();
    fireEvent.keyDown(row('b'), { key: 'ArrowUp', altKey: true });
    expect(state().queue).toEqual(['b', 'a', 'c']);
    expect(document.activeElement).toBe(row('b'));
    fireEvent.keyDown(row('b'), { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(row('b'), { key: 'ArrowDown', altKey: true });
    expect(state().queue).toEqual(['a', 'c', 'b']);
    expect(document.activeElement).toBe(row('b'));
  });

  it('am Rand passiert nichts; ohne Alt, mit anderen Modifikatoren oder anderen Tasten ebenfalls nichts', () => {
    renderQueue(['a', 'b', 'c']);
    fireEvent.keyDown(row('a'), { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(row('c'), { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(row('b'), { key: 'ArrowUp' });
    fireEvent.keyDown(row('b'), { key: 'ArrowUp', altKey: true, shiftKey: true });
    fireEvent.keyDown(row('b'), { key: 'ArrowUp', altKey: true, metaKey: true });
    fireEvent.keyDown(row('b'), { key: 'ArrowLeft', altKey: true });
    expect(state().queue).toEqual(['a', 'b', 'c']);
  });

  it('meldet das Verschieben über eine Statusregion', () => {
    renderQueue(['a', 'b', 'c']);
    fireEvent.click(down('a'));
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'T-a an Position 2 von 3 verschoben.')).toBe(true);
  });
});

describe('Warteschlange umsortieren: Ziehen', () => {
  function drag(fromId: string, toId: string, clientY: number) {
    const dataTransfer = fakeDataTransfer();
    const target = row(toId);
    stubRect(target);
    fireEvent.dragStart(row(fromId), { dataTransfer });
    dragFire('dragOver', target, dataTransfer, clientY);
    return { dataTransfer, target };
  }

  it('Zeilen sind ziehbar und tragen den Titel im Drag-Datensatz', () => {
    renderQueue(['a', 'b']);
    expect(row('a').getAttribute('draggable')).toBe('true');
    const dataTransfer = fakeDataTransfer();
    fireEvent.dragStart(row('a'), { dataTransfer });
    expect(dataTransfer.getData('application/x-coda-tracks')).toBe('["a"]');
  });

  it('Ablegen auf die obere Hälfte setzt davor, auf die untere danach', () => {
    renderQueue(['a', 'b', 'c', 'd']);
    let { dataTransfer, target } = drag('d', 'b', 10);
    dragFire('drop', target, dataTransfer, 10);
    expect(state().queue).toEqual(['a', 'd', 'b', 'c']);

    ({ dataTransfer, target } = drag('a', 'c', 90));
    dragFire('drop', target, dataTransfer, 90);
    expect(state().queue).toEqual(['d', 'b', 'c', 'a']);
  });

  it('Ablegen vorwärts berücksichtigt das Entfernen der Quelle', () => {
    renderQueue(['a', 'b', 'c', 'd']);
    const { dataTransfer, target } = drag('a', 'c', 10); // vor c -> b, a, c, d
    dragFire('drop', target, dataTransfer, 10);
    expect(state().queue).toEqual(['b', 'a', 'c', 'd']);
  });

  it('zeigt eine Einfügemarke und entfernt sie nach dem Ablegen und bei Drag-Ende', () => {
    renderQueue(['a', 'b', 'c']);
    const { dataTransfer, target } = drag('a', 'c', 90);
    expect(target.getAttribute('data-drop')).toBe('after');
    dragFire('dragOver', target, dataTransfer, 10);
    expect(target.getAttribute('data-drop')).toBe('before');
    dragFire('drop', target, dataTransfer, 10);
    expect(rows().every((item) => !item.hasAttribute('data-drop'))).toBe(true);

    const second = drag('c', 'a', 10);
    expect(second.target.getAttribute('data-drop')).toBe('before');
    fireEvent.dragEnd(row('c'));
    expect(rows().every((item) => !item.hasAttribute('data-drop'))).toBe(true);
  });

  it('keine Marke und keine Änderung, wenn der Titel an seiner Stelle bleibt', () => {
    renderQueue(['a', 'b', 'c']);
    const { dataTransfer, target } = drag('b', 'b', 10);
    expect(target.hasAttribute('data-drop')).toBe(false);
    dragFire('drop', target, dataTransfer, 10);
    expect(state().queue).toEqual(['a', 'b', 'c']);
    // "danach" von a ist die Stelle von b
    const second = drag('b', 'a', 90);
    expect(second.target.hasAttribute('data-drop')).toBe(false);
    fireEvent.drop(second.target, { dataTransfer: second.dataTransfer, clientY: 90 });
    expect(state().queue).toEqual(['a', 'b', 'c']);
  });

  it('nimmt keine fremden Titel-Drags an (z. B. aus der Titeltabelle)', () => {
    renderQueue(['a', 'b']);
    const foreign = fakeDataTransfer();
    foreign.setData('application/x-coda-tracks', '["e"]');
    const target = row('b');
    stubRect(target);
    const notPrevented = dragFire('dragOver', target, foreign, 10);
    expect(notPrevented).toBe(true); // nicht preventDefault -> keine Ablage
    dragFire('drop', target, foreign, 10);
    expect(state().queue).toEqual(['a', 'b']);
  });

  it('Fokus liegt nach dem Ablegen auf der bewegten Zeile', () => {
    renderQueue(['a', 'b', 'c']);
    const { dataTransfer, target } = drag('c', 'a', 10);
    dragFire('drop', target, dataTransfer, 10);
    expect(state().queue).toEqual(['c', 'a', 'b']);
    expect(document.activeElement).toBe(row('c'));
  });

  it('bleibt bei mehrfach eingereihten Titeln stimmig', () => {
    renderQueue(['a', 'b', 'a']);
    expect(rows()).toHaveLength(3);
    const dataTransfer = fakeDataTransfer();
    const last = rows()[2];
    const first = rows()[0];
    stubRect(first);
    fireEvent.dragStart(last, { dataTransfer });
    dragFire('dragOver', first, dataTransfer, 10);
    dragFire('drop', first, dataTransfer, 10);
    expect(state().queue).toEqual(['a', 'a', 'b']);
  });
});

describe('Warteschlange: unverändertes Verhalten', () => {
  it('leerer Zustand', () => {
    renderQueue([]);
    expect(screen.getByText(/Die Warteschlange ist leer/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Reihenfolge ändern' })).toBeNull();
  });

  it('Verlauf-Reiter hat weder Griff noch Verschieben-Knöpfe', () => {
    useCodaStore.setState({ playHistory: [{ trackId: 'a', playedAt: new Date().toISOString() }] });
    renderQueue(['b']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Bereich der Warteschlange' })).getByRole('button', { name: 'Verlauf' }));
    expect(screen.getAllByTestId('history-row')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /nach oben verschieben/ })).toBeNull();
    expect(screen.queryByText('Zum Umsortieren ziehen')).toBeNull();
  });
});
