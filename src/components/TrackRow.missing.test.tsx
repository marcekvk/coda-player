import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { TrackTable } from './TrackTable';

describe('Titelliste: Datei fehlt', () => {
  const tracks = [
    makeTrack('ok', { title: 'Vorhanden' }),
    makeTrack('weg', { title: 'Verschwunden', localPath: '/a/b.mp3', localSourceId: 's', missing: true }),
  ];
  beforeEach(() => resetStore(tracks));

  it('kennzeichnet nur Titel mit fehlender Datei, der Titel bleibt sichtbar', () => {
    render(<TrackTable tracks={tracks} title="Bibliothek" />);
    expect(screen.getByText('Verschwunden')).toBeTruthy();
    const badges = screen.getAllByText('Datei fehlt');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('tr')?.textContent).toContain('Verschwunden');
    expect(screen.getByText('Vorhanden').closest('tr')?.textContent).not.toContain('Datei fehlt');
  });
});
