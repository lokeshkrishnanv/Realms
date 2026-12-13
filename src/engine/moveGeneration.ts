/**
 * Legal move generation - the only place in the codebase that decides which
 * actions exist. The UI, the validator and the AI all go through here.
 *
 *  CORE     one square in any of the eight directions.
 *  GUARD    one square horizontally or vertically.
 *  TOWER    one to three squares horizontally or vertically; cannot jump.
 *  LANCER   L-shape (2 + 1); jumps over pieces.
 *  SHIFTER  one square in any direction, or shift to the identical coordinate on
 *           the opposite board (destination must be empty, never captures).
 *  WARDEN   one square diagonally; may raise its shield once per match.
 *  RAM      one square in any direction; or push an adjacent enemy piece one
 *           square straight back into an empty square (never a capture).
 *
 * Recruitment (rule option): instead of moving, deploy a piece from the reserve
 * onto an empty square of the player's deployment zone (engine/recruitment.ts);
 * under sameBoard, only on the board where that piece was captured.
 *
 * Only the Shifter changes dimensions - plus, under the Shifter-gate rule, any
 * piece standing next to its own Shifter (same board), which may shift to the
 * identical square on the other board when it is empty. Pieces never land on
 * friendly pieces, and never capture a shield-protected enemy.
 * If the side to move has no legal action at all, the only legal action is a pass.
 */
import { Ability, MoveKind, PieceType, type Move, type Player, type Square } from '../types/game';
import {
  DIAGONAL_RAYS,
  DIAGONAL_STEPS,
  KING_STEPS,
  LANCER_TARGETS,
  NUM_SQUARES,
  ORTHOGONAL_STEPS,
  SHIELD_ZONE,
  TOWER_RANGE,
  TOWER_RAYS,
  fileOf,
  pushDestination,
  rankOf,
} from './board';
import type { Position } from './gameState';
import { PASS_MOVE, encodeMove, moveFrom, moveKind } from './moves';

const SHIFT_BITS = MoveKind.Shift << 14;
const SHIELD_BITS = MoveKind.Shield << 14;
const PUSH_BITS = MoveKind.Push << 14;
const RECRUIT_BITS = MoveKind.Recruit << 14;

/**
 * Ram pushes from `from`: every adjacent enemy that is not shield-protected and
 * has an empty square straight behind it (on the same board).
 */
function addPushes(
  board: Int8Array,
  pOwner: Uint8Array,
  us: number,
  shOwner: number,
  shBase: number,
  from: number,
  out: Int32Array | number[],
  n: number,
): number {
  const steps = KING_STEPS[from];
  for (let i = 0; i < steps.length; i++) {
    const to = steps[i];
    const occ = board[to];
    if (occ < 0) continue;
    const owner = pOwner[occ];
    if (owner === us || (owner === shOwner && SHIELD_ZONE[shBase + to] === 1)) continue;
    const dest = pushDestination(from, to);
    if (dest >= 0 && board[dest] < 0) out[n++] = from | (to << 7) | PUSH_BITS;
  }
  return n;
}

/**
 * Square of `player`'s first Shifter on the boards, or -1 when they have none.
 * (With recruitment a player can own two: their own and a recruited one.)
 */
export function shifterSquare(pos: Position, player: number): number {
  for (let id = 0; id < pos.pieceCount; id++) {
    if (pos.pSq[id] >= 0 && pos.pOwner[id] === player && pos.pType[id] === PieceType.Shifter) return pos.pSq[id];
  }
  return -1;
}

/** Shifter gate: does the piece on `from` (not a Shifter) stand next to one of `player`'s Shifters, on the same board? */
export function besideOwnShifter(pos: Position, from: number, player: number): boolean {
  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pos.pSq[id];
    if (sq >= 0 && pos.pOwner[id] === player && pos.pType[id] === PieceType.Shifter && besideGate(from, sq)) return true;
  }
  return false;
}

/** Under the Shifter gate: may the piece on `from` (not a Shifter) cross, given its Shifter on `gate`? */
function besideGate(from: number, gate: number): boolean {
  if (gate < 0 || from === gate || (from & 64) !== (gate & 64)) return false;
  return Math.abs(fileOf(from) - fileOf(gate)) <= 1 && Math.abs(rankOf(from) - rankOf(gate)) <= 1;
}

function addSteps(
  board: Int8Array,
  pOwner: Uint8Array,
  us: number,
  shOwner: number,
  shBase: number,
  targets: Int16Array,
  from: number,
  out: Int32Array | number[],
  n: number,
  capturesOnly: boolean,
): number {
  for (let i = 0; i < targets.length; i++) {
    const to = targets[i];
    const occ = board[to];
    if (occ < 0) {
      if (!capturesOnly) out[n++] = from | (to << 7);
    } else {
      const owner = pOwner[occ];
      if (owner !== us && !(owner === shOwner && SHIELD_ZONE[shBase + to] === 1)) out[n++] = from | (to << 7);
    }
  }
  return n;
}

/**
 * Write every legal action for the side to move into `out`, starting at `start`.
 * Returns the number of actions written.
 *
 * @param capturesOnly only generate captures (used by the AI's quiescence search;
 *                     never yields a pass).
 */
export function generateMoves(
  pos: Position,
  out: Int32Array | number[],
  start = 0,
  capturesOnly = false,
): number {
  const us = pos.turn;
  const board = pos.board;
  const pOwner = pos.pOwner;
  const pType = pos.pType;
  const pSq = pos.pSq;
  const shOwner = pos.shieldOwner;
  const shBase = pos.shieldCenter * NUM_SQUARES;
  // Ability recharge: what this side may use now.
  const shiftOk = pos.abilityReady(us, Ability.Shift);
  const shieldOk = pos.shieldAvail[us] === 1 && pos.abilityReady(us, Ability.Shield);
  const pushOk = pos.abilityReady(us, Ability.Push);
  // Shifter gate: the squares of the side's Shifters (two at most: its own and a recruited one).
  let gate = -1;
  let gate2 = -1;
  if (pos.shiftGate && shiftOk) {
    for (let id = 0; id < pos.pieceCount; id++) {
      if (pSq[id] >= 0 && pOwner[id] === us && pType[id] === PieceType.Shifter) {
        if (gate < 0) gate = pSq[id];
        else gate2 = pSq[id];
      }
    }
  }
  let n = start;

  for (let id = 0; id < pos.pieceCount; id++) {
    const from = pSq[id];
    if (from < 0 || pOwner[id] !== us) continue;
    // Shifter gate: a piece next to its own Shifter may step through to the other board.
    if (
      !capturesOnly &&
      gate >= 0 &&
      pType[id] !== PieceType.Shifter &&
      board[from ^ 64] < 0 &&
      (besideGate(from, gate) || (gate2 >= 0 && besideGate(from, gate2)))
    ) {
      out[n++] = from | ((from ^ 64) << 7) | SHIFT_BITS;
    }
    switch (pType[id]) {
      case PieceType.Core:
        n = addSteps(board, pOwner, us, shOwner, shBase, KING_STEPS[from], from, out, n, capturesOnly);
        break;
      case PieceType.Guard:
        n = addSteps(board, pOwner, us, shOwner, shBase, ORTHOGONAL_STEPS[from], from, out, n, capturesOnly);
        // Rule variant: Guards may also capture one square diagonally (never move there).
        if (pos.guardCaptureAll) n = addSteps(board, pOwner, us, shOwner, shBase, DIAGONAL_STEPS[from], from, out, n, true);
        break;
      case PieceType.Lancer:
        n = addSteps(board, pOwner, us, shOwner, shBase, LANCER_TARGETS[from], from, out, n, capturesOnly);
        break;
      case PieceType.Tower: {
        const rays = TOWER_RAYS[from];
        for (let r = 0; r < rays.length; r++) {
          const ray = rays[r];
          for (let i = 0; i < ray.length; i++) {
            const to = ray[i];
            const occ = board[to];
            if (occ < 0) {
              if (!capturesOnly) out[n++] = from | (to << 7);
              continue;
            }
            const owner = pOwner[occ];
            if (owner !== us && !(owner === shOwner && SHIELD_ZONE[shBase + to] === 1)) out[n++] = from | (to << 7);
            break; // Towers cannot jump.
          }
        }
        break;
      }
      case PieceType.Shifter: {
        n = addSteps(board, pOwner, us, shOwner, shBase, KING_STEPS[from], from, out, n, capturesOnly);
        const mirror = from ^ 64;
        if (!capturesOnly && shiftOk && board[mirror] < 0) out[n++] = from | (mirror << 7) | SHIFT_BITS;
        break;
      }
      case PieceType.Warden:
        if (pos.wardenRange <= 1) {
          n = addSteps(board, pOwner, us, shOwner, shBase, DIAGONAL_STEPS[from], from, out, n, capturesOnly);
        } else {
          // Rule variant: slide up to `wardenRange` squares diagonally, no jumping.
          const rays = DIAGONAL_RAYS[from];
          for (let r = 0; r < rays.length; r++) {
            const ray = rays[r];
            const len = Math.min(ray.length, pos.wardenRange);
            for (let i = 0; i < len; i++) {
              const to = ray[i];
              const occ = board[to];
              if (occ < 0) {
                if (!capturesOnly) out[n++] = from | (to << 7);
                continue;
              }
              const owner = pOwner[occ];
              if (owner !== us && !(owner === shOwner && SHIELD_ZONE[shBase + to] === 1)) out[n++] = from | (to << 7);
              break;
            }
          }
        }
        if (!capturesOnly && shieldOk) out[n++] = from | (from << 7) | SHIELD_BITS;
        break;
      case PieceType.Ram:
        n = addSteps(board, pOwner, us, shOwner, shBase, KING_STEPS[from], from, out, n, capturesOnly);
        if (!capturesOnly && pushOk) n = addPushes(board, pOwner, us, shOwner, shBase, from, out, n);
        break;
    }
  }

  // Recruitment: one move per recruitable type in the reserve and empty square of the deployment zone.
  if (!capturesOnly && pos.recruitment) n = addRecruits(pos, us, out, n);

  if (!capturesOnly && n === start) out[n++] = PASS_MOVE;
  return n - start;
}

function addRecruits(pos: Position, us: number, out: Int32Array | number[], n: number): number {
  const board = pos.board;
  const zone = pos.deployList[us];
  for (let t = 0; t <= PieceType.Ram; t++) {
    const total = pos.reserve[us * 7 + t];
    if (total === 0 || !(pos.recruitTypes & (1 << t))) continue;
    // Under sameBoard a piece returns only to the board it was captured on.
    const shadow = pos.sameBoard ? pos.reserveShadow[us * 7 + t] : total;
    const surface = pos.sameBoard ? total - shadow : total;
    const bits = RECRUIT_BITS | (t << 17);
    for (let i = 0; i < zone.length; i++) {
      const sq = zone[i];
      if (board[sq] < 0 && (sq & 64 ? shadow : surface) > 0) out[n++] = sq | (sq << 7) | bits;
    }
  }
  return n;
}

/** Could `player` recruit right now (something recruitable in reserve, and a free square in the zone)? */
export function canRecruit(pos: Position, player: Player): boolean {
  if (!pos.recruitment) return false;
  // Boards with something recruitable to return to: bit 1 the Surface, bit 2 the Shadow.
  let boards = 0;
  for (let t = 0; t <= PieceType.Ram; t++) {
    if (pos.reserve[player * 7 + t] === 0 || !(pos.recruitTypes & (1 << t))) continue;
    if (pos.reserveOn(player, t as PieceType, 0) > 0) boards |= 1;
    if (pos.reserveOn(player, t as PieceType, 1) > 0) boards |= 2;
  }
  if (!boards) return false;
  const zone = pos.deployList[player];
  for (let i = 0; i < zone.length; i++) if (pos.board[zone[i]] < 0 && boards & (zone[i] & 64 ? 2 : 1)) return true;
  return false;
}

// Room for every action: pieces' moves plus a recruitment per reserve type and free zone square.
const scratch = new Int32Array(1024);

/** All legal actions for the side to move, as a fresh array. */
export function getLegalMoves(pos: Position): Move[] {
  const count = generateMoves(pos, scratch, 0, false);
  return Array.from(scratch.subarray(0, count));
}

/** Legal actions of the piece standing on `sq` (including its shield activation / shift). */
export function getLegalMovesFrom(pos: Position, sq: Square): Move[] {
  return getLegalMoves(pos).filter((m) => moveKind(m) !== MoveKind.Pass && moveFrom(m) === sq);
}

/** True if `m` is one of the legal actions in `pos`. */
export function isLegalMove(pos: Position, m: Move): boolean {
  const count = generateMoves(pos, scratch, 0, false);
  for (let i = 0; i < count; i++) if (scratch[i] === m) return true;
  return false;
}

/**
 * True when the piece `id` could travel to `to` according to its movement
 * pattern and the current blockers - ignoring who occupies `to`, except that a
 * dimension shift requires an empty destination. Combine with captures.canLandOn
 * for full legality.
 */
export function pieceCanReach(pos: Position, id: number, to: Square): boolean {
  const from = pos.pSq[id];
  if (from < 0 || from === to) return false;
  const type = pos.pType[id];
  if (((from ^ to) & 64) !== 0) {
    if (to !== (from ^ 64) || pos.board[to] >= 0) return false;
    if (!pos.abilityReady(pos.pOwner[id] as Player, Ability.Shift)) return false;
    return type === PieceType.Shifter || (pos.shiftGate && besideOwnShifter(pos, from, pos.pOwner[id]));
  }
  const df = Math.abs(fileOf(from) - fileOf(to));
  const dr = Math.abs(rankOf(from) - rankOf(to));
  switch (type) {
    case PieceType.Core:
    case PieceType.Shifter:
    case PieceType.Ram:
      return df <= 1 && dr <= 1;
    case PieceType.Guard: {
      if (df + dr === 1) return true;
      // Variant: diagonal captures only (the target must hold an enemy piece).
      if (!pos.guardCaptureAll || df !== 1 || dr !== 1) return false;
      const occ = pos.board[to];
      return occ >= 0 && pos.pOwner[occ] !== pos.pOwner[id];
    }
    case PieceType.Warden: {
      if (df !== dr || df < 1 || df > pos.wardenRange) return false;
      const step = Math.sign(fileOf(to) - fileOf(from)) + 8 * Math.sign(rankOf(to) - rankOf(from));
      for (let s = from + step; s !== to; s += step) if (pos.board[s] >= 0) return false;
      return true;
    }
    case PieceType.Lancer:
      return (df === 1 && dr === 2) || (df === 2 && dr === 1);
    case PieceType.Tower: {
      if (df !== 0 && dr !== 0) return false;
      const dist = df + dr;
      if (dist > TOWER_RANGE) return false;
      const step = Math.sign(fileOf(to) - fileOf(from)) + 8 * Math.sign(rankOf(to) - rankOf(from));
      for (let s = from + step; s !== to; s += step) if (pos.board[s] >= 0) return false;
      return true;
    }
    default:
      return false;
  }
}

/**
 * Could `player` take any action at all if it were their turn?
 * (Used only for the "neither player can act" stalemate rule.)
 */
export function hasAnyAction(pos: Position, player: Player): boolean {
  if (player === pos.turn) {
    const count = generateMoves(pos, scratch, 0, false);
    return !(count === 1 && scratch[0] === PASS_MOVE);
  }
  if (canRecruit(pos, player)) return true;
  for (let id = 0; id < pos.pieceCount; id++) {
    const from = pos.pSq[id];
    if (from < 0 || pos.pOwner[id] !== player) continue;
    const type = pos.pType[id];
    if (type === PieceType.Warden && pos.shieldAvail[player] && pos.abilityReady(player, Ability.Shield)) return true;
    if (pos.board[from ^ 64] < 0 && pieceCanReach(pos, id, from ^ 64)) return true;
    if (type === PieceType.Ram && pos.abilityReady(player, Ability.Push)) {
      // A push is an action too (shields are ignored here: this only serves the stalemate rule).
      for (const t of KING_STEPS[from]) {
        const occ = pos.board[t];
        if (occ < 0 || pos.pOwner[occ] === player) continue;
        const dest = pushDestination(from, t);
        if (dest >= 0 && pos.board[dest] < 0) return true;
      }
    }
    for (let to = from & 64; to < (from & 64) + 64; to++) {
      if (!pieceCanReach(pos, id, to)) continue;
      const occ = pos.board[to];
      if (occ < 0 || pos.pOwner[occ] !== player) return true;
    }
  }
  return false;
}

/** Convenience: the encoded move for a piece travelling `from` -> `to` (normal or shift). */
export function moveFor(from: Square, to: Square): Move {
  return ((from ^ to) & 64) !== 0 ? encodeMove(from, to, MoveKind.Shift) : encodeMove(from, to, MoveKind.Normal);
}
