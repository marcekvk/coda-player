import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Tooltip } from './Tooltip';

describe('Tooltip', () => {
  it('rendert den Text mit role="tooltip" und verknüpft ihn per aria-describedby', () => {
    render(
      <Tooltip label="Zur Warteschlange">
        <button type="button" aria-label="Titel a zur Warteschlange hinzufügen">
          +
        </button>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toBe('Zur Warteschlange');
    const button = screen.getByLabelText('Titel a zur Warteschlange hinzufügen');
    expect(button.getAttribute('aria-describedby')).toBe(tooltip.id);
    expect(tooltip.id).not.toBe('');
  });

  it('behält ein vorhandenes aria-describedby bei', () => {
    render(
      <Tooltip label="Hinweis">
        <button type="button" aria-describedby="vorhanden">
          x
        </button>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(screen.getByRole('button').getAttribute('aria-describedby')).toBe(`vorhanden ${tooltip.id}`);
  });

  it('blockiert keine Klicks und lässt den Button klickbar', () => {
    let clicks = 0;
    render(
      <Tooltip label="Klick">
        <button type="button" onClick={() => (clicks += 1)}>
          Los
        </button>
      </Tooltip>,
    );
    expect(screen.getByRole('tooltip').className).toContain('pointer-events-none');
    fireEvent.click(screen.getByRole('button'));
    expect(clicks).toBe(1);
  });

  it('zeigt bei Hover und Tastaturfokus an (CSS-Varianten) mit kurzer Verzögerung', () => {
    render(
      <Tooltip label="Hinweis">
        <button type="button">x</button>
      </Tooltip>,
    );
    const { className } = screen.getByRole('tooltip');
    expect(className).toContain('group-hover/tip:opacity-100');
    expect(className).toContain('group-has-[:focus-visible]/tip:opacity-100');
    expect(className).toContain('delay-150');
  });

  it('blendet bei Escape aus und beim Verlassen wieder ein', () => {
    render(
      <Tooltip label="Hinweis">
        <button type="button">x</button>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Escape' });
    expect(tooltip.className).toContain('invisible');
    fireEvent.mouseLeave(tooltip.parentElement as HTMLElement);
    expect(tooltip.className).not.toContain('invisible');
  });

  it('decorative: kein aria-describedby, Bubble für Hilfstechnik verborgen', () => {
    render(
      <Tooltip label="Nur Maus" decorative>
        <span>Badge</span>
      </Tooltip>,
    );
    expect(screen.getByText('Badge').getAttribute('aria-describedby')).toBeNull();
    expect(screen.getByText('Nur Maus').getAttribute('aria-hidden')).toBe('true');
  });

  it('suppress: rendert nur das Kind ohne Tooltip', () => {
    render(
      <Tooltip label="Weg" suppress>
        <button type="button">x</button>
      </Tooltip>,
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByRole('button').getAttribute('aria-describedby')).toBeNull();
  });
});
