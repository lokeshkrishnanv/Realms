/**
 * Drag-and-drop for pieces (in addition to click-to-move), chess.com style:
 * press on one of your pieces and drag it - its legal destinations light up,
 * the square under the pointer is highlighted, and dropping on a square
 * attempts the move through the engine (illegal drops are explained, dropping
 * back or off the board simply cancels). Works with mouse, pen and touch, and
 * across boards (drag a Shifter onto the other board to shift).
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useDragStore } from '../../store/dragStore';
import { useGameStore } from '../../store/gameStore';
import type { PieceType, Player, Square } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';

interface Session {
  pointerId: number;
  from: Square;
  startX: number;
  startY: number;
  active: boolean;
  size: number;
  type: PieceType;
  owner: Player;
}

/** Distance in px the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 6;

function squareAt(x: number, y: number): Square | null {
  const el = document.elementFromPoint(x, y);
  const btn = el?.closest?.('button[data-square]');
  return btn ? Number(btn.getAttribute('data-square')) : null;
}

export function usePieceDrag(getSquareSize: () => number): {
  onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>, sq: Square) => void;
  /** True (once) if the click that follows a completed drag should be ignored. */
  consumeClick: () => boolean;
  /** Can the piece on `sq` be dragged right now? */
  canDrag: (sq: Square) => boolean;
  ghost: ReactNode;
} {
  const session = useRef<Session | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const [ghost, setGhost] = useState<{ type: PieceType; owner: Player; size: number } | null>(null);
  const listeners = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: (e: PointerEvent) => void } | null>(
    null,
  );

  if (!listeners.current) {
    const detach = () => {
      window.removeEventListener('pointermove', l.move);
      window.removeEventListener('pointerup', l.up);
      window.removeEventListener('pointercancel', l.cancel);
    };
    const finish = () => {
      session.current = null;
      setGhost(null);
      useDragStore.setState({ from: null, hover: null });
      detach();
    };
    const l = {
      move(e: PointerEvent) {
        const s = session.current;
        if (!s || e.pointerId !== s.pointerId) return;
        pointer.current = { x: e.clientX, y: e.clientY };
        if (!s.active) {
          if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) < DRAG_THRESHOLD) return;
          s.active = true;
          useGameStore.getState().selectPiece(s.from);
          useDragStore.setState({ from: s.from, hover: null });
          setGhost({ type: s.type, owner: s.owner, size: s.size });
        }
        const g = ghostRef.current;
        if (g) g.style.transform = `translate(${e.clientX - s.size / 2}px, ${e.clientY - s.size / 2}px)`;
        const hover = squareAt(e.clientX, e.clientY);
        if (hover !== useDragStore.getState().hover) useDragStore.setState({ hover });
      },
      up(e: PointerEvent) {
        const s = session.current;
        if (!s || e.pointerId !== s.pointerId) return;
        const wasActive = s.active;
        finish();
        if (!wasActive) return; // a plain click - the click handler takes it from here
        suppressClick.current = true;
        setTimeout(() => {
          suppressClick.current = false;
        }, 0);
        const to = squareAt(e.clientX, e.clientY);
        if (to === null || to === s.from) return; // dropped back or off the boards: snap back
        const store = useGameStore.getState();
        const occ = store.match.position.board[to];
        if (occ >= 0 && store.match.position.pOwner[occ] === store.humanColor) {
          store.selectPiece(to); // dropped on another of your pieces: select it instead
          return;
        }
        store.attemptMove(s.from, to);
      },
      cancel(e: PointerEvent) {
        const s = session.current;
        if (!s || e.pointerId !== s.pointerId) return;
        finish();
      },
    };
    listeners.current = l;
  }

  // Never leave listeners behind if the board unmounts mid-drag.
  useEffect(() => {
    const l = listeners.current!;
    return () => {
      window.removeEventListener('pointermove', l.move);
      window.removeEventListener('pointerup', l.up);
      window.removeEventListener('pointercancel', l.cancel);
      if (session.current?.active) useDragStore.setState({ from: null, hover: null });
      session.current = null;
    };
  }, []);

  const canDrag = (sq: Square): boolean => {
    const s = useGameStore.getState();
    const pos = s.match.position;
    const occ = pos.board[sq];
    // Any turn: during the AI's, dropping the piece plans the move for the start of yours.
    return !s.match.result && occ >= 0 && pos.pOwner[occ] === s.humanColor;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, sq: Square) => {
    if (e.button !== 0 || !e.isPrimary || session.current || !canDrag(sq)) return;
    const pos = useGameStore.getState().match.position;
    const occ = pos.board[sq];
    session.current = {
      pointerId: e.pointerId,
      from: sq,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      size: getSquareSize(),
      type: pos.pType[occ] as PieceType,
      owner: pos.pOwner[occ] as Player,
    };
    pointer.current = { x: e.clientX, y: e.clientY };
    const l = listeners.current!;
    window.addEventListener('pointermove', l.move);
    window.addEventListener('pointerup', l.up);
    window.addEventListener('pointercancel', l.cancel);
  };

  const consumeClick = () => {
    if (!suppressClick.current) return false;
    suppressClick.current = false;
    return true;
  };

  const ghostNode = ghost ? (
    <div
      ref={ghostRef}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[60]"
      style={{
        width: ghost.size,
        height: ghost.size,
        transform: `translate(${pointer.current.x - ghost.size / 2}px, ${pointer.current.y - ghost.size / 2}px)`,
      }}
    >
      <div className="h-full w-full scale-110">
        <PieceToken type={ghost.type} owner={ghost.owner} selected />
      </div>
    </div>
  ) : null;

  return { onPointerDown, consumeClick, canDrag, ghost: ghostNode };
}
