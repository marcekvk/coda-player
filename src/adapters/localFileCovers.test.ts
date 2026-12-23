import { afterEach, describe, expect, it } from 'vitest';
import { setTauri } from '../test/localSources';
import {
  isLocalFileCoverRef,
  makeLocalFileCoverRef,
  resolveLocalFileCoverUrl,
} from './localCovers';

afterEach(() => setTauri(false));

describe('Cover aus dem App-Cache', () => {
  it('erzeugt und erkennt Verweise', () => {
    const ref = makeLocalFileCoverRef('abc123.jpg');
    expect(ref).toBe('coda-file-cover:abc123.jpg');
    expect(isLocalFileCoverRef(ref)).toBe(true);
    expect(isLocalFileCoverRef('coda-cover:x#1')).toBe(false);
    expect(isLocalFileCoverRef('https://example.test/c.jpg')).toBe(false);
  });

  it('löst in der App zu einer coda-media-URL auf', () => {
    setTauri(true);
    expect(resolveLocalFileCoverUrl('coda-file-cover:abc123.jpg')).toBe('coda-media://localhost/c%2Fabc123.jpg');
  });

  it('liefert im Browser und bei ungültigen Verweisen nichts', () => {
    expect(resolveLocalFileCoverUrl('coda-file-cover:abc123.jpg')).toBe('');
    setTauri(true);
    expect(resolveLocalFileCoverUrl('coda-file-cover:')).toBe('');
    expect(resolveLocalFileCoverUrl('coda-file-cover:../x.jpg')).toBe('');
    expect(resolveLocalFileCoverUrl('coda-file-cover:a\\b.jpg')).toBe('');
  });
});
