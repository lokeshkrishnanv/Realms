import { memo } from 'react';
import { FILE_LETTERS, dimOf, fileOf, makeSquare, rankOf } from '../../engine/board';
import type { PieceView, Position } from '../../engine/gameState';
import { DIMENSION_NAMES, type Dimension, type PieceType, type Player, type Square } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { NodeDiamond } from './NodeDiamond';

export interface MiniBoardProps {
  /** Position to render (pieces + objectives are read from it)... */
  position?: Position;
  /** ...or an explicit list of pieces (e.g. for rule diagrams). */
  pieces?: { type: PieceType; owner: Player; square: Square }[];
  /** Objective squares to mark (defaults to the position's objectives). */
  objectives?: Square[];
  dimension: Dimension;
  /** Rotate 180 degrees (Purple's perspective). */
  flipped?: boolean;
  /** Squares to tint (e.g. last move). */
  highlight?: Square[];
  /** Squares to mark with a dot (e.g. legal destinations in a diagram). */
  dots?: Square[];
  /** Squares to mark with a cross (e.g. blocked squares in a diagram). */
  crosses?: Square[];
  /** Squares to tint as a shield zone. */
  zone?: Square[];
  zoneOwner?: Player;
  showCoordinates?: boolean;
  showTitle?: boolean;
  className?: string;
}

/**
 * Board-surface colours shared with the play board (Board.tsx). They sit on the
 * board's own squares, which look the same in both themes, so they are fixed
 * values rather than theme tokens.
 */
const INK = {
  0: { last: 'bg-[#f0cf7a]/35', dot: 'bg-[#1f3550]/55', cross: 'text-[#a33a28]', coord: 'text-[#3d5066]/70', title: 'text-[#4a3a22]' },
  1: { last: 'bg-[#f0cf7a]/25', dot: 'bg-[#f2e9ff]/60', cross: 'text-[#ffb4a1]', coord: 'text-[#f2e9ff]/55', title: 'text-[#d9cfe6]' },
} as const;

/**
 * A static, non-interactive board for diagrams, analysis and spectating.
 * Renders pieces from a Position or an explicit list. Never applies rules.
 */
function MiniBoardImpl({
  position,
  pieces,
  objectives,
  dimension,
  flipped = false,
  highlight = [],
  dots = [],
  crosses = [],
  zone = [],
  zoneOwner = 0,
  showCoordinates = true,
  showTitle = true,
  className = '',
}: MiniBoardProps) {
  const pieceList: PieceView[] =
    pieces?.map((p, i) => ({ id: i, type: p.type, owner: p.owner, square: p.square })) ??
    position?.livePieces() ??
    [];
  const objs = objectives ?? (position ? Array.from(position.objectives) : []);
  const bySquare = new Map<Square, PieceView>();
  for (const p of pieceList) if (dimOf(p.square) === dimension) bySquare.set(p.square, p);
  const hl = new Set(highlight);
  const dotSet = new Set(dots);
  const crossSet = new Set(crosses);
  const zoneSet = new Set(zone);
  const surface = dimension === 0;
  const ink = INK[dimension];

  const rows = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flipped ? 7 - col : col;
      const rank = flipped ? row : 7 - row;
      const sq = makeSquare(dimension, file, rank);
      const dark = (file + rank) % 2 === 0;
      const p = bySquare.get(sq);
      rows.push(
        <div
          key={sq}
          className={`relative ${surface ? (dark ? 'sq-surface-dark' : 'sq-surface-light') : dark ? 'sq-shadow-dark' : 'sq-shadow-light'}`}
        >
          {hl.has(sq) && <span className={`absolute inset-0 ${ink.last}`} />}
          {zoneSet.has(sq) && (
            <span
              className={`absolute inset-0 ring-[1.5px] ring-inset ${zoneOwner === 0 ? 'bg-team-blue/25 ring-team-blue/80' : 'bg-team-purple/25 ring-team-purple/80'}`}
            />
          )}
          {objs.includes(sq) && (
            <>
              <span className="objective-node absolute inset-[8%]" />
              <NodeDiamond className={p ? 'left-[5%] top-[5%] h-[18%] w-[18%]' : 'left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2'} />
            </>
          )}
          {p && (
            <span className="absolute inset-0">
              <PieceToken type={p.type} owner={p.owner} showLetter={false} />
            </span>
          )}
          {dotSet.has(sq) && (
            <span className="absolute inset-0 grid place-items-center">
              <span className={`h-[28%] w-[28%] rounded-full ${ink.dot}`} />
            </span>
          )}
          {crossSet.has(sq) && (
            <span className={`absolute inset-0 grid place-items-center text-[clamp(8px,1.6vmin,16px)] font-black ${ink.cross}`}>
              x
            </span>
          )}
          {showCoordinates && col === 0 && (
            <span className={`pointer-events-none absolute left-[4%] top-[2%] text-[7px] font-semibold leading-none sm:text-[8px] ${ink.coord}`}>
              {rank + 1}
            </span>
          )}
          {showCoordinates && row === 7 && (
            <span className={`pointer-events-none absolute bottom-[1%] right-[3%] text-[7px] font-semibold leading-none sm:text-[8px] ${ink.coord}`}>
              {FILE_LETTERS[file]}
            </span>
          )}
        </div>,
      );
    }
  }

  return (
    <div className={`${surface ? 'board-frame-surface' : 'board-frame-shadow'} rounded-[6px] p-1.5 ${className}`}>
      {showTitle && (
        <div className={`mb-1 px-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${ink.title}`}>{DIMENSION_NAMES[dimension]}</div>
      )}
      <div className="grid aspect-square w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-[2px]">{rows}</div>
    </div>
  );
}

export const MiniBoard = memo(MiniBoardImpl);

/** Convenience for diagrams: the squares a coordinate list refers to on one board. */
export function squaresOf(dimension: Dimension, coords: string[]): Square[] {
  return coords.map((c) => makeSquare(dimension, c.toUpperCase().charCodeAt(0) - 65, Number(c.slice(1)) - 1));
}

export { fileOf, rankOf };
