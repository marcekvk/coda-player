import { describe, expect, it } from 'vitest';
import { applySelectionClick, rangeBetween } from './selection';

const order = ['a', 'b', 'c', 'd', 'e'];

describe('rangeBetween', () => {
  it('liefert den Bereich in Listenreihenfolge, auch rückwärts', () => {
    expect(rangeBetween(order, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(order, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(order, 'c', 'c')).toEqual(['c']);
  });

  it('fällt bei unbekanntem Anker auf das Ziel zurück', () => {
    expect(rangeBetween(order, 'x', 'c')).toEqual(['c']);
    expect(rangeBetween(order, 'a', 'x')).toEqual([]);
  });
});

describe('applySelectionClick', () => {
  it('schaltet einen Titel ohne Umschalttaste um', () => {
    const one = applySelectionClick(new Set(), order, null, 'b', false);
    expect([...one]).toEqual(['b']);
    expect([...applySelectionClick(one, order, 'b', 'b', false)]).toEqual([]);
  });

  it('fügt mit Umschalttaste den Bereich ab dem Anker hinzu und behält die übrige Auswahl', () => {
    const next = applySelectionClick(new Set(['a']), order, 'c', 'e', true);
    expect([...next].sort()).toEqual(['a', 'c', 'd', 'e']);
  });

  it('verhält sich mit Umschalttaste ohne Anker wie ein normaler Klick', () => {
    expect([...applySelectionClick(new Set(), order, null, 'c', true)]).toEqual(['c']);
  });

  it('verändert die bisherige Auswahl nicht', () => {
    const before = new Set(['a']);
    applySelectionClick(before, order, 'a', 'c', true);
    expect([...before]).toEqual(['a']);
  });
});
