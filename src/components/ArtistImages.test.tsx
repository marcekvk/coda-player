import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearArtistCache, writeCachedArtist, writeCachedSpotifyArtist } from '../enrich/artistCache';
import type { ArtistEnrichment } from '../enrich/artistEnrichment';
import { commonsImageUrl } from '../enrich/artistLookup';
import { resetArtistImages } from '../enrich/useArtistImages';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ArtistsView } from './ArtistsView';
import { GlobalSearch } from './GlobalSearch';

const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const tracks = [
  makeTrack('1', { artist: 'Adele', album: '25' }),
  makeTrack('2', { artist: 'Björk', album: 'Homogenic' }),
  makeTrack('3', { artist: 'Ärzte', album: 'Alpha' }),
  makeTrack('4', { artist: '', album: 'Rest' }),
];

const wiki = (imageFile: string) => ({
  status: 'found' as const,
  fetchedAt: Date.now(),
  info: { mbid: 'm', name: 'X', imageFile },
});

const images = (container: HTMLElement) => Array.from(container.querySelectorAll('img')).map((img) => img.getAttribute('src'));
/** Avatar in der vollständigen Liste (nicht in der Reihe „Meiste Titel“). */
const avatarOf = (name: string) =>
  within(screen.getByRole('list', { name: 'Künstlerliste' }))
    .getByRole('button', { name: `Künstler ${name} öffnen` })
    .querySelector('[data-testid="artist-avatar"]')!;

beforeEach(async () => {
  resetStore(tracks);
  resetArtistImages();
  await clearArtistCache();
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue({ status: 'missing', fromCache: false });
});

describe('Künstlerbilder aus dem Cache', () => {
  it('zeigt in Kacheln und Reihe das gecachte Bild; ohne Cache die Initialen als Platzhalter', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(document.querySelectorAll('img').length).toBeGreaterThan(0));
    const adele = commonsImageUrl('Adele.jpg');
    // Reihe "Meiste Titel" und Kachel in der Liste: beide mit Bild.
    expect(images(document.body)).toEqual([adele, adele]);
    const bjork = avatarOf('Björk');
    expect(bjork.querySelector('img')).toBeNull();
    expect(bjork.textContent).toBe('B');
  });

  it('zeigt das Bild auch in der Listenansicht', async () => {
    useProfileStore.getState().setArtistLayout('list');
    await writeCachedSpotifyArtist('spotify:bjork', {
      status: 'found',
      fetchedAt: Date.now(),
      artist: { id: 's', name: 'Björk', genres: [], imageUrl: 'https://i.scdn.co/bjork' },
    });
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(images(document.body)).toContain('https://i.scdn.co/bjork'));
    expect(avatarOf('Adele').querySelector('img')).toBeNull();
  });

  it('findet das Bild über den normalisierten Namen (Akzente, Groß-/Kleinschreibung)', async () => {
    await writeCachedArtist('wikipedia:arzte', wiki('Aerzte.jpg'));
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(avatarOf('Ärzte').querySelector('img')).not.toBeNull());
    expect(avatarOf('Ärzte').querySelector('img')?.getAttribute('src')).toBe(commonsImageUrl('Aerzte.jpg'));
  });

  it('rendert ohne Netzaufruf, auch mit gefülltem Cache', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(document.querySelectorAll('img').length).toBeGreaterThan(0));
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(enrichArtist).not.toHaveBeenCalled();
  });

  it('ein eigenes Bild (Künstlerseite) hat Vorrang vor dem gecachten', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    useCodaStore.getState().setArtistEdit('adele', { imageUrl: 'https://example.org/eigen.jpg' });
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(avatarOf('Adele').querySelector('img')).not.toBeNull());
    expect(avatarOf('Adele').querySelector('img')?.getAttribute('src')).toBe('https://example.org/eigen.jpg');
  });

  it('bei abgeschalteten Künstlerinfos erscheinen keine gecachten Bilder und es gibt keinen Knopf', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    useProfileStore.getState().setArtistInfo(false);
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await act(async () => undefined);
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Bilder laden' })).toBeNull();
  });

  it('die globale Suche zeigt das Künstlerbild im Treffer', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    render(<GlobalSearch scope="global" resetKey="home" onOpenAlbum={vi.fn()} onOpenArtist={vi.fn()} onOpenPlaylist={vi.fn()} />);
    await act(async () => undefined);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'adele' } });
    await waitFor(() => expect(images(document.body)).toContain(commonsImageUrl('Adele.jpg')), { timeout: 2000 });
  });
});

describe('„Bilder laden“', () => {
  const found = (name: string): ArtistEnrichment => ({
    status: 'found',
    fromCache: false,
    info: { mbid: 'm', name, imageFile: `${name}.jpg` },
  });

  it('ruft nur auf Knopfdruck ab, für Künstler ohne Bild, einen nach dem anderen, und zeigt danach die Bilder', async () => {
    await writeCachedArtist('wikipedia:adele', wiki('Adele.jpg'));
    let running = 0;
    let peak = 0;
    enrichArtist.mockImplementation(async (name: string) => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running -= 1;
      return found(name);
    });
    render(<ArtistsView onOpenArtist={() => undefined} />);
    await waitFor(() => expect(images(document.body).length).toBeGreaterThan(0));
    expect(enrichArtist).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Bilder laden' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('2 Künstler gefunden'));
    // Adele hat schon ein Bild und wird nicht erneut abgefragt; „Unbekannter Künstler“ nie.
    expect(enrichArtist.mock.calls.map(([name]) => name).sort()).toEqual(['Björk', 'Ärzte']);
    expect(peak).toBe(1);
    expect(avatarOf('Björk').querySelector('img')?.getAttribute('src')).toBe(commonsImageUrl('Björk.jpg'));
    expect(avatarOf('Ärzte').querySelector('img')).not.toBeNull();
    // Der Knopf bleibt für Künstler ohne Treffer sinnvoll; hier haben alle ein Bild.
    expect((screen.getByRole('button', { name: 'Bilder laden' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('„Stoppen“ bricht den Lauf ab', async () => {
    let release: (value: ArtistEnrichment) => void = () => undefined;
    enrichArtist.mockImplementation(
      () =>
        new Promise<ArtistEnrichment>((resolve) => {
          release = resolve;
        }),
    );
    render(<ArtistsView onOpenArtist={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bilder laden' }));
    await waitFor(() => expect(enrichArtist).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /Stoppen/ }));
    await act(async () => release({ status: 'missing', fromCache: false }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^Gestoppt/));
    expect(enrichArtist).toHaveBeenCalledTimes(1);
  });

  it('meldet Überlastung statt weiterzumachen', async () => {
    enrichArtist.mockResolvedValue({ status: 'error', reason: 'busy' });
    render(<ArtistsView onOpenArtist={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bilder laden' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('überlastet'));
    expect(enrichArtist).toHaveBeenCalledTimes(1);
  });
});
