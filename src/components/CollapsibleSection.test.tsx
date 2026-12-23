import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { CollapsibleSection } from './CollapsibleSection';

const renderSection = (
  props: Partial<Omit<Parameters<typeof CollapsibleSection>[0], 'children'>> = {},
  content: ReactNode = <button type="button">Innerer Knopf</button>,
) =>
  render(
    <CollapsibleSection id="demo" title="Demo" summary="3 Platten" description="Erklärung der Funktion." {...props}>
      {content}
    </CollapsibleSection>,
  );

describe('CollapsibleSection', () => {
  it('zugeklappt (Standard): Titel und Kurzstatus sichtbar, Erklärung und Inhalt verborgen', () => {
    renderSection();
    const header = screen.getByRole('button', { name: 'Demo' });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('heading', { name: 'Demo' })).toBeTruthy();
    expect(screen.getByTestId('demo-summary').textContent).toBe('3 Platten');
    expect(screen.queryByRole('button', { name: 'Innerer Knopf' })).toBeNull();
    const panel = document.getElementById(header.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(panel.id).toBe('demo-panel');
    expect(panel.hidden).toBe(true);
  });

  it('der Knopf klappt auf und zu; aria-expanded folgt, die Erklärung wird sichtbar', () => {
    renderSection();
    const header = screen.getByRole('button', { name: 'Demo' });
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Erklärung der Funktion.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Innerer Knopf' })).toBeTruthy();
    expect((document.getElementById('demo-panel') as HTMLElement).hidden).toBe(false);
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Innerer Knopf' })).toBeNull();
  });

  it('der Inhalt bleibt beim Zuklappen eingehängt (Zustand geht nicht verloren)', () => {
    renderSection({}, <input aria-label="Feld" defaultValue="" />);
    const header = screen.getByRole('button', { name: 'Demo' });
    fireEvent.click(header);
    fireEvent.change(screen.getByLabelText('Feld'), { target: { value: 'abc' } });
    fireEvent.click(header);
    fireEvent.click(header);
    expect((screen.getByLabelText('Feld') as HTMLInputElement).value).toBe('abc');
  });

  it('defaultOpen klappt zu Beginn auf', () => {
    renderSection({ defaultOpen: true });
    expect(screen.getByRole('button', { name: 'Demo' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Innerer Knopf' })).toBeTruthy();
  });

  it('der Knopf heißt nach dem Titel; der Kurzstatus ist seine Beschreibung; Chevron ist dekorativ', () => {
    const { container } = renderSection();
    const header = screen.getByRole('button', { name: 'Demo' });
    expect(header.getAttribute('aria-describedby')).toBe('demo-summary');
    expect(header.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Chevron rechts: das Symbol ist das letzte Kind der Kopfzeile.
    expect(header.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(container.querySelector('section')?.getAttribute('aria-labelledby')).toBe('demo-heading');
  });

  it('ohne Kurzstatus und Erklärung: keine leeren Elemente', () => {
    renderSection({ summary: undefined, description: undefined });
    const header = screen.getByRole('button', { name: 'Demo' });
    expect(header.hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByTestId('demo-summary')).toBeNull();
    fireEvent.click(header);
    expect(document.querySelector('#demo-panel p')).toBeNull();
  });
});
