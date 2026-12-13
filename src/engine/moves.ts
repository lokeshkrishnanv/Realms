/**
 * Integer move encoding helpers. See `Move` in types/game.ts.
 */
import { MoveKind, type Move, type PieceType, type Square } from '../types/game';

export function encodeMove(from: Square, to: Square, kind: MoveKind = MoveKind.Normal): Move {
  return from | (to << 7) | (kind << 14);
}
export function moveFrom(m: Move): Square {
  return m & 127;
}
export function moveTo(m: Move): Square {
  return (m >> 7) & 127;
}
export function moveKind(m: Move): MoveKind {
  return ((m >>> 14) & 7) as MoveKind;
}
export function shieldMove(wardenSquare: Square): Move {
  return encodeMove(wardenSquare, wardenSquare, MoveKind.Shield);
}
/** Deploy a reserve piece of `type` on `sq` (see MoveKind.Recruit). */
export function recruitMove(type: PieceType, sq: Square): Move {
  return sq | (sq << 7) | (MoveKind.Recruit << 14) | (type << 17);
}
/** The piece type a recruitment deploys. */
export function recruitType(m: Move): PieceType {
  return ((m >>> 17) & 7) as PieceType;
}
/** The forced pass (only legal when no other action exists). */
export const PASS_MOVE: Move = encodeMove(0, 0, MoveKind.Pass);
/** Sentinel meaning "no move". */
export const NO_MOVE: Move = -1;
