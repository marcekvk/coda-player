import { describe, expect, it } from 'vitest';
import { sampleItems } from './sample';

describe('sampleItems', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f'];

  it('liefert höchstens count Elemente aus der Eingabe, ohne Dubletten', () => {
    const result = sampleItems(items, 3, 42);
    expect(result).toHaveLength(3);
    expect(new Set(result).size).toBe(3);
    result.forEach((item) => expect(items).toContain(item));
  });

  it('ist für denselben Seed reproduzierbar und ändert die Eingabe nicht', () => {
    const copy = [...items];
    expect(sampleItems(items, 6, 7)).toEqual(sampleItems(items, 6, 7));
    expect(items).toEqual(copy);
  });

  it('mischt bei anderem Seed anders', () => {
    const orders = new Set([1, 2, 3, 4, 5].map((seed) => sampleItems(items, 6, seed).join('')));
    expect(orders.size).toBeGreaterThan(1);
  });

  it('kommt mit leerer Eingabe und count 0 zurecht', () => {
    expect(sampleItems([], 5, 1)).toEqual([]);
    expect(sampleItems(items, 0, 1)).toEqual([]);
  });
});
