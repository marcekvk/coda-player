import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoticeStore } from '../store/useNoticeStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { UNKNOWN_ARTIST_KEY } from '../utils/artists';
import { ArtistPage } from './ArtistPage';
import { NoticeHost } from './NoticeHost';

const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const writeText = vi.fn(async () => undefined);

beforeEach(() => {
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue({ status: 'not-found', fromCache: false });
  resetStore([
    makeTrack('p1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
    makeTrack('n1', { title: 'Namenlos', artist: '', album: 'Rest' }),
  ]);
  useNoticeStore.setState({ message: null });
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

describe('Künstlerseite: Teilen', () => {
  it('teilt nur den Namen des Künstlers (Zwischenablage im Browser) und meldet es', async () => {
    render(
      <>
        <ArtistPage artistKey="black eyed peas" onBack={() => undefined} />
        <NoticeHost />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Künstler Black Eyed Peas teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Black Eyed Peas'));
    await waitFor(() => expect(screen.getByText('In die Zwischenablage kopiert')).toBeTruthy());
  });

  it('der unbekannte Künstler hat keinen Teilen-Knopf', () => {
    render(<ArtistPage artistKey={UNKNOWN_ARTIST_KEY} onBack={() => undefined} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Unbekannter Künstler' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /teilen/ })).toBeNull();
  });
});
