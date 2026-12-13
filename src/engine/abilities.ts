/**
 * Special abilities: the Warden shield and the Shifter dimension shift.
 *
 * Warden shield (once per player per match):
 *  - Activating it consumes the player's turn. A player with two Wardens raises
 *    it around one of them; the single charge is shared.
 *  - Protects the Warden and every friendly piece on the eight surrounding squares,
 *    on the Warden's current dimension only.
 *  - Protected pieces cannot be captured by the opponent.
 *  - It expires as soon as the opponent completes their next move.
 *
 * Shifter dimension shift:
 *  - Moves the Shifter to the identical coordinate on the opposite board.
 *  - The destination must be empty; a shift never captures.
 */
import { ABILITY_NAMES, PieceType, type Ability, type Player, type Square } from '../types/game';
import { NUM_SQUARES, SHIELD_ZONE, isValidSquare, mirrorSquare, shieldZoneSquares, squareLabel } from './board';
import type { Position } from './gameState';
import { pieceCanReach } from './moveGeneration';

/* ------------------------------ Shield ------------------------------ */

export interface ShieldInfo {
  owner: Player;
  /** Square of the Warden when the shield was raised. */
  center: Square;
  /** Every square covered by the shield (centre + up to eight neighbours, same board). */
  zone: Square[];
}

/** The shield currently in effect, if any. */
export function getActiveShield(pos: Position): ShieldInfo | null {
  if (pos.shieldOwner < 0) return null;
  return {
    owner: pos.shieldOwner as Player,
    center: pos.shieldCenter,
    zone: shieldZoneSquares(pos.shieldCenter),
  };
}

/** True if `sq` lies inside the active shield owned by `owner`. */
export function isInShieldZone(pos: Position, sq: Square, owner: Player): boolean {
  return pos.shieldOwner === owner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + sq] === 1;
}

/**
 * True when the piece standing on `sq` cannot be captured by `attacker` because
 * it belongs to the other player and sits inside that player's active shield.
 */
export function isProtectedFrom(pos: Position, sq: Square, attacker: Player): boolean {
  const occ = pos.board[sq];
  if (occ < 0) return false;
  const owner = pos.pOwner[occ];
  if (owner === attacker) return false;
  return pos.shieldOwner === owner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + sq] === 1;
}

/** Ids of the pieces currently protected by the active shield. */
export function protectedPieces(pos: Position): number[] {
  if (pos.shieldOwner < 0) return [];
  const out: number[] = [];
  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pos.pSq[id];
    if (sq >= 0 && pos.pOwner[id] === pos.shieldOwner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + sq]) {
      out.push(id);
    }
  }
  return out;
}

export type ShieldCheck = { ok: true; wardenId: number; wardenSquare: Square } | { ok: false; reason: string };

/**
 * Why `player` cannot use `ability` yet under the recharge rule, or null when it
 * is ready (or there is no recharge rule).
 */
export function rechargeReason(pos: Position, player: Player, ability: Ability): string | null {
  const wait = pos.abilityWait(player, ability);
  if (wait === 0) return null;
  return `${ABILITY_NAMES[ability]} is recharging: each special ability can be used once every ${pos.abilityCooldown} of your moves. It is ready again after ${wait} more move${
    wait === 1 ? '' : 's'
  }.`;
}

/** Squares of `player`'s Wardens still on the boards, in the engine's piece order. */
export function wardenSquares(pos: Position, player: Player): Square[] {
  const out: Square[] = [];
  for (let id = 0; id < pos.pieceCount; id++) {
    if (pos.pSq[id] >= 0 && pos.pOwner[id] === player && pos.pType[id] === PieceType.Warden) out.push(pos.pSq[id]);
  }
  return out;
}

/** The id of `player`'s Warden on `from`, or (no square given) of their first Warden; -1 when there is none. */
function shieldWarden(pos: Position, player: Player, from?: Square): number {
  if (from === undefined) return pos.findPiece(player, PieceType.Warden);
  if (!isValidSquare(from)) return -1;
  const id = pos.board[from];
  return id >= 0 && pos.pOwner[id] === player && pos.pType[id] === PieceType.Warden ? id : -1;
}

/**
 * Can `player` raise their Warden shield right now, around the Warden on
 * `from`? Without a square, around their first Warden (the only one, unless
 * the setup gives them two).
 */
export function checkShieldActivation(pos: Position, player: Player = pos.turn, from?: Square): ShieldCheck {
  if (player !== pos.turn) return { ok: false, reason: "You can only activate the shield on your own turn." };
  if (!pos.shieldAvail[player]) {
    return { ok: false, reason: 'Your Warden shield has already been used this match (one activation per player).' };
  }
  const recharging = rechargeReason(pos, player, 1);
  if (recharging) return { ok: false, reason: recharging };
  const any = pos.findPiece(player, PieceType.Warden);
  if (any < 0) {
    const had = pos.initialSetup.pieces.filter((p) => p.owner === player && p.type === PieceType.Warden).length;
    const lost = had > 1 ? 'Both your Wardens have been captured' : 'Your Warden has been captured';
    return { ok: false, reason: `${lost}, so the shield can no longer be raised.` };
  }
  const wardenId = shieldWarden(pos, player, from);
  if (wardenId < 0) {
    return { ok: false, reason: `The shield is raised by one of your Wardens, and none stands on ${isValidSquare(from!) ? squareLabel(from!) : 'that square'}.` };
  }
  return { ok: true, wardenId, wardenSquare: pos.pSq[wardenId] };
}

/** The squares a shield would cover if `player` raised it now around the Warden on `from` (default: their first Warden). */
export function previewShieldZone(pos: Position, player: Player = pos.turn, from?: Square): Square[] {
  const wardenId = shieldWarden(pos, player, from);
  return wardenId < 0 ? [] : shieldZoneSquares(pos.pSq[wardenId]);
}

/* ------------------------------ Shift ------------------------------- */

/** Destination of a dimension shift from `sq`. */
export function shiftDestination(sq: Square): Square {
  return mirrorSquare(sq);
}

/**
 * True if the piece with this id may shift now (movement-wise): a Shifter whose
 * mirror square is empty, or - under the Shifter-gate rule - any piece standing
 * next to its own Shifter whose mirror square is empty.
 */
export function canShift(pos: Position, pieceId: number): boolean {
  const sq = pos.pSq[pieceId];
  if (sq < 0) return false;
  return pieceCanReach(pos, pieceId, mirrorSquare(sq));
}
