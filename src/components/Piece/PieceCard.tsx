/**
 * A small card over a hovered or keyboard-focused piece on either board: what
 * the piece is, how it moves and what it can do. It is placed above the piece,
 * or below its square when there is no room, and kept inside the board's width.
 * Screen readers get the same text from the square buttons' descriptions, so
 * the card itself is hidden from them.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { squareLabel } from '../../engine/board';
import { movementRule } from '../../engine/validation';
import { useGameStore } from '../../store/gameStore';
import { PIECE_NAMES, PLAYER_NAMES, PieceType, type Player, type Square } from '../../types/game';
import { pieceAbilityNote } from './pieceInfo';

/** Where to anchor a piece card, in pixels relative to the card's positioned container. */
export interface PieceCardAnchor {
  type: PieceType;
  owner: Player;
  square: Square;
  /** Centre x of the piece. */
  x: number;
  /** Top of the piece. */
  top: number;
  /** Bottom edge of its square. */
  bottom: number;
}

export function PieceCard({ anchor }: { anchor: PieceCardAnchor }) {
  const rules = useGameStore((s) => s.match.position.rules);
  const shieldReady = useGameStore((s) => s.match.position.shieldAvail[anchor.owner] === 1);
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(4, Math.min(anchor.x - w / 2, parent.clientWidth - w - 4));
    const above = anchor.top - h - 10;
    setPlace({ left, top: above >= 2 ? above : anchor.bottom + 8 });
  }, [anchor]);

  const note = pieceAbilityNote(anchor.type, anchor.type === PieceType.Warden ? shieldReady : undefined, rules);
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute z-20 w-[min(248px,calc(100%-8px))] rounded-[5px] border border-line-strong bg-elev-2 px-3 py-2 text-left shadow-[var(--shadow-2)]"
      style={place ? { left: place.left, top: place.top, animation: 'fade-in 140ms ease-out both' } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-fg">
          <span className={anchor.owner === 0 ? 'text-team-blue' : 'text-team-purple'}>{PLAYER_NAMES[anchor.owner]}</span>{' '}
          {PIECE_NAMES[anchor.type]}
        </span>
        <span className="num text-[11px] text-fg-3">{squareLabel(anchor.square)}</span>
      </div>
      <p className="mt-1 text-xs leading-snug text-fg-2">{movementRule(anchor.type, rules)}</p>
      {note && <p className="mt-1 text-xs leading-snug text-fg-3">{note}</p>}
    </div>
  );
}
