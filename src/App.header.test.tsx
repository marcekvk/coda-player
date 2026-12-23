import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { makeTrack, resetStore } from './test/fixtures';

const setScrollY = (value: number) => {
  Object.defineProperty(window, 'scrollY', { value, configurable: true, writable: true });
  fireEvent.scroll(window);
};

beforeEach(() => {
  resetStore([makeTrack('a', { title: 'Song', artist: 'Band', album: 'Record' })]);
  setScrollY(0);
});

describe('Kopfzeile beim Scrollen', () => {
  it('verkleinert die Suche zur Lupe neben dem Erscheinungsbild und öffnet sie wieder', () => {
    render(<App />);
    expect(document.getElementById('global-search')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Suche öffnen' })).toBeNull();

    setScrollY(400);
    expect(document.getElementById('global-search')).toBeNull();
    const lens = screen.getByRole('button', { name: 'Suche öffnen' });
    expect(screen.getByTestId('app-header').contains(lens)).toBe(true);

    fireEvent.click(lens);
    expect(document.getElementById('global-search')).not.toBeNull();
  });

  it('bleibt offen, solange eine Suche aktiv ist, und klappt oben wieder zum Feld auf', () => {
    render(<App />);
    setScrollY(400);
    fireEvent.click(screen.getByRole('button', { name: 'Suche öffnen' }));
    fireEvent.change(document.getElementById('global-search') as HTMLInputElement, { target: { value: 'song' } });
    setScrollY(0);
    expect(document.getElementById('global-search')).not.toBeNull();
  });

  it('schaltet mit Hysterese um (kein Flackern an der Schwelle, Überscrollen oben ist groß)', () => {
    render(<App />);
    setScrollY(130);
    expect(document.getElementById('global-search')).toBeNull();
    setScrollY(100);
    expect(document.getElementById('global-search')).toBeNull();
    setScrollY(-30); // Überscrollen über den oberen Rand: groß
    expect(document.getElementById('global-search')).not.toBeNull();
    setScrollY(100); // bleibt groß, bis man wieder über 120 px ist
    expect(document.getElementById('global-search')).not.toBeNull();
    setScrollY(130);
    expect(document.getElementById('global-search')).toBeNull();
  });
});
