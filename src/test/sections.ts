import { fireEvent, screen } from '@testing-library/react';

/** Klappt den zugeklappten Profilabschnitt mit diesem Titel auf (tut nichts, wenn er schon offen ist). */
export function expandSection(title: string | RegExp): HTMLElement {
  const button = screen.getByRole('button', { name: title });
  if (button.getAttribute('aria-expanded') === 'false') {
    fireEvent.click(button);
  }
  return button;
}

/** Klappt alle zugeklappten Abschnitte auf (für Tests, die an Inhalte der Abschnitte wollen). */
export function expandAllSections(): void {
  for (const button of screen.queryAllByRole('button', { expanded: false })) {
    if (button.getAttribute('aria-controls')?.endsWith('-panel')) {
      fireEvent.click(button);
    }
  }
}
