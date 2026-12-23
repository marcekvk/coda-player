/** Statusmeldung nach dem Ablegen von Titeln auf eine Playlist; ohne Text nur für Screenreader vorhanden. */
export function DropMessage({ message }: { message: string | null }) {
  return (
    <p role="status" className={message ? 'mt-2 text-xs text-coda-textMuted' : 'sr-only'}>
      {message}
    </p>
  );
}
