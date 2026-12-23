import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLocalCoverRef, makeLocalCoverRef, parseLocalCoverRef, resolveLocalCoverUrl } from './localCovers';
import { deleteLocalFile, loadLocalCover, saveLocalCover, saveLocalFile } from './localFileStore';

describe('Cover-Verweise', () => {
  it('erzeugt und parst Verweise', () => {
    const ref = makeLocalCoverRef('trk_1', 'v1');
    expect(ref).toBe('coda-cover:trk_1#v1');
    expect(isLocalCoverRef(ref)).toBe(true);
    expect(parseLocalCoverRef(ref)).toBe('trk_1');
    expect(isLocalCoverRef('https://example.test/c.jpg')).toBe(false);
    expect(parseLocalCoverRef('https://example.test/c.jpg')).toBeNull();
    expect(parseLocalCoverRef('coda-cover:#v')).toBeNull();
  });
});

describe('Cover-Speicher und Auflösung', () => {
  // fake-indexeddb kann jsdom-Blobs nicht inhaltlich klonen; geprüft wird daher nur das Vorhandensein.
  let counter = 0;
  const createObjectURL = vi.fn(() => `blob:test/${++counter}`);

  beforeEach(() => {
    counter = 0;
    createObjectURL.mockClear();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(URL, 'createObjectURL');
  });

  it('speichert, lädt und löscht Cover zusammen mit der Datei', async () => {
    await saveLocalFile('c-1', new Blob(['audio']));
    await saveLocalCover('c-1', new Blob(['bild'], { type: 'image/png' }));
    expect(await loadLocalCover('c-1')).not.toBeNull();
    await deleteLocalFile('c-1');
    expect(await loadLocalCover('c-1')).toBeNull();
  });

  it('liefert null ohne gespeichertes Cover', async () => {
    expect(await loadLocalCover('ohne-cover')).toBeNull();
    expect(await resolveLocalCoverUrl(makeLocalCoverRef('ohne-cover', 'v1'))).toBeNull();
    expect(await resolveLocalCoverUrl('https://example.test/x.jpg')).toBeNull();
  });

  it('löst Verweise in Object-URLs auf und cached sie pro Verweis', async () => {
    await saveLocalCover('c-2', new Blob(['12345']));
    const ref = makeLocalCoverRef('c-2', 'v1');
    expect(await resolveLocalCoverUrl(ref)).toBe('blob:test/1');
    expect(await resolveLocalCoverUrl(ref)).toBe('blob:test/1');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    // neue Version = neuer Verweis = neue Object-URL
    expect(await resolveLocalCoverUrl(makeLocalCoverRef('c-2', 'v2'))).toBe('blob:test/2');
  });
});
