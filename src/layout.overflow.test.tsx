/**
 * Kein horizontaler Scrollbalken. In jsdom gibt es kein Layout; diese Tests prüfen deshalb die
 * Klassen, die das Überlaufen verhindern, und rechnen das Spaltenbudget der Titelliste je
 * Breakpoint aus den Tailwind-Breiten nach. Ein echter Browser-Test (360, 768, 1280 px) bleibt nötig.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import indexCss from './index.css?raw';
import App from './App';
import { HomeView } from './components/HomeView';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { ThemeToggle } from './components/ThemeToggle';
import { TrackTable } from './components/TrackTable';
import { useCodaStore } from './store/useCodaStore';
import { makeTrack, resetStore } from './test/fixtures';
import { albumKey } from './utils/albums';

const BREAKPOINTS = ['base', 'sm', 'md', 'lg', 'xl'] as const;
type Breakpoint = (typeof BREAKPOINTS)[number];
const MIN_WIDTH: Record<Breakpoint, number> = { base: 0, sm: 640, md: 768, lg: 1024, xl: 1280 };

/** Wirksamer Wert einer Klassenfamilie bei einer Breite (Tailwind: mobile first, größere Breakpoints gewinnen). */
function effective(className: string, pattern: RegExp, width: number): string | null {
  let result: { rank: number; value: string } | null = null;
  for (const token of className.split(/\s+/)) {
    const match = pattern.exec(token);
    if (!match) {
      continue;
    }
    const prefix = (match[1] ?? 'base') as Breakpoint;
    if (MIN_WIDTH[prefix] <= width) {
      const rank = BREAKPOINTS.indexOf(prefix);
      if (!result || rank >= result.rank) {
        result = { rank, value: match[2] };
      }
    }
  }
  return result?.value ?? null;
}

/** Tailwind-Breite in px; Brüche relativ zur Tabellenbreite. */
function columnWidth(className: string, width: number, tableWidth: number): number | null {
  const value = effective(className, /^(?:(sm|md|lg|xl):)?w-(\d+(?:\/\d+)?)$/, width);
  if (value === null) {
    return null;
  }
  if (value.includes('/')) {
    const [a, b] = value.split('/').map(Number);
    return (a / b) * tableWidth;
  }
  return Number(value) * 4;
}

function isVisible(className: string, width: number): boolean {
  // `hidden` und `table-cell` stehen in derselben Familie `display`.
  const display = effective(className, /^(?:(sm|md|lg|xl):)?(hidden|table-cell)$/, width);
  return display !== 'hidden';
}

/** Inhaltsbreite von main bei einer Fensterbreite: Seitenleiste ab md (aufgeklappt 256 px), Rand px-4/md:px-8/lg:px-12. */
function contentWidth(width: number): number {
  const sidebar = width >= MIN_WIDTH.md ? 256 : 0;
  const padding = width >= MIN_WIDTH.lg ? 96 : width >= MIN_WIDTH.md ? 64 : 32;
  return width - sidebar - padding;
}

beforeEach(() => {
  resetStore([makeTrack('a', { title: 'Ein sehr langer Titel', artist: 'Künstler', album: 'Album' })]);
});

describe('Titelliste: Spaltenbudget je Breite (table-fixed)', () => {
  it('die festen Spalten passen in den Inhalt, und der Titel behält mindestens 96 px (360 bis 1280, auch Tauri-Minimum 900)', () => {
    const tracks = [makeTrack('a'), makeTrack('b')];
    render(<TrackTable tracks={tracks} title="Liste" />);
    const table = screen.getByRole('table');
    expect(table.className).toContain('table-fixed');
    expect(table.className).toContain('w-full');
    const headers = [...table.querySelectorAll('thead th')] as HTMLElement[];
    const titleHeader = headers.find((th) => th.textContent === 'Titel') as HTMLElement;

    for (const width of [360, 640, 768, 900, 1024, 1280, 1440]) {
      const tableWidth = contentWidth(width);
      let fixed = 0;
      for (const th of headers) {
        if (th === titleHeader || !isVisible(th.className, width)) {
          continue;
        }
        fixed += columnWidth(th.className, width, tableWidth) ?? 0;
      }
      const titleSpace = tableWidth - fixed;
      expect(fixed, `fest bei ${width} px`).toBeLessThanOrEqual(tableWidth);
      expect(titleSpace, `Titelspalte bei ${width} px`).toBeGreaterThanOrEqual(96);
    }
  });

  it('Zeilen und Kopf blenden dieselben Spalten bei denselben Breiten aus', () => {
    render(<TrackTable tracks={[makeTrack('a')]} title="Liste" />);
    const table = screen.getByRole('table');
    const headerCells = [...table.querySelectorAll('thead th')] as HTMLElement[];
    const rowCells = [...table.querySelectorAll('tbody tr:first-child td')] as HTMLElement[];
    expect(rowCells).toHaveLength(headerCells.length);
    for (const width of [360, 640, 768, 1024, 1280]) {
      headerCells.forEach((th, index) => {
        expect(isVisible(rowCells[index].className, width), `Spalte ${index} bei ${width}`).toBe(isVisible(th.className, width));
      });
    }
  });

  it('Titel- und Künstlerzeilen sind abgeschnitten statt umzubrechen oder zu überlaufen', () => {
    render(<TrackTable tracks={[makeTrack('a', { title: 'x'.repeat(200) })]} title="Liste" />);
    const row = screen.getAllByRole('row')[1];
    expect(row.querySelectorAll('.truncate').length).toBeGreaterThanOrEqual(2);
  });

  it('die Quellenspalte hängt an der Breite der Tabelle (Container-Query), nicht am Fenster', () => {
    render(<TrackTable tracks={[makeTrack('a')]} title="Liste" />);
    const sources = ([...document.querySelectorAll('thead th')] as HTMLElement[]).find((th) => th.textContent === 'Quellen') as HTMLElement;
    // Ohne Container-Breite ist die Spalte aus; ab 900 px Tabellenbreite erscheint sie.
    expect(sources.className).toContain('hidden');
    expect(sources.className).toContain('@[900px]:table-cell');
    expect(sources.className).not.toContain('md:hidden');
    expect(isVisible(sources.className, 360)).toBe(false);
  });
});

describe('Kopfzeile', () => {
  it('bricht unter md um (flex-wrap), Suche und Gruppe sind schrumpfbar bzw. nicht schrumpfend', () => {
    render(<App />);
    const header = screen.getByTestId('app-header');
    expect(header.className).toContain('flex-wrap');
    expect(header.className).toContain('md:flex-nowrap');
    const search = header.querySelector('[role="searchbox"], input[type="search"]')?.closest('div.order-last') as HTMLElement;
    expect(search.className).toContain('min-w-0');
    expect(search.className).toContain('w-full');
    const group = within(header).getByRole('button', { name: 'Hinzufügen' }).closest('div.ml-auto') as HTMLElement;
    expect(group.className).toContain('shrink-0');
    // rechts nur Erscheinungsbild und +-Menü: zwei Knöpfe, kein Textknopf
    expect(within(group).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Erscheinungsbild/),
      'Hinzufügen',
    ]);
  });

  it('der Hauptbereich ist schrumpfbar (min-w-0) und die Seitenleiste verbreitert ihn nicht', () => {
    render(<App />);
    expect(screen.getByRole('main').className).toContain('min-w-0');
  });
});

describe('Tooltips am rechten Rand', () => {
  it('der Erscheinungsbild-Schalter (nahe am rechten Rand) richtet seinen Tooltip rechtsbündig aus: kein unsichtbarer Überstand', () => {
    render(<ThemeToggle />);
    const tip = screen.getByRole('tooltip', { hidden: true });
    expect(tip.className).toContain('right-0');
    expect(tip.className).not.toContain('left-1/2');
  });
});

describe('Seitenleiste als Kopfleiste (unter md)', () => {
  it('hat kein min-w-Hindernis und die Wortmarke erscheint erst ab sm', () => {
    render(<Sidebar activeView="library" onNavigate={() => undefined} onOpenSettings={() => undefined} settingsOpen={false} />);
    const aside = screen.getByRole('complementary');
    expect(aside.className).toContain('min-w-0');
    expect((screen.getByText('Coda').parentElement as HTMLElement).className).toContain('hidden');
  });
});

describe('Player-Leiste', () => {
  it('die rechte Spalte hat eine Mindestgröße (min-content) statt in die Mitte zu laufen und der Regler ist unter lg schmaler', () => {
    render(<PlayerBar onOpenQueue={() => undefined} />);
    const grid = screen.getByRole('contentinfo').querySelector('div.grid') as HTMLElement;
    expect(grid.className).toContain('md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(min-content,1fr)]');
    expect(grid.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    const volume = screen.getByLabelText('Lautstärke') as HTMLInputElement;
    expect(volume.className).toContain('w-20');
    expect(volume.className).toContain('lg:w-28');
  });
});

describe('Karussells und Absicherung', () => {
  it('das Alben-Karussell der Startseite zeigt keine Scrollleiste, bleibt aber scrollbar', () => {
    resetStore(['1', '2'].map((id) => makeTrack(id, { album: `Album ${id}`, artist: 'A' })));
    render(
      <HomeView onOpenPlaylist={() => undefined} onShowPlaylists={() => undefined} onShowAlbums={() => undefined} />,
    );
    const row = screen.getByRole('list', { name: 'Alben' });
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('no-scrollbar');
  });

  it('CSS: .no-scrollbar blendet die Leiste aus; body schneidet Seitwärts-Überlauf ab (nur body, nicht html/#root)', () => {
    expect(indexCss).toMatch(/\.no-scrollbar\s*\{[^}]*scrollbar-width:\s*none/);
    expect(indexCss).toContain('.no-scrollbar::-webkit-scrollbar');
    const bodyBlock = /\n {2}body \{([^}]*)\}/.exec(indexCss)?.[1] ?? '';
    expect(bodyBlock).toContain('overflow-x: hidden');
    const htmlBlock = /html,\s*body,\s*#root \{([^}]*)\}/.exec(indexCss)?.[1] ?? '';
    expect(htmlBlock).not.toContain('overflow');
  });
});

describe('Horizontale Reihen: kein horizontaler Seitenscroll', () => {
  /** Rand einer Klassenfamilie (`px-4`, `-mx-4`) je Breakpoint, in Tailwind-Einheiten (1 = 4 px). */
  const spacing = (className: string, prefix: 'px' | '-mx', width: number) => {
    const pattern = new RegExp(`^(?:(sm|md|lg|xl):)?${prefix}-(\\d+)$`);
    return Number(effective(className, pattern, width) ?? 0);
  };

  it('die Reihen auf Home gleichen den Rand der Seite aus (negativer Rand = Seitenrand) und scrollen nur selbst', () => {
    const first = makeTrack('a', { album: 'Eins' });
    resetStore([first, makeTrack('b', { album: 'Zwei', artist: 'Anna' })]);
    useCodaStore.getState().addToShelf(albumKey(first));
    useCodaStore.getState().createPlaylist('Mix');
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));
    const main = document.querySelector('main') as HTMLElement;
    const rows = Array.from(main.querySelectorAll<HTMLUListElement>('ul.no-scrollbar'));
    expect(rows).toHaveLength(3); // Im Regal, Alben, Playlists
    for (const row of rows) {
      expect(row.className).toContain('overflow-x-auto');
      for (const width of [360, 768, 1280]) {
        // Der Inhalt der Reihe beginnt am Seitenrand: px der Reihe = -mx der Reihe = px von main.
        expect(spacing(row.className, 'px', width), `px bei ${width}`).toBe(spacing(main.className, 'px', width));
        expect(spacing(row.className, '-mx', width), `-mx bei ${width}`).toBe(spacing(main.className, 'px', width));
      }
      // Kein Vorfahr zwischen Reihe und main klippt oder scrollt horizontal.
      for (let node = row.parentElement; node && node !== main; node = node.parentElement) {
        expect(node.className).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    }
  });

  it('die Reihe auf Home hat eigene Scrolllogik, aber keine Scrollleiste (no-scrollbar blendet sie aus)', () => {
    expect(indexCss).toMatch(/\.no-scrollbar\s*\{[^}]*scrollbar-width:\s*none/);
    expect(indexCss).toMatch(/\.no-scrollbar::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
  });
});
