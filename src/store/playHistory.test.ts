import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { PLAY_HISTORY_LIMIT } from '../utils/playHistory';
import { buildBackup, parseBackup, serializeBackup } from './backup';
import { reconcilePersisted, toPersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const a = makeTrack('a');
const b = makeTrack('b');
const c = makeTrack('c');
const ids = () => state().playHistory.map((entry) => entry.trackId);

beforeEach(() => resetStore([a, b, c]));

describe('Wiedergabeverlauf: Aufzeichnen', () => {
  it('play zeichnet den Titel mit Zeitpunkt auf (neueste zuerst)', () => {
    const before = Date.now();
    state().play(a, ['a', 'b', 'c']);
    state().play(b, ['a', 'b', 'c']);
    expect(ids()).toEqual(['b', 'a']);
    const playedAt = new Date(state().playHistory[0].playedAt).getTime();
    expect(playedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(playedAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(state().playHistory[0].playedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('derselbe Titel noch einmal (Fortsetzen, erneutes Abspielen, anderer Kontext) wird nicht doppelt aufgezeichnet', () => {
    state().play(a, ['a', 'b']);
    state().pause();
    state().play(a, ['a', 'b']);
    state().play(a, ['a', 'c']);
    expect(ids()).toEqual(['a']);
  });

  it('Weiter zeichnet den nächsten Titel auf (aus der Warteschlange und aus dem Kontext)', () => {
    state().play(a, ['a', 'b', 'c']);
    state().next();
    expect(ids()).toEqual(['b', 'a']);
    state().addToQueue('c');
    state().next();
    expect(ids()).toEqual(['c', 'b', 'a']);
  });

  it('Zurück zeichnet den vorherigen Titel auf; ein Neustart des Titels (nach 3 s) nicht', () => {
    state().play(a, ['a', 'b', 'c']);
    state().next(); // b
    state().setProgress(0);
    state().previous(); // zurück zu a
    expect(state().currentTrack?.id).toBe('a');
    expect(ids()).toEqual(['a', 'b', 'a']);
    // mehr als 3 Sekunden gespielt: Zurück startet den Titel nur neu
    useCodaStore.setState({ progressSec: 2.5 });
    state().setProgress(2.5);
    const before = state().playHistory;
    useCodaStore.setState({ progressSec: 10, currentTrack: { ...a, durationSec: 100 } });
    state().previous();
    expect(state().playHistory).toBe(before);
  });

  it('Weiter/Zurück zwischen denselben zwei Titeln erzeugt die Abfolge, aber nie zwei gleiche Einträge hintereinander', () => {
    state().play(a, ['a', 'b']);
    for (let i = 0; i < 6; i += 1) {
      state().next();
      state().setProgress(0);
      state().previous();
    }
    const list = ids();
    for (let i = 1; i < list.length; i += 1) {
      expect(list[i]).not.toBe(list[i - 1]);
    }
  });

  it('Wiederholen-Titel (automatisch) ist kein neues Abspielen', () => {
    useCodaStore.setState({ repeat: 'one' });
    state().play(a, ['a']);
    state().next(true);
    expect(ids()).toEqual(['a']);
  });

  it('Weiter ohne nächsten Titel zeichnet nichts auf', () => {
    state().play(c, ['c']);
    expect(state().next()).toBe(false);
    expect(ids()).toEqual(['c']);
  });
});

describe('Wiedergabeverlauf: Limit und Pflege', () => {
  it('ist auf 500 Einträge begrenzt, die ältesten fallen heraus', () => {
    const many = Array.from({ length: 520 }, (_, i) => makeTrack(`t${i}`));
    resetStore(many);
    for (const track of many) {
      state().play(track, [track.id]);
    }
    expect(state().playHistory).toHaveLength(PLAY_HISTORY_LIMIT);
    expect(state().playHistory[0].trackId).toBe('t519');
    expect(state().playHistory[PLAY_HISTORY_LIMIT - 1].trackId).toBe('t20');
  });

  it('removeTrack entfernt den Titel auch aus dem Verlauf', () => {
    state().play(a, ['a']);
    state().play(b, ['b']);
    state().play(a, ['a']);
    state().removeTrack('a');
    expect(ids()).toEqual(['b']);
  });

  it('mergeTrackInto ersetzt die ID im Verlauf', () => {
    state().play(a, ['a']);
    state().play(b, ['b']);
    state().mergeTrackInto('a', 'c');
    expect(ids()).toEqual(['b', 'c']);
  });
});

describe('Wiedergabeverlauf: Persistenz und Sicherung', () => {
  it('Teil des persistierten Zustands; Sicherung -> Import bringt ihn zurück', () => {
    state().play(a, ['a']);
    state().play(b, ['b']);
    expect(toPersistedState(state()).playHistory).toEqual(state().playHistory);
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok && parsed.state.playHistory?.map((e) => e.trackId)).toEqual(['b', 'a']);
  });

  it('beim Laden bereinigt: fehlend = leer, kaputte Einträge fallen weg, Limit gilt', () => {
    expect(reconcilePersisted({}).playHistory).toEqual([]);
    const good = { trackId: 'a', playedAt: '2026-12-09T10:00:00.000Z' };
    expect(reconcilePersisted({ playHistory: [good, { trackId: 'b' }, 'x', { trackId: 'c', playedAt: 'nie' }] }).playHistory).toEqual([good]);
    const many = Array.from({ length: 600 }, (_, i) => ({ trackId: `t${i}`, playedAt: '2026-12-09T10:00:00.000Z' }));
    expect(reconcilePersisted({ playHistory: many }).playHistory).toHaveLength(PLAY_HISTORY_LIMIT);
  });
});
