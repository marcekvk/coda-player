/**
 * Symbol "Ins Regal legen": Bücherstapel (Library) mit kleinem Plus-Badge oben rechts; "im Regal" zeigt statt
 * des Plus einen Haken. Ein einzelnes SVG im Stil der lucide-Symbole (24er Raster, Strichstärke 2, `currentColor`).
 */
export function ShelfAddIcon({ onShelf = false, className = 'h-4 w-4' }: { onShelf?: boolean; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon="shelf-add"
      data-on-shelf={onShelf}
      className={className}
    >
      {/* Regal: die vier Buchrücken der lucide-Library, verkleinert unten links. */}
      <g transform="translate(1 6) scale(0.75)" strokeWidth="2.4">
        <path d="m16 6 4 14" />
        <path d="M12 6v14" />
        <path d="M8 8v12" />
        <path d="M4 4v16" />
      </g>
      {onShelf ? <path d="m14.5 6.5 2.5 2.5 5-5.5" /> : <path d="M18 2.5v7M14.5 6h7" />}
    </svg>
  );
}
