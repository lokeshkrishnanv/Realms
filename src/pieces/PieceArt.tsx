/**
 * Draws one piece of the flat 2D set (pieces/flatSet) as inline SVG.
 *
 * Used everywhere a piece appears outside the optional 3D board, and for the 2D
 * board itself. Flat by design, like a good online chess set: solid fills and
 * outlines only, with no gradients, filters or shadows. Each piece is drawn in
 * two passes: first the silhouette underlay (Blue's dark contour, Purple's pale
 * rim), then every part back to front.
 */
import { memo, type ReactElement } from 'react';
import { PIECE_NAMES, PLAYER_NAMES, type PieceType, type Player } from '../types/game';
import {
  FLAT_OUTLINE,
  FLAT_PALETTES,
  FLAT_PIECES,
  FLAT_RIM,
  FLAT_RIM_DISPLAY,
  FLAT_SHIELD_BADGE,
  FLAT_VIEWBOX,
  type FlatPalette,
  type FlatPart,
} from './flatSet';

/** Pieces given an absolute size of at least this many pixels use the lighter display contour. */
const DISPLAY_MIN_PX = 80;
/** How far a selected piece is lifted, in viewBox units. */
const SELECTED_LIFT = 4;
const DIMMED_OPACITY = 0.45;

/** The size in pixels when it is absolute (px or rem), otherwise null (for example '100%' on a board square). */
function absolutePx(size: string): number | null {
  const m = /^\s*(\d*\.?\d+)\s*(px|rem)\s*$/i.exec(size);
  if (!m) return null;
  return Number(m[1]) * (m[2].toLowerCase() === 'rem' ? 16 : 1);
}

/** The underlays of the silhouette parts first, then every part in order. */
function drawParts(parts: readonly FlatPart[], pal: FlatPalette, rim: number, key: string): ReactElement[] {
  const out: ReactElement[] = [];
  parts.forEach((p, i) => {
    if (!p.silhouette) return;
    out.push(
      <path
        key={`${key}u${i}`}
        d={p.d}
        fill="none"
        stroke={pal.hi}
        strokeWidth={(p.width ?? FLAT_OUTLINE) + 2 * rim}
        strokeLinecap={p.cap}
      />,
    );
  });
  parts.forEach((p, i) => {
    out.push(
      <path
        key={`${key}p${i}`}
        d={p.d}
        fill={p.fill ? pal[p.fill] : 'none'}
        stroke={p.stroke ? pal[p.stroke] : undefined}
        strokeWidth={p.stroke ? (p.width ?? FLAT_OUTLINE) : undefined}
        strokeLinecap={p.cap}
      />,
    );
  });
  return out;
}

/** The drawn paths only depend on the piece, the team and the contour weight, so they are built once. */
const drawn = new Map<string, ReactElement[]>();
function art(parts: readonly FlatPart[], owner: Player, display: boolean, key: string): ReactElement[] {
  const id = `${key}-${owner}-${display ? 'd' : 'b'}`;
  let els = drawn.get(id);
  if (!els) {
    els = drawParts(parts, FLAT_PALETTES[owner], display ? FLAT_RIM_DISPLAY : FLAT_RIM, key);
    drawn.set(id, els);
  }
  return els;
}

export interface PieceArtProps {
  type: PieceType;
  owner: Player;
  /** CSS size of the square box the piece is drawn in. */
  size?: string;
  className?: string;
  /** Mark the piece as protected by an active shield (a small shield badge, lower left). */
  shielded?: boolean;
  /** Lift the piece slightly (selected). */
  selected?: boolean;
  /** Draw the piece faded. */
  dimmed?: boolean;
  /** Accessible label (defaults to "Blue Core" etc.). Pass null to hide from assistive tech. */
  label?: string | null;
}

function PieceArtImpl({
  type,
  owner,
  size = '100%',
  className = '',
  shielded = false,
  selected = false,
  dimmed = false,
  label,
}: PieceArtProps) {
  const px = absolutePx(size);
  const display = px !== null && px >= DISPLAY_MIN_PX;
  const name = label === undefined ? `${PLAYER_NAMES[owner]} ${PIECE_NAMES[type]}${shielded ? ', shielded' : ''}` : label;

  return (
    <svg
      viewBox={FLAT_VIEWBOX}
      width={size}
      height={size}
      className={className}
      style={dimmed ? { opacity: DIMMED_OPACITY } : undefined}
      preserveAspectRatio="xMidYMid meet"
      role={name ? 'img' : undefined}
      aria-label={name ?? undefined}
      aria-hidden={name ? undefined : true}
      data-piece={`${PLAYER_NAMES[owner]} ${PIECE_NAMES[type]}`.toLowerCase()}
    >
      {name && <title>{name}</title>}
      <g
        transform={selected ? `translate(0 ${-SELECTED_LIFT})` : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {art(FLAT_PIECES[type], owner, display, `t${type}`)}
        {shielded && art(FLAT_SHIELD_BADGE, owner, display, 'shield')}
      </g>
    </svg>
  );
}

export const PieceArt = memo(PieceArtImpl);
