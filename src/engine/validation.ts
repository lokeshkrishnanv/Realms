/**
 * Move validation with human-readable explanations.
 *
 * Legality itself is decided exclusively by moveGeneration.ts; this module only
 * checks a requested action against the generated legal set and, when it is not
 * there, diagnoses *why* so the UI can explain the rule that was broken.
 */
import {
  Ability,
  DIMENSION_NAMES,
  MoveKind,
  PIECE_NAMES,
  PLAYER_NAMES,
  PieceType,
  type Move,
  type RulesConfig,
  type Square,
} from '../types/game';
import { TOWER_RANGE, dimOf, fileOf, isValidSquare, mirrorSquare, pushDestination, rankOf, sameDimension, squareLabel, coordName } from './board';
import { checkShieldActivation, isProtectedFrom, rechargeReason } from './abilities';
import type { Position } from './gameState';
import { besideOwnShifter, getLegalMoves, isLegalMove, moveFor } from './moveGeneration';
import { PASS_MOVE, encodeMove, moveFrom, moveKind, moveTo, recruitMove, recruitType, shieldMove } from './moves';
import { inDeploymentZone, resolveRecruitment, zoneRuleText } from './recruitment';

export type ActionRequest =
  | { type: 'move'; from: Square; to: Square }
  /** A Ram on `from` pushes the adjacent enemy on `target` one square back. */
  | { type: 'push'; from: Square; target: Square }
  /** Raise the shield around the Warden on `from` (default: the player's first Warden). */
  | { type: 'shield'; from?: Square }
  /** Deploy a piece of `pieceType` from the reserve onto `to` (rules with recruitment). */
  | { type: 'recruit'; pieceType: PieceType; to: Square }
  | { type: 'pass' };

/**
 * The square between a Ram on `from` and `dest` two squares away in a straight
 * line - the piece a push from `from` would drive onto `dest` - or -1 when
 * `dest` is not two squares away in one of the eight directions.
 */
export function pushTargetTowards(from: Square, dest: Square): Square {
  if (!sameDimension(from, dest)) return -1;
  const df = fileOf(dest) - fileOf(from);
  const dr = rankOf(dest) - rankOf(from);
  if (Math.abs(df) % 2 || Math.abs(dr) % 2 || Math.abs(df) > 2 || Math.abs(dr) > 2 || (df === 0 && dr === 0)) return -1;
  return (from & 64) | ((rankOf(from) + dr / 2) << 3) | (fileOf(from) + df / 2);
}

/** Validate deploying a reserve piece of `type` on `to`, explaining any refusal. */
export function validateRecruit(pos: Position, type: number, to: Square): ValidationResult {
  const rules = resolveRecruitment(pos.rules.recruitment);
  if (!rules) return illegal('These rules have no recruitment: captured pieces cannot be deployed again.');
  if (!Number.isInteger(type) || type < 0 || type > PieceType.Ram) return illegal('Unknown piece type.');
  if (!isValidSquare(to)) return illegal('That square is not on either board.');
  const us = pos.turn;
  if (pos.reserveTotal(us) === 0) return illegal('Your reserve is empty: capture an enemy piece first, then you can recruit it.');
  if (pos.reserveCount(us, type as PieceType) === 0) return illegal(`There is no ${PIECE_NAMES[type]} in your reserve to recruit.`);
  if (!rules.types.includes(type as PieceType)) return illegal(`A ${PIECE_NAMES[type]} cannot be recruited under these rules.`);
  const m = recruitMove(type as PieceType, to);
  if (isLegalMove(pos, m)) return { legal: true, move: m };
  if (!inDeploymentZone(to, us, rules.zoneRanks)) return illegal(zoneRuleText(us, rules));
  if (pos.board[to] >= 0) return illegal(`${squareLabel(to)} is occupied. A recruit is deployed onto an empty square.`);
  if (pos.objMask[to] && !rules.onNodes) return illegal('A recruit cannot be deployed directly onto an objective node.');
  if (rules.sameBoard && pos.reserveOn(us, type as PieceType, dimOf(to)) === 0) {
    const other = DIMENSION_NAMES[dimOf(to) ^ 1];
    return illegal(
      `Your ${PIECE_NAMES[type]} was captured on the ${other}, so it can only be deployed on the ${other}: a recruit returns to the board where it was taken.`,
    );
  }
  return illegal('That recruitment is not legal in the current position.');
}

function validatePush(pos: Position, from: Square, target: Square): ValidationResult {
  if (!isValidSquare(from) || !isValidSquare(target)) return illegal('That square is not on either board.');
  const id = pos.board[from];
  if (id < 0 || pos.pType[id] !== PieceType.Ram) return illegal('Only a Ram can push.');
  if (pos.pOwner[id] !== pos.turn) return illegal(`That Ram belongs to ${PLAYER_NAMES[pos.pOwner[id]]}. It is ${PLAYER_NAMES[pos.turn]}'s turn.`);
  const m = encodeMove(from, target, MoveKind.Push);
  if (isLegalMove(pos, m)) return { legal: true, move: m };
  if (!sameDimension(from, target) || Math.abs(fileOf(from) - fileOf(target)) > 1 || Math.abs(rankOf(from) - rankOf(target)) > 1 || from === target) {
    return illegal('A Ram pushes a piece on one of the eight squares next to it.');
  }
  const occ = pos.board[target];
  if (occ < 0 || pos.pOwner[occ] === pos.turn) return illegal('A Ram can only push an enemy piece.');
  if (isProtectedFrom(pos, target, pos.turn)) {
    return illegal(`That ${PIECE_NAMES[pos.pType[occ]]} is protected by ${PLAYER_NAMES[pos.pOwner[occ]]}'s Warden shield.`);
  }
  const dest = pushDestination(from, target);
  if (dest < 0) return illegal('That piece is at the edge of the board: there is no square behind it to push it into.');
  if (pos.board[dest] < 0) {
    const recharging = rechargeReason(pos, pos.turn, Ability.Push);
    if (recharging) return illegal(recharging);
  }
  return illegal(`${squareLabel(dest)} is occupied, so the piece in front of it cannot be pushed.`);
}

export type ValidationResult = { legal: true; move: Move } | { legal: false; reason: string };

const illegal = (reason: string): ValidationResult => ({ legal: false, reason });

export const MOVEMENT_RULES: Record<PieceType, string> = {
  [PieceType.Core]: 'The Core moves exactly one square in any of the eight directions.',
  [PieceType.Guard]: 'Guards move exactly one square horizontally or vertically, never diagonally.',
  [PieceType.Tower]: 'Towers move one to three squares in a straight horizontal or vertical line and cannot jump over pieces.',
  [PieceType.Lancer]: 'Lancers move in an L-shape: two squares in one direction, then one square perpendicular. They may jump over pieces.',
  [PieceType.Shifter]:
    'Shifters move one square in any direction, or shift to the identical coordinate on the other board if it is empty.',
  [PieceType.Warden]: 'Wardens move exactly one square diagonally.',
  [PieceType.Ram]: 'Rams move exactly one square in any of the eight directions.',
};

/** The movement rule of a piece type under the given rules (explains rule variants too). */
export function movementRule(type: PieceType, rules?: Partial<RulesConfig>): string {
  if (type === PieceType.Guard && rules?.guardCaptureAll) {
    return 'Guards move exactly one square horizontally or vertically, and may also capture one square diagonally.';
  }
  if (type === PieceType.Warden && (rules?.wardenRange ?? 1) > 1) {
    return `Wardens slide up to ${rules!.wardenRange} squares diagonally and cannot jump over pieces.`;
  }
  return MOVEMENT_RULES[type];
}

/** Shifter gate: does the piece on `from` stand next to its own Shifter (same board)? */
function pieceCanReachIgnoringOccupancy(pos: Position, from: Square): boolean {
  return besideOwnShifter(pos, from, pos.pOwner[pos.board[from]]);
}

function patternMatches(pos: Position, type: PieceType, from: Square, to: Square): boolean {
  const df = Math.abs(fileOf(from) - fileOf(to));
  const dr = Math.abs(rankOf(from) - rankOf(to));
  switch (type) {
    case PieceType.Core:
    case PieceType.Shifter:
    case PieceType.Ram:
      return df <= 1 && dr <= 1 && df + dr > 0;
    case PieceType.Guard:
      return df + dr === 1 || (pos.guardCaptureAll && df === 1 && dr === 1 && pos.board[to] >= 0);
    case PieceType.Warden:
      return df === dr && df >= 1 && df <= pos.wardenRange;
    case PieceType.Lancer:
      return (df === 1 && dr === 2) || (df === 2 && dr === 1);
    case PieceType.Tower:
      return (df === 0) !== (dr === 0) && df + dr <= TOWER_RANGE;
    default:
      return false;
  }
}

/** Validate a piece travelling from `from` to `to` (a normal move or a dimension shift). */
export function validateMove(pos: Position, from: Square, to: Square): ValidationResult {
  if (!isValidSquare(from) || !isValidSquare(to)) return illegal('That square is not on either board.');
  const id = pos.board[from];
  if (id < 0) return illegal(`There is no piece on ${squareLabel(from)}.`);
  const owner = pos.pOwner[id];
  const type = pos.pType[id] as PieceType;
  const name = PIECE_NAMES[type];
  if (owner !== pos.turn) {
    return illegal(`That ${name} belongs to ${PLAYER_NAMES[owner]}. It is ${PLAYER_NAMES[pos.turn]}'s turn.`);
  }
  if (from === to) return illegal('A piece must move to a different square.');

  const candidate = moveFor(from, to);
  if (isLegalMove(pos, candidate)) return { legal: true, move: candidate };

  // Diagnose the broken rule.
  const occ = pos.board[to];
  if (!sameDimension(from, to)) {
    if (type !== PieceType.Shifter) {
      if (!pos.shiftGate) {
        return illegal(`${name}s cannot change dimensions. Only the Shifter can travel between the Surface and Shadow boards.`);
      }
      if (!pieceCanReachIgnoringOccupancy(pos, from)) {
        return illegal(`A ${name} can cross to the other board only while it stands next to its own Shifter.`);
      }
    }
    if (to !== mirrorSquare(from)) {
      return illegal(`A ${name} can only shift to the identical coordinate on the other board (${squareLabel(mirrorSquare(from))}).`);
    }
    if (occ < 0) {
      const recharging = rechargeReason(pos, pos.turn, Ability.Shift);
      if (recharging) return illegal(recharging);
    }
    return illegal(`${squareLabel(to)} is occupied. A dimension shift needs an empty destination and can never capture.`);
  }
  if (occ >= 0 && pos.pOwner[occ] === pos.turn) return illegal('You cannot land on one of your own pieces.');
  if (!patternMatches(pos, type, from, to)) {
    if (type === PieceType.Tower) {
      const df = Math.abs(fileOf(from) - fileOf(to));
      const dr = Math.abs(rankOf(from) - rankOf(to));
      if ((df === 0) !== (dr === 0) && df + dr > TOWER_RANGE) return illegal('Towers move at most three squares.');
    }
    if (type === PieceType.Guard && pos.guardCaptureAll && Math.abs(fileOf(from) - fileOf(to)) === 1 && Math.abs(rankOf(from) - rankOf(to)) === 1) {
      return illegal('Guards may only move diagonally when capturing.');
    }
    return illegal(movementRule(type, pos.rules));
  }
  if (type === PieceType.Warden && pos.wardenRange > 1) {
    const step = Math.sign(fileOf(to) - fileOf(from)) + 8 * Math.sign(rankOf(to) - rankOf(from));
    for (let s = from + step; s !== to; s += step) {
      if (pos.board[s] >= 0) return illegal(`The Warden's path is blocked at ${coordName(s)}. Wardens cannot jump over pieces.`);
    }
  }
  if (type === PieceType.Tower) {
    const step = Math.sign(fileOf(to) - fileOf(from)) + 8 * Math.sign(rankOf(to) - rankOf(from));
    for (let s = from + step; s !== to; s += step) {
      if (pos.board[s] >= 0) {
        return illegal(`The Tower's path is blocked at ${coordName(s)}. Towers cannot jump over pieces.`);
      }
    }
  }
  if (occ >= 0 && isProtectedFrom(pos, to, pos.turn)) {
    const victim = PIECE_NAMES[pos.pType[occ]];
    const shieldOwner = PLAYER_NAMES[pos.pOwner[occ]];
    return illegal(
      `That ${victim} is protected by ${shieldOwner}'s Warden shield. The shield expires once you complete this move.`,
    );
  }
  return illegal('That move is not legal in the current position.');
}

/** Validate any requested action (move, shield activation or pass). */
export function validateAction(pos: Position, req: ActionRequest): ValidationResult {
  switch (req.type) {
    case 'move':
      return validateMove(pos, req.from, req.to);
    case 'shield': {
      if (req.from !== undefined && !isValidSquare(req.from)) return illegal('That square is not on either board.');
      const check = checkShieldActivation(pos, pos.turn, req.from);
      if (!check.ok) return illegal(check.reason);
      const m = shieldMove(check.wardenSquare);
      return isLegalMove(pos, m) ? { legal: true, move: m } : illegal('The shield cannot be activated right now.');
    }
    case 'push':
      return validatePush(pos, req.from, req.target);
    case 'recruit':
      return validateRecruit(pos, req.pieceType, req.to);
    case 'pass': {
      const moves = getLegalMoves(pos);
      if (moves.length === 1 && moves[0] === PASS_MOVE) return { legal: true, move: PASS_MOVE };
      return illegal('You can only pass when you have no other legal action.');
    }
    default:
      // Requests can arrive from plain JavaScript or a network peer - never trust the shape.
      return illegal('Unknown action type.');
  }
}

/** Validate an already-encoded move (e.g. one returned by the AI or received over a network). */
export function validateEncodedMove(pos: Position, m: Move): ValidationResult {
  if (!Number.isInteger(m) || m < 0) return illegal('Malformed move.');
  if (isLegalMove(pos, m)) return { legal: true, move: m };
  const kind = moveKind(m);
  if (kind === MoveKind.Pass) return validateAction(pos, { type: 'pass' });
  if (kind === MoveKind.Push) return validatePush(pos, moveFrom(m), moveTo(m));
  if (kind === MoveKind.Recruit) {
    const res = validateRecruit(pos, recruitType(m), moveTo(m));
    // A recruitment from a square other than its destination is malformed even when that deployment is legal.
    return res.legal ? illegal('Malformed recruitment.') : res;
  }
  if (kind === MoveKind.Shield) {
    // Shield moves are encoded from a Warden's square: any other square gets the rule, unless no shield is possible at all.
    const res = validateAction(pos, { type: 'shield' });
    return res.legal ? illegal('The shield must be raised from the Warden\'s own square.') : res;
  }
  const res = validateMove(pos, moveFrom(m), moveTo(m));
  return res.legal ? illegal('Move kind does not match the movement (normal vs. dimension shift).') : res;
}
