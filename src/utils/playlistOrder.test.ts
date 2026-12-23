import { describe, expect, it } from 'vitest';
import { moveId, moveIds } from './playlistOrder';

const list = ['a', 'b', 'c', 'd', 'e'];

describe('moveIds', () => {
  it('verschiebt einen Titel an die Einfügemarke (vor dem Ziel)', () => {
    expect(moveIds(list, ['d'], 1)).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(moveIds(list, ['a'], 4)).toEqual(['b', 'c', 'd', 'a', 'e']);
  });

  it('unterstützt Anfang und Ende', () => {
    expect(moveIds(list, ['e'], 0)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(moveIds(list, ['a'], 5)).toEqual(['b', 'c', 'd', 'e', 'a']);
  });

  it('behält bei mehreren Titeln deren Reihenfolge aus der Liste', () => {
    expect(moveIds(list, ['d', 'b'], 0)).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(moveIds(list, ['a', 'c'], 5)).toEqual(['b', 'd', 'e', 'a', 'c']);
    expect(moveIds(list, ['a', 'e'], 2)).toEqual(['b', 'a', 'e', 'c', 'd']);
  });

  it('lässt die Liste unverändert, wenn die Marke direkt am Titel liegt', () => {
    expect(moveIds(list, ['c'], 2)).toEqual(list);
    expect(moveIds(list, ['c'], 3)).toEqual(list);
  });

  it('ignoriert unbekannte IDs und begrenzt die Marke', () => {
    expect(moveIds(list, ['x'], 1)).toEqual(list);
    expect(moveIds(list, ['a', 'x'], 99)).toEqual(['b', 'c', 'd', 'e', 'a']);
    expect(moveIds(list, ['e'], -3)).toEqual(['e', 'a', 'b', 'c', 'd']);
  });

  it('verändert die Eingabe nicht', () => {
    const input = [...list];
    moveIds(input, ['a'], 3);
    expect(input).toEqual(list);
  });
});

describe('moveId', () => {
  it('setzt den Titel an den Zielindex nach dem Verschieben', () => {
    expect(moveId(list, 'a', 2)).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(moveId(list, 'e', 1)).toEqual(['a', 'e', 'b', 'c', 'd']);
    expect(moveId(list, 'b', 1)).toEqual(list);
  });

  it('begrenzt den Zielindex und ignoriert unbekannte IDs', () => {
    expect(moveId(list, 'a', 99)).toEqual(['b', 'c', 'd', 'e', 'a']);
    expect(moveId(list, 'e', -1)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(moveId(list, 'x', 0)).toEqual(list);
  });
});
