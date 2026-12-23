import { describe, expect, it, vi } from 'vitest';
import type { ArtistEnrichment } from './artistEnrichment';
import { loadArtistImages } from './loadArtistImages';

const found: ArtistEnrichment = { status: 'found', fromCache: false, info: { mbid: 'm', name: 'X', imageFile: 'x.jpg' } };
const missing: ArtistEnrichment = { status: 'missing', fromCache: false };
const failed = (reason: 'offline' | 'busy' | 'http' | 'response'): ArtistEnrichment => ({ status: 'error', reason });
const jobs = ['A', 'B', 'C', 'D'].map((name) => ({ name }));

describe('loadArtistImages', () => {
  it('arbeitet die Künstler nacheinander ab (nie zwei gleichzeitig) und meldet den Fortschritt', async () => {
    let running = 0;
    let peak = 0;
    const enrich = vi.fn(async ({ name }: { name: string }) => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running -= 1;
      return name === 'B' ? missing : found;
    });
    const onProgress = vi.fn();
    const result = await loadArtistImages(jobs, { enrich, onProgress });
    expect(peak).toBe(1);
    expect(enrich.mock.calls.map(([job]) => job.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(onProgress.mock.calls).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
    expect(result).toEqual({ found: 3, missing: 1, failed: 0, stopped: 'done' });
  });

  it('ein Abbruch wirkt vor dem nächsten Künstler', async () => {
    const abort = new AbortController();
    const enrich = vi.fn(async () => {
      abort.abort();
      return found;
    });
    const result = await loadArtistImages(jobs, { enrich, signal: abort.signal });
    expect(enrich).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ found: 1, stopped: 'aborted' });
  });

  it('ein AbortError in der Anfrage beendet den Lauf als abgebrochen', async () => {
    const enrich = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
    expect(await loadArtistImages(jobs, { enrich })).toMatchObject({ stopped: 'aborted', failed: 0 });
  });

  it('bei Überlastung („busy“) endet der Lauf sofort', async () => {
    const enrich = vi.fn().mockResolvedValueOnce(found).mockResolvedValue(failed('busy'));
    const result = await loadArtistImages(jobs, { enrich });
    expect(enrich).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ found: 1, missing: 0, failed: 1, stopped: 'busy' });
  });

  it('nach drei Fehlschlägen in Folge (offline) endet der Lauf; ein Treffer setzt die Zählung zurück', async () => {
    const enrich = vi
      .fn()
      .mockResolvedValueOnce(failed('offline'))
      .mockResolvedValueOnce(failed('offline'))
      .mockResolvedValueOnce(found)
      .mockResolvedValue(failed('offline'));
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => ({ name }));
    const result = await loadArtistImages(many, { enrich });
    expect(enrich).toHaveBeenCalledTimes(6);
    expect(result).toEqual({ found: 1, missing: 0, failed: 5, stopped: 'offline' });
  });

  it('meldet jedes Ergebnis (für den Bild-Index)', async () => {
    const onResult = vi.fn();
    await loadArtistImages(jobs.slice(0, 2), { enrich: async () => found, onResult });
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(onResult.mock.calls[0][0]).toEqual({ name: 'A' });
  });
});
