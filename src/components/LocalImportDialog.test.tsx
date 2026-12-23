import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { fakeBridge } from '../test/localSources';
import { resetStore } from '../test/fixtures';
import { setLocalBridge } from '../localSources/scanService';
import { LocalImportDialog } from './LocalImportDialog';

let bridge: ReturnType<typeof fakeBridge>;

beforeEach(() => {
  resetStore([]);
  useProfileStore.setState({ libraryPath: '' });
  bridge = fakeBridge();
  bridge.importFiles.mockResolvedValue([]);
  setLocalBridge(bridge);
});

describe('LocalImportDialog', () => {
  it('ohne Musikordner sind Kopieren und Verschieben gesperrt, Verbinden ist vorgewählt', () => {
    render(<LocalImportDialog paths={['/a/x.mp3']} onClose={() => undefined} onDone={() => undefined} />);
    expect((screen.getByRole('radio', { name: /Verbinden/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: /In den Musikordner kopieren/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /In den Musikordner verschieben/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Musikordner festlegen' })).toBeTruthy();
  });

  it('mit Musikordner ist Kopieren wählbar und reicht die Wahl an den Import weiter', async () => {
    useProfileStore.setState({ libraryPath: '/Users/me/Musik' });
    const onDone = vi.fn();
    render(<LocalImportDialog paths={['/a/x.mp3']} onClose={() => undefined} onDone={onDone} />);
    fireEvent.click(screen.getByRole('radio', { name: /In den Musikordner kopieren/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(bridge.importFiles).toHaveBeenCalledWith(['/a/x.mp3'], 'copy', '/Users/me/Musik');
  });
});
