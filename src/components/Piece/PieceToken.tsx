/**
 * PieceToken - the standard way to show a piece anywhere in the interface.
 * Renders the flat 2D piece (pieces/PieceArt), never a disc or letter.
 */
import type { PieceType, Player } from '../../types/game';
import { PieceArt } from '../../pieces/PieceArt';

interface PieceTokenProps {
  type: PieceType;
  owner: Player;
  /** CSS size of the square box the piece is drawn in, e.g. '2rem' or '100%'. */
  size?: string;
  className?: string;
  /** Protected by an active Warden shield (drawn with a small shield badge). */
  shielded?: boolean;
  /** Currently selected (drawn slightly lifted). */
  selected?: boolean;
  dimmed?: boolean;
  /** @deprecated Pieces are recognised by their silhouette; letters are no longer drawn. */
  showLetter?: boolean;
  /** @deprecated The flat pieces have no ground shadow; accepted and ignored. */
  shadow?: boolean;
}

export function PieceToken({
  type,
  owner,
  size = '100%',
  className = '',
  shielded = false,
  selected = false,
  dimmed = false,
}: PieceTokenProps) {
  return (
    <PieceArt
      type={type}
      owner={owner}
      size={size}
      className={className}
      shielded={shielded}
      selected={selected}
      dimmed={dimmed}
    />
  );
}
