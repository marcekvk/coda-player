import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => makeTrack(id));

beforeEach(() => {
  resetStore(tracks);
});

describe('moveInQueue', () => {
  it('verändert die Reihenfolge der Warteschlange', () => {
    useCodaStore.setState({ queue: ['a', 'b', 'c', 'd'] });
    state().moveInQueue(3, 0);
    expect(state().queue).toEqual(['d', 'a', 'b', 'c']);
    state().moveInQueue(0, 2);
    expect(state().queue).toEqual(['a', 'b', 'd', 'c']);
  });

  it('ignoriert ungültige Indizes und dieselbe Position (Zustand bleibt identisch)', () => {
    useCodaStore.setState({ queue: ['a', 'b', 'c'] });
    const before = state().queue;
    state().moveInQueue(-1, 1);
    state().moveInQueue(0, 3);
    state().moveInQueue(1, 1);
    state().moveInQueue(Number.NaN, 1);
    expect(state().queue).toBe(before);
  });

  it('lässt laufenden Titel, Kontext und Anker unberührt', () => {
    state().play(tracks[0], ['a', 'b', 'c', 'd', 'e']);
    useCodaStore.setState({ queue: ['e', 'd', 'c'] });
    const { currentTrack, contextIds, anchorId } = state();
    state().moveInQueue(0, 2);
    expect(state().queue).toEqual(['d', 'c', 'e']);
    expect(state().currentTrack).toBe(currentTrack);
    expect(state().contextIds).toEqual(contextIds);
    expect(state().anchorId).toBe(anchorId);
  });

  it('Weiter spielt danach den neuen nächsten Titel, dann die übrigen in neuer Reihenfolge', () => {
    state().play(tracks[0], ['a', 'b', 'c', 'd', 'e']);
    useCodaStore.setState({ queue: ['b', 'c', 'd'] });
    state().moveInQueue(2, 0); // d nach vorn
    state().next();
    expect(state().currentTrack?.id).toBe('d');
    expect(state().queue).toEqual(['b', 'c']);
    state().next();
    expect(state().currentTrack?.id).toBe('b');
    state().next();
    expect(state().currentTrack?.id).toBe('c');
    expect(state().queue).toEqual([]);
    // danach weiter im Kontext, ab dem Anker (a) -> b
    state().next();
    expect(state().currentTrack?.id).toBe('b');
  });

  it('kommt mit mehrfach eingereihten Titeln zurecht (Index, nicht ID)', () => {
    useCodaStore.setState({ queue: ['a', 'b', 'a', 'c'] });
    state().moveInQueue(2, 0);
    expect(state().queue).toEqual(['a', 'a', 'b', 'c']);
    expect(state().queue).toHaveLength(4);
  });
});
