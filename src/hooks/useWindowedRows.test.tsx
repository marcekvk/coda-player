import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { WINDOW_OVERSCAN_ROWS, useWindowedRows } from './useWindowedRows';

const ROW = 50;

function Probe({ count, enabled = true, container = true, onRange }: { count: number; enabled?: boolean; container?: boolean; onRange: (range: { start: number; end: number }) => void }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const range = useWindowedRows({ count, rowHeight: ROW, enabled, anchorRef, ...(container ? { scrollRef } : {}) });
  onRange(range);
  return (
    <div ref={scrollRef} data-testid="scroll">
      <div ref={anchorRef} data-testid="anchor" />
    </div>
  );
}

/** Legt fest, wo der Anker im Container liegt: `scrolled` px über dem oberen Rand des Containers hinaus gescrollt. */
function layout(scroll: HTMLElement, anchor: HTMLElement, scrolled: number, viewHeight: number) {
  Object.defineProperty(scroll, 'clientHeight', { value: viewHeight, configurable: true });
  scroll.getBoundingClientRect = () => ({ top: 100, bottom: 100 + viewHeight, height: viewHeight, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON: () => ({}) });
  anchor.getBoundingClientRect = () => ({ top: 100 - scrolled, bottom: 0, height: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) });
}

describe('useWindowedRows mit eigenem Scroll-Container', () => {
  it('bestimmt den Ausschnitt aus Scrollposition und Höhe des Containers, nicht des Fensters', () => {
    let range = { start: -1, end: -1 };
    const { getByTestId } = render(<Probe count={1000} onRange={(r) => (range = r)} />);
    const scroll = getByTestId('scroll');
    layout(scroll, getByTestId('anchor'), 0, 500);
    act(() => {
      scroll.dispatchEvent(new Event('scroll'));
    });
    expect(range.start).toBe(0);
    expect(range.end).toBeGreaterThanOrEqual(10 + WINDOW_OVERSCAN_ROWS);
    expect(range.end).toBeLessThan(30);

    layout(scroll, getByTestId('anchor'), 5000, 500); // 100 Zeilen weiter unten
    act(() => {
      scroll.dispatchEvent(new Event('scroll'));
    });
    expect(range.start).toBeGreaterThanOrEqual(100 - WINDOW_OVERSCAN_ROWS - 5);
    expect(range.start).toBeLessThanOrEqual(100);
    expect(range.end).toBeGreaterThan(110);
    expect(range.end).toBeLessThan(130);
  });

  it('ausgeschaltet liefert er immer alle Zeilen', () => {
    let range = { start: -1, end: -1 };
    render(<Probe count={40} enabled={false} onRange={(r) => (range = r)} />);
    expect(range).toEqual({ start: 0, end: 40 });
  });
});
