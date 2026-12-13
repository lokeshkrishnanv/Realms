/**
 * Pure helpers for the play screen's special powers (Shift through the
 * Shifter gate, the Ram's push), shared by the store and the view hook so
 * the buttons, the keyboard shortcuts and the boards always agree.
 *
 * Nothing here decides legality: every list comes from the engine's move
 * generator, and every request is validated again by the engine when played.
 */
import { canShift, wardenSquares } from '../engine/abilities';
import { fileOf, mirrorSquare, pushDestination, rankOf } from '../engine/board';
import type { MoveRecord } from '../engine/game';
import type { Position } from '../engine/gameState';
import type { Premove } from '../engine/premove';
import { getLegalMoves } from '../engine/moveGeneration';
import { moveFrom, moveKind, moveTo, recruitType } from '../engine/moves';
import { pushTargetTowards } from '../engine/validation';
import { MoveKind, PieceType, type GameResult, type Move, type Player, type Square } from '../types/game';

/** One push a Ram can make now. */
export interface PushOption {
  move: Move;
  /** The Ram's square (it stays there). */
  from: Square;
  /** The enemy piece that is pushed. */
  target: Square;
  /** The empty square that piece is driven into. */
  dest: Square;
}

/** True when the match is played with Rams (rules.rams, or a custom setup that has one). */
export function rulesHaveRams(pos: Position): boolean {
  if (pos.rules.rams) return true;
  for (let id = 0; id < pos.pieceCount; id++) if (pos.pType[id] === PieceType.Ram) return true;
  return false;
}

/** Every push among `moves` (legal moves from the engine). */
export function pushesIn(moves: readonly Move[]): PushOption[] {
  const out: PushOption[] = [];
  for (const m of moves) {
    if (moveKind(m) !== MoveKind.Push) continue;
    const from = moveFrom(m);
    const target = moveTo(m);
    out.push({ move: m, from, target, dest: pushDestination(from, target) });
  }
  return out;
}

/** Every push the side to move can make now. */
export function legalPushes(pos: Position): PushOption[] {
  return pushesIn(getLegalMoves(pos));
}

/** The squares of the Rams that can push now, in a stable order (the engine's piece order). */
export function pushingRams(pushes: readonly PushOption[]): Square[] {
  const out: Square[] = [];
  for (const p of pushes) if (!out.includes(p.from)) out.push(p.from);
  return out;
}

/**
 * When `player`'s Ram on `from` is asked to go to `to`: the enemy piece a push
 * would drive onto `to` (the square in between), or -1 when this is not a push
 * request (then it is an ordinary move). A push request is still validated by
 * the engine, which explains why it is illegal when it is.
 */
export function pushRequestTarget(pos: Position, from: Square, to: Square): Square {
  const id = pos.board[from];
  if (id < 0 || pos.pType[id] !== PieceType.Ram) return -1;
  const target = pushTargetTowards(from, to);
  if (target < 0) return -1;
  const owner = pos.pOwner[id];
  const victim = pos.board[target];
  if (victim < 0 || pos.pOwner[victim] === owner) return -1;
  const atDest = pos.board[to];
  return atDest >= 0 && pos.pOwner[atDest] === owner ? -1 : target;
}

/** What the Shift power does right now: which piece crosses, and where. */
export interface ShiftPlan {
  from: Square;
  to: Square;
  type: PieceType;
  /** True when a piece other than the Shifter crosses through the Shifter gate. */
  gate: boolean;
}

/**
 * The selected piece when it is `player`'s own piece (not the Shifter) that may
 * cross through the Shifter gate right now; null otherwise.
 */
export function gateShiftFor(pos: Position, selected: Square | null, player: Player): ShiftPlan | null {
  if (selected === null || pos.turn !== player) return null;
  const id = pos.board[selected];
  if (id < 0 || pos.pOwner[id] !== player || pos.pType[id] === PieceType.Shifter) return null;
  if (!canShift(pos, id)) return null;
  return { from: selected, to: mirrorSquare(selected), type: pos.pType[id] as PieceType, gate: true };
}

/**
 * The Shift power's plan: the selected piece when it can cross through the gate
 * now, otherwise the player's Shifter (whether or not its shift is legal: the
 * button explains why not). Null when the Shifter has been captured and no
 * selected piece can cross.
 */
export function shiftPlanFor(pos: Position, selected: Square | null, player: Player): ShiftPlan | null {
  const gate = gateShiftFor(pos, selected, player);
  if (gate) return gate;
  // A selected Shifter of yours (a recruited one, say) shifts itself; otherwise your first Shifter.
  const sel = selected !== null ? pos.board[selected] : -1;
  const id = sel >= 0 && pos.pOwner[sel] === player && pos.pType[sel] === PieceType.Shifter ? sel : pos.findPiece(player, PieceType.Shifter);
  if (id < 0) return null;
  const from = pos.pSq[id];
  return { from, to: mirrorSquare(from), type: PieceType.Shifter, gate: false };
}

/**
 * The Warden the shield power uses: the selected piece when it is one of
 * `player`'s Wardens, otherwise their first Warden; null when none is left.
 */
export function shieldWardenFor(pos: Position, selected: Square | null, player: Player): Square | null {
  const wardens = wardenSquares(pos, player);
  if (selected !== null && wardens.includes(selected)) return selected;
  return wardens.length > 0 ? wardens[0] : null;
}

/** One line of a reserve: a piece type, how many of it, and where they were captured. */
export interface ReserveEntry {
  type: PieceType;
  count: number;
  /** A recruit returns to the board it was captured on (then `surface` and `shadow` say where each can go). */
  sameBoard: boolean;
  /** How many were captured on the Surface and on the Shadow (only kept under the same-board rule). */
  surface: number;
  shadow: number;
}

/** `holder`'s reserve as the rules let them recruit it, in piece-type order (empty without recruitment). */
export function reserveOf(pos: Position, holder: Player): ReserveEntry[] {
  if (!pos.recruitment) return [];
  const out: ReserveEntry[] = [];
  for (let t = 0; t <= PieceType.Ram; t++) {
    const count = pos.reserveCount(holder, t as PieceType);
    if (count > 0 && pos.recruitTypes & (1 << t)) {
      const shadow = pos.sameBoard ? pos.reserveOn(holder, t as PieceType, 1) : 0;
      out.push({ type: t as PieceType, count, sameBoard: pos.sameBoard, surface: pos.sameBoard ? count - shadow : 0, shadow });
    }
  }
  return out;
}

/** The piece types `holder` could recruit (in reserve and allowed by the rules). */
export function reserveTypes(pos: Position, holder: Player): PieceType[] {
  return reserveOf(pos, holder).map((e) => e.type);
}

/** Legal recruitments of `type` among `moves` (legal moves from the engine), keyed by deployment square. */
export function recruitTargetsIn(moves: readonly Move[], type: PieceType): Map<Square, Move> {
  const out = new Map<Square, Move>();
  for (const m of moves) if (moveKind(m) === MoveKind.Recruit && recruitType(m) === type) out.set(moveTo(m), m);
  return out;
}

/**
 * Where a planned move is drawn: the square of the piece that will act (none
 * for a recruitment, whose piece comes from the reserve) and where the action
 * lands (a push: where the pushed piece ends up; the shield: the Warden).
 */
export function premoveMarks(p: Premove): { piece: Square | null; landing: Square } {
  if (p.kind === MoveKind.Recruit) return { piece: null, landing: p.to };
  if (p.kind === MoveKind.Shield) return { piece: p.from, landing: p.from };
  if (p.kind === MoveKind.Push) return { piece: p.from, landing: pushDestination(p.from, p.to) };
  return { piece: p.from, landing: p.to };
}

/** The squares a move record touched: from and to, plus where a pushed piece landed. */
export function recordSquares(rec: MoveRecord): Square[] {
  if (rec.kind === MoveKind.Pass || rec.kind === MoveKind.Shield) return rec.kind === MoveKind.Shield ? [rec.from] : [];
  if (rec.kind === MoveKind.Push) return [rec.from, rec.to, pushDestination(rec.from, rec.to)];
  return [rec.from, rec.to];
}

/** True for the move that decided a game won on the board (the last node, or the last enemy piece captured). */
export function isDecisive(rec: MoveRecord | undefined, records: readonly MoveRecord[], result: GameResult | null): boolean {
  if (!rec) return false;
  if (rec.wonGame) return true;
  return result?.reason === 'elimination' && rec === records[records.length - 1] && rec.player === result.winner;
}

/**
 * The direction of a push in board coordinates (file and rank steps, each -1,
 * 0 or 1), from the Ram towards the square the piece is driven into.
 */
export function pushDirection(p: Pick<PushOption, 'from' | 'dest'>): { df: number; dr: number } {
  return { df: Math.sign(fileOf(p.dest) - fileOf(p.from)), dr: Math.sign(rankOf(p.dest) - rankOf(p.from)) };
}
