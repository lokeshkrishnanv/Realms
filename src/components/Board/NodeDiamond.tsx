/** The brass diamond set into an objective node on the 2D boards (flat, as on the 3D board). */
export function NodeDiamond({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden className={`pointer-events-none absolute ${className}`}>
      <path d="M5 0.5 L9.5 5 L5 9.5 L0.5 5 Z" fill="#c9a24f" stroke="#7a5a1c" strokeWidth="0.5" />
      <path d="M5 2.6 L7.4 5 L5 7.4 L2.6 5 Z" fill="#f1d58e" opacity="0.55" />
    </svg>
  );
}
