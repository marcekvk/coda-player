import { describe, expect, it } from 'vitest';
import { isMenuActionId, isPlayPauseKey } from './useNativeMenu';

const keyOn = (target: Element | Window, init: KeyboardEventInit = { key: ' ' }) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe('isMenuActionId', () => {
  it('erkennt nur die eigenen Menü-IDs', () => {
    expect(isMenuActionId('play-pause')).toBe(true);
    expect(isMenuActionId('focus-search')).toBe(true);
    expect(isMenuActionId('quit')).toBe(false);
    expect(isMenuActionId(undefined)).toBe(false);
  });
});

describe('isPlayPauseKey', () => {
  it('Leertaste auf dem Seitenhintergrund steuert die Wiedergabe', () => {
    const event = keyOn(document.body);
    expect(isPlayPauseKey(event)).toBe(true);
  });

  it('in Textfeldern und auf Knöpfen bleibt die Leertaste bei ihrer Aufgabe', () => {
    const input = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(input, button);
    expect(isPlayPauseKey(keyOn(input))).toBe(false);
    expect(isPlayPauseKey(keyOn(button))).toBe(false);
    input.remove();
    button.remove();
  });

  it('in Dialogen und auf Reglern nicht', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const inner = document.createElement('div');
    dialog.append(inner);
    document.body.append(dialog);
    expect(isPlayPauseKey(keyOn(inner))).toBe(false);
    dialog.remove();
  });

  it('Modifikatoren, Wiederholung und andere Tasten lösen nichts aus', () => {
    expect(isPlayPauseKey(keyOn(document.body, { key: ' ', metaKey: true }))).toBe(false);
    expect(isPlayPauseKey(keyOn(document.body, { key: ' ', repeat: true }))).toBe(false);
    expect(isPlayPauseKey(keyOn(document.body, { key: 'a' }))).toBe(false);
  });
});
