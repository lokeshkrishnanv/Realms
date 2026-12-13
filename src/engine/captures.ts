/**
 * Capture rules.
 *
 *  - A piece captures by landing on a square occupied by an enemy piece.
 *  - Captured pieces are removed permanently.
 *  - Dimension shifts never capture (their destination must be empty).
 *  - Pieces protected by an active Warden shield cannot be captured.
 */
import { MoveKind, type Move, type Player, type Square } from '../types/game';
import { NUM_SQUARES, SHIELD_ZONE } from './board';
import type { Position } from './gameState';
import { moveKind, moveTo } from './moves';

/**
 * Could a piece of `attacker` legally finish its move on `sq` as far as the
 * occupant is concerned? (Empty squares and unprotected enemy pieces: yes;
 * friendly pieces and shield-protected enemies: no.) Movement patterns are
 * checked elsewhere.
 */
export function canLandOn(pos: Position, attacker: Player, sq: Square): boolean {
  const occ = pos.board[sq];
  if (occ < 0) return true;
  const owner = pos.pOwner[occ];
  if (owner === attacker) return false;
  return !(pos.shieldOwner === owner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + sq] === 1);
}

/** True if `attacker` may capture the piece on `sq` (enemy piece, not shielded). */
export function canCaptureAt(pos: Position, attacker: Player, sq: Square): boolean {
  const occ = pos.board[sq];
  return occ >= 0 && pos.pOwner[occ] !== attacker && canLandOn(pos, attacker, sq);
}

/** Id of the piece that `m` would capture in `pos`, or -1. */
export function capturedBy(pos: Position, m: Move): number {
  if (moveKind(m) !== MoveKind.Normal) return -1;
  return pos.board[moveTo(m)];
}

/** True if the (legal) move captures something. */
export function isCapture(pos: Position, m: Move): boolean {
  return capturedBy(pos, m) >= 0;
}
