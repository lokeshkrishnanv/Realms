/**
 * REALMS engine - movement rules.
 *
 * Covers, against the written game specification:
 *  - the exact destination set of every piece type (centre, edges, corners and an
 *    exhaustive sweep of all 128 squares - no off-board or wrapped moves);
 *  - friendly-piece blocking for every type, Tower obstruction, Lancer jumps;
 *  - captures (each piece type, permanence, never onto own pieces, shifts never capture);
 *  - Shifter dimension shifts (both directions, identical coordinate, empty destination)
 *    and the rule that no other piece type can ever change dimension;
 *  - validateMove explanations for every kind of illegal move;
 *  - turn order (Blue first, configurable first player, every action flips the turn);
 *  - the official starting position and its 26 initial actions;
 *  - make/unmake + Zobrist hash integrity along random playouts;
 *  - playMove throwing IllegalMoveError for illegal moves and after the game is over.
 *
 * Every position is built explicitly with Position.fromSetup (or is the official
 * start). The sweeping tests compare the engine with an independent reference
 * implementation of the movement rules written in this file from the spec.
 */
import { describe, expect, it } from 'vitest';
import {
  BLUE,
  MoveKind,
  PIECE_LETTERS,
  PIECE_NAMES,
  PURPLE,
  PieceType,
  type Move,
  type Player,
  type Square,
} from '../types/game';
import { dimOf, fileOf, makeSquare, mirrorSquare, parseSquare, rankOf, squareCode } from '../engine/board';
import { NO_MOVE, PASS_MOVE, encodeMove, moveFrom, moveKind, moveTo, shieldMove } from '../engine/moves';
import { OFFICIAL_SETUP, Position, type PieceSetup, type PositionSetup } from '../engine/gameState';
import {
  generateMoves,
  getLegalMoves,
  getLegalMovesFrom,
  isLegalMove,
  moveFor,
  pieceCanReach,
} from '../engine/moveGeneration';
import {
  MOVEMENT_RULES,
  validateAction,
  validateEncodedMove,
  validateMove,
  type ValidationResult,
} from '../engine/validation';
import { canCaptureAt, canLandOn, capturedBy, isCapture } from '../engine/captures';
import { canShift } from '../engine/abilities';
import { IllegalMoveError, agreeDraw, createMatch, playMove, resign, tryAction, type MatchState } from '../engine/game';

/* ================================================================== */
/* Helpers                                                             */
/* ================================================================== */

const { Core, Guard, Tower, Lancer, Shifter, Warden } = PieceType;
const ALL_TYPES: readonly PieceType[] = [Core, Guard, Tower, Lancer, Shifter, Warden];
const NON_SHIFTERS: readonly PieceType[] = [Core, Guard, Tower, Lancer, Warden];

/** 'Su:D4' / 'Sh:D4' / 'Surface D4' -> square index. Throws on a typo so a test can never silently mis-target. */
function S(text: string): Square {
  const sq = parseSquare(text);
  if (sq < 0) throw new Error(`Test bug: bad square "${text}"`);
  return sq;
}

function P(type: PieceType, owner: Player, square: string): PieceSetup {
  return { type, owner, square: S(square) };
}

function build(pieces: PieceSetup[], options: Omit<PositionSetup, 'pieces'> = {}): Position {
  return Position.fromSetup({ pieces, ...options });
}

/** Canonical, sorted square codes ('Su:D4') for order-independent comparisons. */
function codes(...names: string[]): string[] {
  return names.map((n) => squareCode(S(n))).sort();
}

/** Human-readable move text: 'Su:A1-Su:A3', 'Su:C3>Sh:C3' (shift), 'Sh:A1 shield', 'pass'. */
function moveText(m: Move): string {
  const kind = moveKind(m);
  if (kind === MoveKind.Pass) return 'pass';
  const from = squareCode(moveFrom(m));
  if (kind === MoveKind.Shield) return `${from} shield`;
  const to = squareCode(moveTo(m));
  return kind === MoveKind.Shift ? `${from}>${to}` : `${from}-${to}`;
}

function texts(moves: readonly Move[]): string[] {
  return moves.map(moveText).sort();
}

/** Destinations of ordinary (same-board) moves of the piece on `from`. */
function normalTargets(pos: Position, from: string): string[] {
  return getLegalMovesFrom(pos, S(from))
    .filter((m) => moveKind(m) === MoveKind.Normal)
    .map((m) => squareCode(moveTo(m)))
    .sort();
}

/** Destinations of dimension shifts of the piece on `from`. */
function shiftTargets(pos: Position, from: string): string[] {
  return getLegalMovesFrom(pos, S(from))
    .filter((m) => moveKind(m) === MoveKind.Shift)
    .map((m) => squareCode(moveTo(m)))
    .sort();
}

function reasonOf(res: ValidationResult): string {
  if (res.legal) throw new Error(`Expected an illegal move, but the engine accepted ${moveText(res.move)}`);
  return res.reason;
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

function expectIllegalMoveError(fn: () => unknown, message: string | RegExp): void {
  const err = thrownBy(fn);
  expect(err).toBeInstanceOf(IllegalMoveError);
  expect((err as Error).name).toBe('IllegalMoveError');
  if (typeof message === 'string') expect((err as Error).message).toBe(message);
  else expect((err as Error).message).toMatch(message);
}

function describePosition(pos: Position): string {
  const parts = pos
    .livePieces()
    .map((p) => `${p.owner === BLUE ? 'B' : 'P'}${PIECE_LETTERS[p.type]}@${squareCode(p.square)}`);
  const shield = pos.shieldOwner >= 0 ? ` activeShield=${pos.shieldOwner}@${squareCode(pos.shieldCenter)}` : '';
  return `[${parts.join(' ')}] turn=${pos.turn} charges=${pos.shieldAvail[0]}${pos.shieldAvail[1]}${shield}`;
}

/* ------------------------------------------------------------------ */
/* Independent reference implementation of the movement rules,          */
/* written from the specification and the documented square encoding    */
/* (dimension * 64 + rank * 8 + file). It deliberately does not use the */
/* engine's precomputed tables.                                         */
/* ------------------------------------------------------------------ */

const fileIdx = (sq: Square): number => sq % 8;
const rankIdx = (sq: Square): number => Math.floor(sq / 8) % 8;
const dimIdx = (sq: Square): number => Math.floor(sq / 64);
const sqAt = (dim: number, file: number, rank: number): Square => dim * 64 + rank * 8 + file;
const identicalSquareOnOtherBoard = (sq: Square): Square => sqAt(1 - dimIdx(sq), fileIdx(sq), rankIdx(sq));
/** 'Surface D4' / 'Shadow D4' - the wording the spec (and the engine's messages) use for a square. */
const label = (sq: Square): string =>
  `${dimIdx(sq) === 0 ? 'Surface' : 'Shadow'} ${'ABCDEFGH'[fileIdx(sq)]}${rankIdx(sq) + 1}`;

/** Does the piece's movement pattern connect `from` and `to` (same board, ignoring blockers)? */
function patternAllows(type: PieceType, from: Square, to: Square): boolean {
  if (from === to || dimIdx(from) !== dimIdx(to)) return false;
  const df = Math.abs(fileIdx(to) - fileIdx(from));
  const dr = Math.abs(rankIdx(to) - rankIdx(from));
  switch (type) {
    case Core: // one square, any of the eight directions
    case Shifter: // (plus its dimension shift, handled separately)
      return df <= 1 && dr <= 1;
    case Guard: // one square horizontally or vertically
      return df + dr === 1;
    case Tower: // one to three squares horizontally or vertically
      return (df === 0 || dr === 0) && df + dr <= 3;
    case Lancer: // L-shape: two in one direction, one perpendicular
      return (df === 1 && dr === 2) || (df === 2 && dr === 1);
    case Warden: // one square diagonally
      return df === 1 && dr === 1;
    default:
      return false;
  }
}

/** Every square strictly between `from` and `to` on a straight line is empty. */
function towerPathClear(pos: Position, from: Square, to: Square): boolean {
  const sf = Math.sign(fileIdx(to) - fileIdx(from));
  const sr = Math.sign(rankIdx(to) - rankIdx(from));
  let f = fileIdx(from) + sf;
  let r = rankIdx(from) + sr;
  while (f !== fileIdx(to) || r !== rankIdx(to)) {
    if (pos.board[sqAt(dimIdx(from), f, r)] >= 0) return false;
    f += sf;
    r += sr;
  }
  return true;
}

/** Is the piece on `sq` protected by its owner's active Warden shield (same board, within one square of the centre)? */
function shieldProtects(pos: Position, sq: Square): boolean {
  const occ = pos.board[sq];
  if (occ < 0 || pos.shieldOwner < 0 || pos.pOwner[occ] !== pos.shieldOwner) return false;
  const c = pos.shieldCenter;
  return (
    dimIdx(c) === dimIdx(sq) && Math.abs(fileIdx(c) - fileIdx(sq)) <= 1 && Math.abs(rankIdx(c) - rankIdx(sq)) <= 1
  );
}

interface ScanStats {
  positions: number;
  moves: number;
  captures: number;
  shifts: number;
  shields: number;
  passes: number;
  crossBoardByNonShifter: number;
  protectedTargets: number;
  blockedShifts: number;
}

function newStats(): ScanStats {
  return {
    positions: 0,
    moves: 0,
    captures: 0,
    shifts: 0,
    shields: 0,
    passes: 0,
    crossBoardByNonShifter: 0,
    protectedTargets: 0,
    blockedShifts: 0,
  };
}

/** The complete set of legal actions for the side to move, according to the specification. */
function referenceMoves(pos: Position, stats?: ScanStats): Move[] {
  const us = pos.turn;
  const out: Move[] = [];
  for (let from = 0; from < 128; from++) {
    const id = pos.board[from];
    if (id < 0 || pos.pOwner[id] !== us) continue;
    const type = pos.pType[id] as PieceType;
    for (let to = 0; to < 128; to++) {
      if (dimIdx(to) !== dimIdx(from)) {
        // Only a Shifter may change board, only to the identical coordinate, only onto an empty square.
        if (type === Shifter && to === identicalSquareOnOtherBoard(from)) {
          if (pos.board[to] < 0) out.push(encodeMove(from, to, MoveKind.Shift));
          else if (stats) stats.blockedShifts++;
        }
        continue;
      }
      if (!patternAllows(type, from, to)) continue;
      if (type === Tower && !towerPathClear(pos, from, to)) continue;
      const occ = pos.board[to];
      if (occ >= 0) {
        if (pos.pOwner[occ] === us) continue; // never onto a friendly piece
        if (shieldProtects(pos, to)) {
          if (stats) stats.protectedTargets++;
          continue;
        }
      }
      out.push(encodeMove(from, to, MoveKind.Normal));
    }
    if (type === Warden && pos.shieldAvail[us]) out.push(encodeMove(from, from, MoveKind.Shield));
  }
  if (out.length === 0) out.push(encodeMove(0, 0, MoveKind.Pass));
  return out;
}

/* ------------------------------------------------------------------ */
/* Deterministic randomness                                            */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** A random legal setup: sparse (whole boards) or dense (a 5x5 window on both boards), sometimes with an active shield. */
function randomSetup(rng: () => number): PositionSetup {
  const candidates: Square[] = [];
  if (rng() < 0.5) {
    for (let s = 0; s < 128; s++) candidates.push(s);
  } else {
    const cf = Math.floor(rng() * 8);
    const cr = Math.floor(rng() * 8);
    for (let s = 0; s < 128; s++) {
      if (Math.abs(fileIdx(s) - cf) <= 2 && Math.abs(rankIdx(s) - cr) <= 2) candidates.push(s);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const maxPieces = Math.min(candidates.length, 24);
  const total = 2 + Math.floor(rng() * (maxPieces - 1));
  const pieces: PieceSetup[] = [];
  for (let i = 0; i < total; i++) {
    pieces.push({ type: pick(rng, ALL_TYPES), owner: rng() < 0.5 ? BLUE : PURPLE, square: candidates[i] });
  }
  const turn: Player = rng() < 0.5 ? BLUE : PURPLE;
  const waiting = (turn ^ 1) as Player;
  const shieldAvailable: [boolean, boolean] = [rng() < 0.6, rng() < 0.6];
  const wardens = pieces.filter((p) => p.owner === waiting && p.type === Warden);
  const activeShield = wardens.length > 0 && rng() < 0.6 ? { owner: waiting, center: pick(rng, wardens).square } : null;
  return { pieces, turn, shieldAvailable, activeShield };
}

/** Random legal move, biased towards captures and shifts so playouts exercise them. */
function chooseMove(rng: () => number, pos: Position, moves: readonly Move[]): Move {
  const r = rng();
  if (r < 0.3) {
    const caps = moves.filter((m) => isCapture(pos, m));
    if (caps.length) return pick(rng, caps);
  } else if (r < 0.45) {
    const shifts = moves.filter((m) => moveKind(m) === MoveKind.Shift);
    if (shifts.length) return pick(rng, shifts);
  }
  return pick(rng, moves);
}

/**
 * Cross-check one position: the generator against the reference, per-move
 * invariants (only Shifters change board, shifts land on empty squares, ...),
 * captures-only generation, pieceCanReach and validateMove.
 */
function scanPosition(pos: Position, errors: string[], stats: ScanStats, checkValidation: boolean): void {
  stats.positions++;
  const fail = (msg: string): void => {
    if (errors.length < 25) errors.push(`${msg}  in ${describePosition(pos)}`);
  };

  // Board <-> piece list consistency.
  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pos.pSq[id];
    if (sq >= 0 && pos.board[sq] !== id) fail(`piece ${id} is listed on ${squareCode(sq)} but the board disagrees`);
  }
  for (let sq = 0; sq < 128; sq++) {
    const id = pos.board[sq];
    if (id >= 0 && pos.pSq[id] !== sq) fail(`board ${squareCode(sq)} holds piece ${id} whose square is ${pos.pSq[id]}`);
  }

  // 1. Exact equality with the reference rules.
  const legal = getLegalMoves(pos);
  const got = texts(legal);
  const want = texts(referenceMoves(pos, stats));
  if (got.join() !== want.join()) {
    const missing = want.filter((t) => !got.includes(t));
    const extra = got.filter((t) => !want.includes(t));
    fail(`generator mismatch: missing [${missing.join(' ')}] extra [${extra.join(' ')}]`);
  }
  if (new Set(legal).size !== legal.length) fail('duplicate actions generated');

  // 2. Per-move invariants.
  for (const m of legal) {
    stats.moves++;
    const kind = moveKind(m);
    if (kind === MoveKind.Pass) {
      stats.passes++;
      if (legal.length !== 1) fail('pass offered although other actions exist');
      continue;
    }
    const from = moveFrom(m);
    const to = moveTo(m);
    const id = pos.board[from];
    if (id < 0 || pos.pOwner[id] !== pos.turn) {
      fail(`${moveText(m)} does not move a piece of the side to move`);
      continue;
    }
    const type = pos.pType[id] as PieceType;
    if (kind === MoveKind.Shield) {
      stats.shields++;
      if (type !== Warden || from !== to) fail(`shield action ${moveText(m)} is not raised by a Warden on its square`);
      continue;
    }
    if (dimOf(from) !== dimOf(to)) {
      stats.shifts++;
      if (type !== Shifter) {
        stats.crossBoardByNonShifter++;
        fail(`${PIECE_NAMES[type]} changes dimension with ${moveText(m)}`);
      }
      if (kind !== MoveKind.Shift) fail(`cross-board move ${moveText(m)} is not encoded as a shift`);
      if (to !== identicalSquareOnOtherBoard(from)) fail(`shift ${moveText(m)} does not keep the coordinate`);
      if (pos.board[to] >= 0) fail(`shift ${moveText(m)} lands on an occupied square`);
    } else {
      if (kind !== MoveKind.Normal) fail(`same-board move ${moveText(m)} has kind ${kind}`);
      if (pos.board[to] >= 0) stats.captures++;
    }
  }

  // 3. Captures-only generation (used by the AI) = exactly the capturing subset of the legal actions.
  const buf: number[] = [];
  const n = generateMoves(pos, buf, 0, true);
  const capGot = texts(buf.slice(0, n));
  const capWant = texts(legal.filter((m) => isCapture(pos, m)));
  if (capGot.join() !== capWant.join()) fail(`captures-only mismatch: got [${capGot}] want [${capWant}]`);

  // 4. pieceCanReach agrees with the movement rules for every piece of both players.
  for (let id = 0; id < pos.pieceCount; id++) {
    const from = pos.pSq[id];
    if (from < 0) continue;
    const type = pos.pType[id] as PieceType;
    for (let to = 0; to < 128; to++) {
      let expected: boolean;
      if (to === from) expected = false;
      else if (dimIdx(to) !== dimIdx(from)) {
        expected = type === Shifter && to === identicalSquareOnOtherBoard(from) && pos.board[to] < 0;
      } else {
        expected = patternAllows(type, from, to) && (type !== Tower || towerPathClear(pos, from, to));
      }
      if (pieceCanReach(pos, id, to) !== expected) {
        fail(`pieceCanReach(${PIECE_NAMES[type]} ${squareCode(from)} -> ${squareCode(to)}) should be ${expected}`);
      }
    }
  }

  // 5. validateMove agrees with the generator for every (from, to) pair, and explains every rejection.
  if (checkValidation) {
    const legalSet = new Set(legal);
    for (let from = 0; from < 128; from++) {
      const id = pos.board[from];
      if (id < 0) continue;
      const mine = pos.pOwner[id] === pos.turn;
      for (let to = 0; to < 128; to++) {
        const res = validateMove(pos, from, to);
        if (!mine) {
          if (res.legal || !/belongs to/.test(res.reason)) {
            fail(`validateMove did not refuse moving the opponent's piece ${squareCode(from)}->${squareCode(to)}`);
          }
          continue;
        }
        const m = moveFor(from, to);
        const shouldBeLegal = from !== to && legalSet.has(m);
        if (res.legal !== shouldBeLegal) {
          fail(`validateMove(${squareCode(from)}->${squareCode(to)}) legal=${res.legal}, generator says ${shouldBeLegal}`);
        } else if (res.legal && res.move !== m) {
          fail(`validateMove returned ${moveText(res.move)} for ${squareCode(from)}->${squareCode(to)}`);
        } else if (!res.legal && (!res.reason || res.reason === 'That move is not legal in the current position.')) {
          fail(`no specific explanation for ${squareCode(from)}->${squareCode(to)}: "${res.reason}"`);
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Snapshots for make/unmake                                           */
/* ------------------------------------------------------------------ */

function snapshot(pos: Position) {
  return {
    board: Array.from(pos.board),
    pSq: Array.from(pos.pSq),
    pType: Array.from(pos.pType),
    pOwner: Array.from(pos.pOwner),
    turn: pos.turn,
    shieldAvail: Array.from(pos.shieldAvail),
    shieldOwner: pos.shieldOwner,
    shieldCenter: pos.shieldCenter,
    halfmoveClock: pos.halfmoveClock,
    ply: pos.ply,
    hash: [pos.hashLo, pos.hashHi],
    irreversiblePly: pos.irreversiblePly,
    historyLength: pos.histLo.length,
    moves: pos.moveList(),
    lastMove: pos.lastMove(),
    lastCaptured: pos.lastCaptured(),
    repetitions: pos.repetitionCount(),
    legal: texts(getLegalMoves(pos)),
  };
}

/** A brand-new Position with the same complete position (placement, side to move, shield state). */
function rebuild(pos: Position): Position {
  return Position.fromSetup({
    pieces: pos.livePieces().map((p) => ({ type: p.type, owner: p.owner, square: p.square })),
    turn: pos.turn,
    shieldAvailable: [pos.shieldAvail[0] === 1, pos.shieldAvail[1] === 1],
    activeShield: pos.shieldOwner >= 0 ? { owner: pos.shieldOwner as Player, center: pos.shieldCenter } : null,
    halfmoveClock: pos.halfmoveClock,
    rules: pos.rules,
  });
}

/** Canonical description of the complete position used for repetition (placement + side + shield state). */
function positionKey(pos: Position): string {
  let cells = '';
  for (let sq = 0; sq < 128; sq++) {
    const id = pos.board[sq];
    cells += id < 0 ? '..' : `${pos.pOwner[id]}${pos.pType[id]}`;
  }
  return `${cells}|${pos.turn}|${pos.shieldAvail[0]}${pos.shieldAvail[1]}|${pos.shieldOwner}@${pos.shieldCenter}`;
}

/* ================================================================== */
/* 1. Notation and move encoding (the helpers above rely on these)     */
/* ================================================================== */

describe('square notation and move encoding', () => {
  it('parses the notations used in these tests to the documented square indices', () => {
    expect(parseSquare('Su:A1')).toBe(0);
    expect(parseSquare('Su:H8')).toBe(63);
    expect(parseSquare('Sh:A1')).toBe(64);
    expect(parseSquare('Sh:H8')).toBe(127);
    expect(parseSquare('Su:D4')).toBe(makeSquare(0, 3, 3));
    expect(parseSquare('Surface D4')).toBe(27);
    expect(parseSquare('Shadow D4')).toBe(91);
    expect(mirrorSquare(S('Su:D4'))).toBe(S('Sh:D4'));
    expect(mirrorSquare(S('Sh:H8'))).toBe(S('Su:H8'));
    expect(squareCode(S('Sh:c3'))).toBe('Sh:C3');
  });

  it('encodes and decodes every from / to / kind combination losslessly', () => {
    let bad = 0;
    for (let from = 0; from < 128; from++) {
      for (let to = 0; to < 128; to++) {
        for (const kind of [MoveKind.Normal, MoveKind.Shift, MoveKind.Shield, MoveKind.Pass]) {
          const m = encodeMove(from, to, kind);
          if (moveFrom(m) !== from || moveTo(m) !== to || moveKind(m) !== kind) bad++;
        }
      }
    }
    expect(bad).toBe(0);
    expect(moveFor(S('Su:D5'), S('Sh:D5'))).toBe(encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Shift));
    expect(moveFor(S('Su:D5'), S('Su:D6'))).toBe(encodeMove(S('Su:D5'), S('Su:D6'), MoveKind.Normal));
  });
});

/* ================================================================== */
/* 2. Official starting position                                       */
/* ================================================================== */

/** The starting layout exactly as written in the specification. */
const SPEC_START: ReadonlyArray<[Player, PieceType, string]> = [
  // Blue - Surface
  [BLUE, Tower, 'Su:A1'],
  [BLUE, Guard, 'Su:C1'],
  [BLUE, Core, 'Su:F1'],
  [BLUE, Lancer, 'Su:H2'],
  // Blue - Shadow
  [BLUE, Warden, 'Sh:A1'],
  [BLUE, Guard, 'Sh:C1'],
  [BLUE, Shifter, 'Sh:F1'],
  [BLUE, Lancer, 'Sh:H2'],
  // Purple - Surface
  [PURPLE, Tower, 'Su:H8'],
  [PURPLE, Guard, 'Su:F8'],
  [PURPLE, Core, 'Su:C8'],
  [PURPLE, Lancer, 'Su:A7'],
  // Purple - Shadow
  [PURPLE, Warden, 'Sh:H8'],
  [PURPLE, Guard, 'Sh:F8'],
  [PURPLE, Shifter, 'Sh:C8'],
  [PURPLE, Lancer, 'Sh:A7'],
];

/** Blue's 26 initial actions, derived by hand from the rules. */
const BLUE_INITIAL_ACTIONS = [
  // Surface Tower A1: up to A4 (A5 would be four squares), right only to B1 (own Guard on C1).
  'Su:A1-Su:A2',
  'Su:A1-Su:A3',
  'Su:A1-Su:A4',
  'Su:A1-Su:B1',
  // Surface Guard C1.
  'Su:C1-Su:B1',
  'Su:C1-Su:D1',
  'Su:C1-Su:C2',
  // Surface Core F1.
  'Su:F1-Su:E1',
  'Su:F1-Su:G1',
  'Su:F1-Su:E2',
  'Su:F1-Su:F2',
  'Su:F1-Su:G2',
  // Surface Lancer H2 (F1 holds the own Core).
  'Su:H2-Su:F3',
  'Su:H2-Su:G4',
  // Shadow Warden A1: one diagonal step + the shield.
  'Sh:A1-Sh:B2',
  'Sh:A1 shield',
  // Shadow Guard C1.
  'Sh:C1-Sh:B1',
  'Sh:C1-Sh:D1',
  'Sh:C1-Sh:C2',
  // Shadow Shifter F1 (cannot shift: Surface F1 holds the own Core).
  'Sh:F1-Sh:E1',
  'Sh:F1-Sh:G1',
  'Sh:F1-Sh:E2',
  'Sh:F1-Sh:F2',
  'Sh:F1-Sh:G2',
  // Shadow Lancer H2 (F1 holds the own Shifter).
  'Sh:H2-Sh:F3',
  'Sh:H2-Sh:G4',
];

const rotate180 = (sq: Square): Square => sqAt(dimIdx(sq), 7 - fileIdx(sq), 7 - rankIdx(sq));

describe('official starting position', () => {
  it('places exactly the 16 specified pieces on the specified squares and nothing else', () => {
    const pos = Position.initial();
    const specified = new Set<Square>();
    for (const [owner, type, name] of SPEC_START) {
      const sq = S(name);
      specified.add(sq);
      const id = pos.board[sq];
      expect(id, `${name} must be occupied`).toBeGreaterThanOrEqual(0);
      expect(pos.pType[id], `piece type on ${name}`).toBe(type);
      expect(pos.pOwner[id], `owner of the piece on ${name}`).toBe(owner);
      expect(pos.pSq[id]).toBe(sq);
    }
    expect(specified.size).toBe(16);
    for (let sq = 0; sq < 128; sq++) {
      if (!specified.has(sq)) expect(pos.board[sq], `${squareCode(sq)} must be empty`).toBe(-1);
    }
    expect(pos.livePieces()).toHaveLength(16);
    expect(pos.capturedPieces()).toHaveLength(0);
    for (const player of [BLUE, PURPLE] as const) {
      const mine = pos.livePieces().filter((p) => p.owner === player);
      expect(mine).toHaveLength(8);
      expect(mine.filter((p) => dimOf(p.square) === 0)).toHaveLength(4);
      expect(mine.filter((p) => dimOf(p.square) === 1)).toHaveLength(4);
    }
  });

  it('OFFICIAL_SETUP, Position.initial() and createMatch() all use the specified layout', () => {
    const fromSpec = SPEC_START.map(([owner, type, name]) => `${owner}${type}@${squareCode(S(name))}`).sort();
    expect(OFFICIAL_SETUP.map((p) => `${p.owner}${p.type}@${squareCode(p.square)}`).sort()).toEqual(fromSpec);
    const match = createMatch({ now: 0 });
    expect(match.result).toBeNull();
    expect(match.records).toHaveLength(0);
    expect(
      match.position
        .livePieces()
        .map((p) => `${p.owner}${p.type}@${squareCode(p.square)}`)
        .sort(),
    ).toEqual(fromSpec);
  });

  it('starts with Blue to move, both shield charges, no active shield and a clean clock', () => {
    const pos = Position.initial();
    expect(pos.turn).toBe(BLUE);
    expect(Array.from(pos.shieldAvail)).toEqual([1, 1]);
    expect(pos.shieldOwner).toBe(-1);
    expect(pos.halfmoveClock).toBe(0);
    expect(pos.ply).toBe(0);
  });

  it('offers Blue exactly 26 legal actions, which are exactly the hand-derived list', () => {
    const pos = Position.initial();
    const moves = getLegalMoves(pos);
    expect(BLUE_INITIAL_ACTIONS).toHaveLength(26);
    expect(moves).toHaveLength(26);
    expect(texts(moves)).toEqual([...BLUE_INITIAL_ACTIONS].sort());
    expect(createMatch({ now: 0 }).position.turn).toBe(BLUE);
    expect(getLegalMoves(createMatch({ now: 0 }).position)).toHaveLength(26);
  });

  it('is point-symmetric: Purple moving first (Test Lab option) gets the 180-degree-rotated 26 actions', () => {
    const blue = getLegalMoves(Position.initial());
    const purple = getLegalMoves(Position.initial({ firstPlayer: PURPLE }));
    expect(purple).toHaveLength(26);
    const rotated = blue.map((m) => encodeMove(rotate180(moveFrom(m)), rotate180(moveTo(m)), moveKind(m)));
    expect(texts(purple)).toEqual(texts(rotated));
  });
});

/* ================================================================== */
/* 3. Movement patterns - exact destination sets                       */
/* ================================================================== */

/** Lone piece (no shield charges, so a Warden only has movement actions). */
function expectLoneTargets(type: PieceType, from: string, normal: string[], shift: string[] = []): void {
  const pos = build([P(type, BLUE, from)], { shieldAvailable: [false, false] });
  const label = `${PIECE_NAMES[type]} on ${from}`;
  expect(normalTargets(pos, from), label).toEqual(codes(...normal));
  expect(shiftTargets(pos, from), label).toEqual(codes(...shift));
  expect(getLegalMoves(pos), label).toHaveLength(normal.length + shift.length);
}

/** Totals over all 128 squares of an otherwise empty board, from simple combinatorics on an 8x8 board. */
const LONE_PIECE_TOTALS: Record<PieceType, number> = {
  [Core]: 2 * 420, // king steps on an 8x8 board
  [Guard]: 2 * 224, // orthogonal single steps
  [Tower]: 2 * 576, // 16 lines x 36 ordered pairs at distance 1..3
  [Lancer]: 2 * 336, // knight moves
  [Shifter]: 2 * 420 + 128, // king steps + one shift from every square
  [Warden]: 2 * 196, // diagonal single steps
  [PieceType.Ram]: 2 * 420, // king steps (a lone Ram has nothing to push)
};

describe('movement patterns: exact destination sets', () => {
  it('Core: exactly one square in each of the eight directions, never off the board, never to the other board', () => {
    expectLoneTargets(Core, 'Su:D5', ['Su:C4', 'Su:D4', 'Su:E4', 'Su:C5', 'Su:E5', 'Su:C6', 'Su:D6', 'Su:E6']);
    expectLoneTargets(Core, 'Sh:E4', ['Sh:D3', 'Sh:E3', 'Sh:F3', 'Sh:D4', 'Sh:F4', 'Sh:D5', 'Sh:E5', 'Sh:F5']);
    // Corners (including the two that border the other board in the square numbering: Su:H8=63 / Sh:A1=64).
    expectLoneTargets(Core, 'Su:A1', ['Su:A2', 'Su:B1', 'Su:B2']);
    expectLoneTargets(Core, 'Su:H1', ['Su:G1', 'Su:G2', 'Su:H2']);
    expectLoneTargets(Core, 'Su:A8', ['Su:A7', 'Su:B7', 'Su:B8']);
    expectLoneTargets(Core, 'Su:H8', ['Su:G7', 'Su:G8', 'Su:H7']);
    expectLoneTargets(Core, 'Sh:A1', ['Sh:A2', 'Sh:B1', 'Sh:B2']);
    expectLoneTargets(Core, 'Sh:H8', ['Sh:G7', 'Sh:G8', 'Sh:H7']);
    // Edges.
    expectLoneTargets(Core, 'Su:A4', ['Su:A3', 'Su:A5', 'Su:B3', 'Su:B4', 'Su:B5']);
    expectLoneTargets(Core, 'Su:H5', ['Su:G4', 'Su:G5', 'Su:G6', 'Su:H4', 'Su:H6']);
    expectLoneTargets(Core, 'Sh:E8', ['Sh:D7', 'Sh:D8', 'Sh:E7', 'Sh:F7', 'Sh:F8']);
    expectLoneTargets(Core, 'Sh:C1', ['Sh:B1', 'Sh:D1', 'Sh:B2', 'Sh:C2', 'Sh:D2']);
  });

  it('Guard: exactly one square horizontally or vertically, never diagonally', () => {
    expectLoneTargets(Guard, 'Sh:D5', ['Sh:D4', 'Sh:D6', 'Sh:C5', 'Sh:E5']);
    expectLoneTargets(Guard, 'Su:E4', ['Su:E3', 'Su:E5', 'Su:D4', 'Su:F4']);
    expectLoneTargets(Guard, 'Su:A1', ['Su:A2', 'Su:B1']);
    expectLoneTargets(Guard, 'Su:H1', ['Su:G1', 'Su:H2']);
    expectLoneTargets(Guard, 'Sh:A8', ['Sh:A7', 'Sh:B8']);
    expectLoneTargets(Guard, 'Sh:H8', ['Sh:H7', 'Sh:G8']);
    expectLoneTargets(Guard, 'Su:H5', ['Su:H4', 'Su:H6', 'Su:G5']);
    expectLoneTargets(Guard, 'Sh:D1', ['Sh:C1', 'Sh:E1', 'Sh:D2']);
    // No diagonal destination even though all diagonal neighbours are empty.
    const pos = build([P(Guard, BLUE, 'Sh:D5')]);
    for (const diag of ['Sh:C4', 'Sh:E4', 'Sh:C6', 'Sh:E6']) {
      expect(isLegalMove(pos, encodeMove(S('Sh:D5'), S(diag)))).toBe(false);
    }
  });

  it('Tower: one to three squares horizontally or vertically - never four or more, never diagonally', () => {
    expectLoneTargets(Tower, 'Su:D5', [
      'Su:D6', 'Su:D7', 'Su:D8', // north (board edge)
      'Su:D4', 'Su:D3', 'Su:D2', // south (D1 would be four squares)
      'Su:E5', 'Su:F5', 'Su:G5', // east (H5 would be four squares)
      'Su:C5', 'Su:B5', 'Su:A5', // west (board edge)
    ]);
    expectLoneTargets(Tower, 'Su:A1', ['Su:A2', 'Su:A3', 'Su:A4', 'Su:B1', 'Su:C1', 'Su:D1']);
    expectLoneTargets(Tower, 'Sh:H8', ['Sh:H7', 'Sh:H6', 'Sh:H5', 'Sh:G8', 'Sh:F8', 'Sh:E8']);
    expectLoneTargets(Tower, 'Su:E1', ['Su:E2', 'Su:E3', 'Su:E4', 'Su:F1', 'Su:G1', 'Su:H1', 'Su:D1', 'Su:C1', 'Su:B1']);
    expectLoneTargets(Tower, 'Sh:A5', ['Sh:A6', 'Sh:A7', 'Sh:A8', 'Sh:A4', 'Sh:A3', 'Sh:A2', 'Sh:B5', 'Sh:C5', 'Sh:D5']);
    const pos = build([P(Tower, BLUE, 'Su:A1')]);
    for (const far of ['Su:A5', 'Su:A8', 'Su:E1', 'Su:H1', 'Su:B2', 'Su:C3']) {
      expect(isLegalMove(pos, encodeMove(S('Su:A1'), S(far))), far).toBe(false);
    }
  });

  it('Lancer: the eight L-shaped jumps, clipped at edges and corners', () => {
    expectLoneTargets(Lancer, 'Su:D5', ['Su:C3', 'Su:E3', 'Su:B4', 'Su:F4', 'Su:B6', 'Su:F6', 'Su:C7', 'Su:E7']);
    expectLoneTargets(Lancer, 'Su:A1', ['Su:B3', 'Su:C2']);
    expectLoneTargets(Lancer, 'Su:H1', ['Su:G3', 'Su:F2']);
    expectLoneTargets(Lancer, 'Sh:A8', ['Sh:B6', 'Sh:C7']);
    expectLoneTargets(Lancer, 'Sh:H8', ['Sh:G6', 'Sh:F7']);
    expectLoneTargets(Lancer, 'Su:B1', ['Su:A3', 'Su:C3', 'Su:D2']);
    expectLoneTargets(Lancer, 'Su:H4', ['Su:G2', 'Su:F3', 'Su:F5', 'Su:G6']);
    expectLoneTargets(Lancer, 'Sh:G7', ['Sh:E8', 'Sh:E6', 'Sh:F5', 'Sh:H5']);
  });

  it('Shifter: one square in any direction plus a shift to the identical coordinate on the other board', () => {
    expectLoneTargets(
      Shifter,
      'Su:D5',
      ['Su:C4', 'Su:D4', 'Su:E4', 'Su:C5', 'Su:E5', 'Su:C6', 'Su:D6', 'Su:E6'],
      ['Sh:D5'],
    );
    expectLoneTargets(Shifter, 'Sh:A1', ['Sh:A2', 'Sh:B1', 'Sh:B2'], ['Su:A1']);
    expectLoneTargets(Shifter, 'Su:H8', ['Su:G8', 'Su:G7', 'Su:H7'], ['Sh:H8']);
    expectLoneTargets(Shifter, 'Sh:H1', ['Sh:G1', 'Sh:G2', 'Sh:H2'], ['Su:H1']);
    expectLoneTargets(Shifter, 'Su:A5', ['Su:A4', 'Su:A6', 'Su:B4', 'Su:B5', 'Su:B6'], ['Sh:A5']);
  });

  it('Warden: exactly one square diagonally (the shield is a separate, non-moving action)', () => {
    expectLoneTargets(Warden, 'Sh:D5', ['Sh:C4', 'Sh:E4', 'Sh:C6', 'Sh:E6']);
    expectLoneTargets(Warden, 'Sh:A1', ['Sh:B2']);
    expectLoneTargets(Warden, 'Sh:H1', ['Sh:G2']);
    expectLoneTargets(Warden, 'Sh:A8', ['Sh:B7']);
    expectLoneTargets(Warden, 'Sh:H8', ['Sh:G7']);
    expectLoneTargets(Warden, 'Sh:H4', ['Sh:G3', 'Sh:G5']);
    expectLoneTargets(Warden, 'Su:D1', ['Su:C2', 'Su:E2']);
    // With a shield charge the Warden additionally has exactly one shield action, raised on its own square.
    const pos = build([P(Warden, BLUE, 'Sh:D5')], { shieldAvailable: [true, true] });
    const fromWarden = getLegalMovesFrom(pos, S('Sh:D5'));
    expect(fromWarden).toHaveLength(5);
    expect(fromWarden.filter((m) => moveKind(m) === MoveKind.Shield)).toEqual([shieldMove(S('Sh:D5'))]);
    expect(normalTargets(pos, 'Sh:D5')).toEqual(codes('Sh:C4', 'Sh:E4', 'Sh:C6', 'Sh:E6'));
  });

  for (const type of ALL_TYPES) {
    it(`${PIECE_NAMES[type]}: on each of the 128 squares of an otherwise empty board the actions are exactly the rule's`, () => {
      const mismatches: string[] = [];
      let total = 0;
      for (let sq = 0; sq < 128; sq++) {
        const pos = Position.fromSetup({ pieces: [{ type, owner: BLUE, square: sq }], shieldAvailable: [false, false] });
        const moves = getLegalMoves(pos);
        const got = texts(moves);
        const want = texts(referenceMoves(pos));
        if (got.join() !== want.join()) mismatches.push(`${squareCode(sq)}: got [${got}] want [${want}]`);
        for (const m of moves) {
          if (moveFrom(m) !== sq) mismatches.push(`${squareCode(sq)}: action ${moveText(m)} starts elsewhere`);
          if (moveKind(m) === MoveKind.Normal && dimOf(moveTo(m)) !== dimOf(sq)) {
            mismatches.push(`${squareCode(sq)}: normal move ${moveText(m)} changes board`);
          }
        }
        total += moves.length;
      }
      expect(mismatches).toEqual([]);
      expect(total).toBe(LONE_PIECE_TOTALS[type]);
    });
  }
});

/* ================================================================== */
/* 4. Blocking: friendly pieces, Tower obstruction, Lancer jumps       */
/* ================================================================== */

const BLOCK_CASES: ReadonlyArray<{ type: PieceType; from: string; friends: string[]; expected: string[] }> = [
  { type: Core, from: 'Su:D5', friends: ['Su:D6', 'Su:E6', 'Su:C4'], expected: ['Su:C5', 'Su:E5', 'Su:C6', 'Su:D4', 'Su:E4'] },
  { type: Guard, from: 'Su:D5', friends: ['Su:D6', 'Su:C5'], expected: ['Su:D4', 'Su:E5'] },
  {
    type: Tower,
    from: 'Su:D5',
    friends: ['Su:D7', 'Su:F5', 'Su:C5'],
    expected: ['Su:D6', 'Su:E5', 'Su:D4', 'Su:D3', 'Su:D2'],
  },
  {
    type: Lancer,
    from: 'Su:D5',
    friends: ['Su:E7', 'Su:B4'],
    expected: ['Su:C3', 'Su:E3', 'Su:F4', 'Su:B6', 'Su:F6', 'Su:C7'],
  },
  {
    type: Shifter,
    from: 'Su:D5',
    friends: ['Su:C6', 'Su:E4', 'Sh:D5'],
    expected: ['Su:C4', 'Su:D4', 'Su:C5', 'Su:E5', 'Su:D6', 'Su:E6'],
  },
  { type: Warden, from: 'Sh:D5', friends: ['Sh:C4', 'Sh:E6'], expected: ['Sh:E4', 'Sh:C6'] },
];

const KING_RING = (center: string): string[] => {
  const c = S(center);
  const out: string[] = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      out.push(squareCode(sqAt(dimIdx(c), fileIdx(c) + df, rankIdx(c) + dr)));
    }
  }
  return out;
};

describe('blocking by friendly pieces', () => {
  for (const { type, from, friends, expected } of BLOCK_CASES) {
    it(`${PIECE_NAMES[type]} on ${from} cannot land on friendly pieces (${friends.join(', ')})`, () => {
      const pos = build([P(type, BLUE, from), ...friends.map((f) => P(Guard, BLUE, f)), P(Core, PURPLE, 'Su:H1')], {
        shieldAvailable: [false, false],
      });
      expect(normalTargets(pos, from)).toEqual(codes(...expected));
      if (type === Shifter) expect(shiftTargets(pos, from)).toEqual([]);
      for (const f of friends) {
        expect(isLegalMove(pos, moveFor(S(from), S(f))), `${from}->${f}`).toBe(false);
        const reason = reasonOf(validateMove(pos, S(from), S(f)));
        if (dimOf(S(f)) === dimOf(S(from))) expect(reason).toBe('You cannot land on one of your own pieces.');
        else {
          expect(reason).toBe(
            `${label(S(f))} is occupied. A dimension shift needs an empty destination and can never capture.`,
          );
        }
      }
    });
  }

  it('a piece completely surrounded by its own pieces has no move at all (Core, Shifter, Tower)', () => {
    for (const type of [Core, Shifter, Tower]) {
      const ring = KING_RING('Su:D5');
      const extra = type === Shifter ? ['Sh:D5'] : [];
      const pos = build([P(type, BLUE, 'Su:D5'), ...[...ring, ...extra].map((f) => P(Guard, BLUE, f))]);
      expect(getLegalMovesFrom(pos, S('Su:D5')), PIECE_NAMES[type]).toEqual([]);
    }
  });

  it('a Guard boxed in orthogonally cannot escape diagonally, even though every diagonal square is empty', () => {
    const pos = build([P(Guard, BLUE, 'Su:D5'), ...['Su:D4', 'Su:D6', 'Su:C5', 'Su:E5'].map((f) => P(Guard, BLUE, f))]);
    expect(getLegalMovesFrom(pos, S('Su:D5'))).toEqual([]);
  });

  it('a Warden boxed in diagonally cannot escape orthogonally, even though every orthogonal square is empty', () => {
    const pos = build([P(Warden, BLUE, 'Sh:D5'), ...['Sh:C4', 'Sh:E4', 'Sh:C6', 'Sh:E6'].map((f) => P(Guard, BLUE, f))], {
      shieldAvailable: [false, false],
    });
    expect(getLegalMovesFrom(pos, S('Sh:D5'))).toEqual([]);
  });

  it('a Lancer whose eight landing squares hold its own pieces has no move, even with an empty ring around it', () => {
    const targets = ['Su:C3', 'Su:E3', 'Su:B4', 'Su:F4', 'Su:B6', 'Su:F6', 'Su:C7', 'Su:E7'];
    const pos = build([P(Lancer, BLUE, 'Su:D5'), ...targets.map((f) => P(Guard, BLUE, f))]);
    expect(getLegalMovesFrom(pos, S('Su:D5'))).toEqual([]);
  });
});

describe('Tower obstruction', () => {
  it('cannot jump over a friendly piece', () => {
    const pos = build([P(Tower, BLUE, 'Su:A1'), P(Guard, BLUE, 'Su:A2'), P(Guard, BLUE, 'Su:C1')]);
    expect(normalTargets(pos, 'Su:A1')).toEqual(codes('Su:B1'));
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:A3')))).toBe(
      "The Tower's path is blocked at A2. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:A4')))).toBe(
      "The Tower's path is blocked at A2. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:D1')))).toBe(
      "The Tower's path is blocked at C1. Towers cannot jump over pieces.",
    );
  });

  it('captures the first enemy on each ray but can never reach past it', () => {
    const pos = build([
      P(Tower, BLUE, 'Su:D5'),
      P(Guard, PURPLE, 'Su:D6'), // north: first enemy, adjacent
      P(Lancer, PURPLE, 'Su:D7'), // ... and one behind it
      P(Guard, PURPLE, 'Su:F5'), // east: first enemy two squares away
      P(Core, PURPLE, 'Su:G5'), // ... and one behind it
      P(Warden, PURPLE, 'Su:D3'), // south: first enemy two squares away
    ]);
    expect(normalTargets(pos, 'Su:D5')).toEqual(
      codes('Su:D6', 'Su:E5', 'Su:F5', 'Su:D4', 'Su:D3', 'Su:C5', 'Su:B5', 'Su:A5'),
    );
    for (const capture of ['Su:D6', 'Su:F5', 'Su:D3']) {
      expect(isCapture(pos, encodeMove(S('Su:D5'), S(capture))), capture).toBe(true);
    }
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:D7')))).toBe(
      "The Tower's path is blocked at D6. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:D8')))).toBe(
      "The Tower's path is blocked at D6. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:G5')))).toBe(
      "The Tower's path is blocked at F5. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:D2')))).toBe(
      "The Tower's path is blocked at D3. Towers cannot jump over pieces.",
    );
  });

  it('cannot jump over an enemy piece onto an empty square either', () => {
    const pos = build([P(Tower, BLUE, 'Sh:H8'), P(Guard, BLUE, 'Sh:H6'), P(Lancer, PURPLE, 'Sh:G8')]);
    // South: H7 then own Guard. West: captures G8, nothing beyond.
    expect(normalTargets(pos, 'Sh:H8')).toEqual(codes('Sh:H7', 'Sh:G8'));
    expect(isLegalMove(pos, encodeMove(S('Sh:H8'), S('Sh:F8')))).toBe(false);
    expect(isLegalMove(pos, encodeMove(S('Sh:H8'), S('Sh:E8')))).toBe(false);
  });
});

describe('Lancer jumps', () => {
  const ring = [...KING_RING('Su:D5'), 'Su:D3', 'Su:D7', 'Su:B5', 'Su:F5'];
  const lTargets = ['Su:C3', 'Su:E3', 'Su:B4', 'Su:F4', 'Su:B6', 'Su:F6', 'Su:C7', 'Su:E7'];

  it('jumps over a full wall of friendly pieces', () => {
    const pos = build([P(Lancer, BLUE, 'Su:D5'), ...ring.map((sq) => P(Guard, BLUE, sq))]);
    expect(normalTargets(pos, 'Su:D5')).toEqual(codes(...lTargets));
  });

  it('jumps over a full wall of enemy pieces, capturing only on its landing square', () => {
    const pos = build([
      P(Lancer, BLUE, 'Su:D5'),
      ...ring.map((sq) => P(Guard, PURPLE, sq)),
      P(Tower, PURPLE, 'Su:E7'), // enemy on a landing square: capturable
      P(Guard, BLUE, 'Su:C3'), // friend on a landing square: excluded
    ]);
    expect(normalTargets(pos, 'Su:D5')).toEqual(codes('Su:E3', 'Su:B4', 'Su:F4', 'Su:B6', 'Su:F6', 'Su:C7', 'Su:E7'));
    const capture = encodeMove(S('Su:D5'), S('Su:E7'));
    expect(capturedBy(pos, capture)).toBe(pos.board[S('Su:E7')]);
    for (const wall of ring) expect(isLegalMove(pos, encodeMove(S('Su:D5'), S(wall))), wall).toBe(false);
  });
});

/* ================================================================== */
/* 5. Captures                                                         */
/* ================================================================== */

const CAPTURE_CASES: ReadonlyArray<{ type: PieceType; from: string; to: string }> = [
  { type: Core, from: 'Su:D5', to: 'Su:E6' },
  { type: Core, from: 'Sh:D5', to: 'Sh:D4' },
  { type: Guard, from: 'Su:D5', to: 'Su:D6' },
  { type: Guard, from: 'Sh:D5', to: 'Sh:C5' },
  { type: Tower, from: 'Su:D5', to: 'Su:D8' },
  { type: Tower, from: 'Sh:D5', to: 'Sh:A5' },
  { type: Lancer, from: 'Su:D5', to: 'Su:E7' },
  { type: Lancer, from: 'Sh:D5', to: 'Sh:B4' },
  { type: Shifter, from: 'Su:D5', to: 'Su:C4' },
  { type: Shifter, from: 'Sh:D5', to: 'Sh:E6' },
  { type: Warden, from: 'Sh:D5', to: 'Sh:C6' },
  { type: Warden, from: 'Su:D5', to: 'Su:E4' },
];

describe('captures', () => {
  CAPTURE_CASES.forEach(({ type, from, to }, i) => {
    const victimType = ALL_TYPES[i % ALL_TYPES.length];
    it(`${PIECE_NAMES[type]} ${from} captures a ${PIECE_NAMES[victimType]} by landing on ${to}; it is removed permanently`, () => {
      const pos = build([P(type, BLUE, from), P(victimType, PURPLE, to), P(Core, PURPLE, 'Su:H1')]);
      const attacker = pos.board[S(from)];
      const victim = pos.board[S(to)];
      const m = encodeMove(S(from), S(to), MoveKind.Normal);

      expect(isLegalMove(pos, m)).toBe(true);
      expect(validateMove(pos, S(from), S(to))).toEqual({ legal: true, move: m });
      expect(isCapture(pos, m)).toBe(true);
      expect(capturedBy(pos, m)).toBe(victim);
      expect(canLandOn(pos, BLUE, S(to))).toBe(true);
      expect(canCaptureAt(pos, BLUE, S(to))).toBe(true);

      pos.makeMove(m);
      expect(pos.pSq[victim]).toBe(-1);
      expect(Array.from(pos.board)).not.toContain(victim);
      expect(pos.board[S(to)]).toBe(attacker);
      expect(pos.board[S(from)]).toBe(-1);
      expect(pos.pSq[attacker]).toBe(S(to));
      expect(pos.lastCaptured()).toBe(victim);
      expect(pos.livePieces().map((p) => p.id)).not.toContain(victim);
      expect(pos.capturedPieces()).toEqual([{ id: victim, type: victimType, owner: PURPLE, square: -1 }]);
      expect(pos.turn).toBe(PURPLE);
      // The captured piece takes no further part: Purple's only actions come from its remaining Core.
      for (const reply of getLegalMoves(pos)) expect(moveFrom(reply)).toBe(S('Su:H1'));
    });
  });

  it('can never capture an own piece (every type, every pattern destination)', () => {
    for (const type of ALL_TYPES) {
      const from = type === Warden ? 'Sh:D5' : 'Su:D5';
      const lone = build([P(type, BLUE, from)], { shieldAvailable: [false, false] });
      for (const dest of normalTargets(lone, from)) {
        const pos = build([P(type, BLUE, from), P(Lancer, BLUE, dest)], { shieldAvailable: [false, false] });
        expect(normalTargets(pos, from), `${PIECE_NAMES[type]} ${from} vs own piece on ${dest}`).not.toContain(dest);
        expect(canLandOn(pos, BLUE, S(dest))).toBe(false);
        expect(canCaptureAt(pos, BLUE, S(dest))).toBe(false);
        expect(reasonOf(validateMove(pos, S(from), S(dest)))).toBe('You cannot land on one of your own pieces.');
      }
    }
  });

  it('canLandOn / canCaptureAt distinguish empty, friendly and enemy squares', () => {
    const pos = build([P(Guard, BLUE, 'Su:B2'), P(Guard, PURPLE, 'Su:B3')]);
    expect(canLandOn(pos, BLUE, S('Su:C2'))).toBe(true);
    expect(canCaptureAt(pos, BLUE, S('Su:C2'))).toBe(false);
    expect(canLandOn(pos, BLUE, S('Su:B2'))).toBe(false);
    expect(canLandOn(pos, BLUE, S('Su:B3'))).toBe(true);
    expect(canCaptureAt(pos, BLUE, S('Su:B3'))).toBe(true);
    expect(canLandOn(pos, PURPLE, S('Su:B3'))).toBe(false);
    expect(canCaptureAt(pos, PURPLE, S('Su:B2'))).toBe(true);
    // A capture onto the same coordinate of the OTHER board is not possible: boards are separate squares.
    expect(isLegalMove(pos, encodeMove(S('Su:B2'), S('Sh:B3')))).toBe(false);
  });

  it('a shift never captures: an enemy on the identical square blocks the shift instead', () => {
    const pos = build([P(Shifter, BLUE, 'Su:D5'), P(Guard, PURPLE, 'Sh:D5'), P(Core, PURPLE, 'Su:H1')]);
    const shift = encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Shift);
    expect(shiftTargets(pos, 'Su:D5')).toEqual([]);
    expect(isLegalMove(pos, shift)).toBe(false);
    expect(isLegalMove(pos, encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Normal))).toBe(false);
    expect(capturedBy(pos, shift)).toBe(-1);
    expect(isCapture(pos, shift)).toBe(false);
    expect(canShift(pos, pos.board[S('Su:D5')])).toBe(false);
    expect(getLegalMoves(pos).some((m) => moveTo(m) === S('Sh:D5'))).toBe(false);
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Sh:D5')))).toBe(
      'Shadow D5 is occupied. A dimension shift needs an empty destination and can never capture.',
    );
    expect(reasonOf(validateEncodedMove(pos, shift))).toBe(
      'Shadow D5 is occupied. A dimension shift needs an empty destination and can never capture.',
    );
  });

  it('a legal shift lands on an empty square and never removes a piece', () => {
    const pos = build([P(Shifter, BLUE, 'Sh:E5'), P(Guard, PURPLE, 'Sh:E6'), P(Guard, PURPLE, 'Su:E6')]);
    const shift = encodeMove(S('Sh:E5'), S('Su:E5'), MoveKind.Shift);
    expect(isCapture(pos, shift)).toBe(false);
    pos.makeMove(shift);
    expect(pos.livePieces()).toHaveLength(3);
    expect(pos.capturedPieces()).toHaveLength(0);
    expect(pos.lastCaptured()).toBe(-1);
  });

  it('via playMove: Purple captures too and the record reports the captured piece', () => {
    let match = createMatch({
      setup: {
        pieces: [P(Guard, BLUE, 'Su:B5'), P(Core, BLUE, 'Su:F1'), P(Lancer, PURPLE, 'Su:A7'), P(Core, PURPLE, 'Su:C8')],
        turn: PURPLE,
      },
      now: 0,
    });
    const victim = match.position.board[S('Su:B5')];
    match = playMove(match, encodeMove(S('Su:A7'), S('Su:B5')), { now: 1 });
    expect(match.records[0].captured).toEqual({ id: victim, type: Guard, owner: BLUE, square: S('Su:B5') });
    expect(match.records[0].player).toBe(PURPLE);
    expect(match.position.pSq[victim]).toBe(-1);
    expect(match.position.turn).toBe(BLUE);
    expect(match.result).toBeNull();
  });

  it('a captured piece never comes back during the rest of the game', () => {
    let match = createMatch({
      setup: {
        pieces: [
          P(Lancer, BLUE, 'Su:D5'),
          P(Guard, BLUE, 'Su:B2'),
          P(Core, BLUE, 'Su:G2'),
          P(Tower, PURPLE, 'Su:E7'),
          P(Core, PURPLE, 'Su:H8'),
          P(Guard, PURPLE, 'Sh:D6'),
        ],
      },
      now: 0,
    });
    match = playMove(match, encodeMove(S('Su:D5'), S('Su:E7')), { now: 1 });
    const victim = match.records[0].captured!.id;
    expect(match.records[0].captured!.type).toBe(Tower);
    const rng = mulberry32(4242);
    let plies = 0;
    while (plies < 60 && !match.result) {
      match = playMove(match, pick(rng, getLegalMoves(match.position)), { now: 2 + plies });
      plies++;
      expect(match.position.pSq[victim]).toBe(-1);
      expect(Array.from(match.position.board)).not.toContain(victim);
      expect(match.position.livePieces().length).toBeLessThanOrEqual(5);
    }
    expect(plies).toBeGreaterThan(10);
  });

  it('capturing the Core removes it like any other piece; the game simply continues', () => {
    let match = createMatch({
      setup: {
        pieces: [P(Guard, BLUE, 'Su:C7'), P(Core, BLUE, 'Su:F1'), P(Core, PURPLE, 'Su:C8'), P(Guard, PURPLE, 'Sh:F8')],
      },
      now: 0,
    });
    match = playMove(match, encodeMove(S('Su:C7'), S('Su:C8')), { now: 1 });
    expect(match.records[0].captured?.type).toBe(Core);
    expect(match.position.findPiece(PURPLE, Core)).toBe(-1);
    expect(match.result).toBeNull();
    expect(match.position.turn).toBe(PURPLE);
  });
});

/* ================================================================== */
/* 6. Dimension shifting                                               */
/* ================================================================== */

describe('dimension shifting', () => {
  it('a Shifter shifts from the Surface to the identical, empty Shadow square', () => {
    const pos = build([P(Shifter, BLUE, 'Su:C3'), P(Core, PURPLE, 'Su:H8')]);
    const id = pos.board[S('Su:C3')];
    const m = encodeMove(S('Su:C3'), S('Sh:C3'), MoveKind.Shift);
    expect(shiftTargets(pos, 'Su:C3')).toEqual(['Sh:C3']);
    expect(canShift(pos, id)).toBe(true);
    expect(validateMove(pos, S('Su:C3'), S('Sh:C3'))).toEqual({ legal: true, move: m });
    pos.makeMove(m);
    expect(pos.pSq[id]).toBe(S('Sh:C3'));
    expect(pos.board[S('Su:C3')]).toBe(-1);
    expect(pos.board[S('Sh:C3')]).toBe(id);
    expect(dimOf(pos.pSq[id])).toBe(1);
    expect([fileOf(pos.pSq[id]), rankOf(pos.pSq[id])]).toEqual([fileOf(S('Su:C3')), rankOf(S('Su:C3'))]);
    expect(pos.livePieces()).toHaveLength(2);
    // After Purple replies, the Shifter steps on the Shadow board and may shift back.
    pos.makeMove(encodeMove(S('Su:H8'), S('Su:G8')));
    expect(normalTargets(pos, 'Sh:C3')).toEqual(
      codes('Sh:B2', 'Sh:C2', 'Sh:D2', 'Sh:B3', 'Sh:D3', 'Sh:B4', 'Sh:C4', 'Sh:D4'),
    );
    expect(shiftTargets(pos, 'Sh:C3')).toEqual(['Su:C3']);
  });

  it('a Shifter shifts from the Shadow to the identical Surface square, and back again later', () => {
    let match = createMatch({
      setup: { pieces: [P(Shifter, BLUE, 'Sh:F1'), P(Core, BLUE, 'Su:A1'), P(Core, PURPLE, 'Su:H8')] },
      now: 0,
    });
    match = playMove(match, encodeMove(S('Sh:F1'), S('Su:F1'), MoveKind.Shift), { now: 1 });
    expect(match.records[0].kind).toBe(MoveKind.Shift);
    expect(match.records[0].captured).toBeNull();
    expect(match.position.board[S('Su:F1')]).toBeGreaterThanOrEqual(0);
    expect(match.position.pType[match.position.board[S('Su:F1')]]).toBe(Shifter);
    expect(match.position.board[S('Sh:F1')]).toBe(-1);
    match = playMove(match, encodeMove(S('Su:H8'), S('Su:H7')), { now: 2 });
    match = playMove(match, encodeMove(S('Su:F1'), S('Sh:F1'), MoveKind.Shift), { now: 3 });
    expect(match.position.pType[match.position.board[S('Sh:F1')]]).toBe(Shifter);
    expect(match.position.board[S('Su:F1')]).toBe(-1);
  });

  it('a friendly or an enemy piece on the identical square blocks the shift, in both directions', () => {
    const cases: Array<[string, string, Player]> = [
      ['Su:D5', 'Sh:D5', BLUE],
      ['Su:D5', 'Sh:D5', PURPLE],
      ['Sh:B7', 'Su:B7', BLUE],
      ['Sh:B7', 'Su:B7', PURPLE],
    ];
    for (const [from, mirror, blockerOwner] of cases) {
      const pos = build([P(Shifter, BLUE, from), P(Tower, blockerOwner, mirror), P(Core, PURPLE, 'Su:H1')]);
      expect(shiftTargets(pos, from), `${from} with ${blockerOwner === BLUE ? 'friendly' : 'enemy'} on ${mirror}`).toEqual([]);
      expect(normalTargets(pos, from)).toHaveLength(8);
      expect(canShift(pos, pos.board[S(from)])).toBe(false);
      expect(reasonOf(validateMove(pos, S(from), S(mirror)))).toMatch(/is occupied\. A dimension shift needs an empty destination/);
    }
  });

  it('from every square of both boards the only shift offered is to the identical coordinate', () => {
    const errors: string[] = [];
    for (let sq = 0; sq < 128; sq++) {
      const pos = Position.fromSetup({ pieces: [{ type: Shifter, owner: BLUE, square: sq }] });
      const shifts = getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shift);
      if (shifts.length !== 1) {
        errors.push(`${squareCode(sq)}: ${shifts.length} shifts`);
        continue;
      }
      const to = moveTo(shifts[0]);
      if (dimOf(to) === dimOf(sq) || fileOf(to) !== fileOf(sq) || rankOf(to) !== rankOf(sq)) {
        errors.push(`${squareCode(sq)}: shift to ${squareCode(to)}`);
      }
      const expected = `A Shifter can only shift to the identical coordinate on the other board (${label(identicalSquareOnOtherBoard(sq))}).`;
      for (let other = 0; other < 128; other++) {
        if (dimOf(other) === dimOf(sq) || other === to) continue;
        const res = validateMove(pos, sq, other);
        if (res.legal) errors.push(`${squareCode(sq)} -> ${squareCode(other)} accepted`);
        else if (res.reason !== expected) errors.push(`${squareCode(sq)} -> ${squareCode(other)}: "${res.reason}"`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('no other piece type can change dimension, even when the identical square is empty', () => {
    const errors: string[] = [];
    for (const type of NON_SHIFTERS) {
      for (let sq = 0; sq < 128; sq++) {
        const pos = Position.fromSetup({ pieces: [{ type, owner: BLUE, square: sq }] });
        for (const m of getLegalMoves(pos)) {
          if (moveKind(m) === MoveKind.Shift || dimOf(moveTo(m)) !== dimOf(sq)) {
            errors.push(`${PIECE_NAMES[type]} ${moveText(m)}`);
          }
        }
        const expected = `${PIECE_NAMES[type]}s cannot change dimensions. Only the Shifter can travel between the Surface and Shadow boards.`;
        for (const target of [mirrorSquare(sq), (sq + 64 + 9) % 128]) {
          if (dimOf(target) === dimOf(sq)) continue;
          const res = validateMove(pos, sq, target);
          if (res.legal || res.reason !== expected) {
            errors.push(`${PIECE_NAMES[type]} ${squareCode(sq)} -> ${squareCode(target)}: ${res.legal ? 'accepted' : res.reason}`);
          }
          const encoded = encodeMove(sq, target, MoveKind.Shift);
          if (isLegalMove(pos, encoded)) errors.push(`${PIECE_NAMES[type]} shift ${moveText(encoded)} is legal`);
        }
      }
    }
    expect(errors).toEqual([]);
  });
});

/* ================================================================== */
/* 7. validateMove explanations                                        */
/* ================================================================== */

describe('validateMove rejects illegal moves with an explanation', () => {
  it('a move that does not follow the piece pattern is explained with that piece rule', () => {
    const cases: Array<[PieceType, string, string]> = [
      [Core, 'Su:D5', 'Su:D7'],
      [Core, 'Su:D5', 'Su:F7'],
      [Core, 'Su:D5', 'Su:E7'],
      [Guard, 'Su:D5', 'Su:E6'],
      [Guard, 'Su:D5', 'Su:C4'],
      [Guard, 'Su:D5', 'Su:D7'],
      [Tower, 'Su:D5', 'Su:E6'],
      [Tower, 'Su:D5', 'Su:F7'],
      [Tower, 'Su:D5', 'Su:E7'],
      [Lancer, 'Su:D5', 'Su:D7'],
      [Lancer, 'Su:D5', 'Su:F7'],
      [Lancer, 'Su:D5', 'Su:D6'],
      [Lancer, 'Su:D5', 'Su:G6'],
      [Shifter, 'Su:D5', 'Su:D7'],
      [Shifter, 'Su:D5', 'Su:F6'],
      [Warden, 'Sh:D5', 'Sh:D6'],
      [Warden, 'Sh:D5', 'Sh:C5'],
      [Warden, 'Sh:D5', 'Sh:F7'],
    ];
    for (const [type, from, to] of cases) {
      const pos = build([P(type, BLUE, from)]);
      const label = `${PIECE_NAMES[type]} ${from}->${to}`;
      expect(isLegalMove(pos, moveFor(S(from), S(to))), label).toBe(false);
      expect(reasonOf(validateMove(pos, S(from), S(to))), label).toBe(MOVEMENT_RULES[type]);
    }
    expect(MOVEMENT_RULES[Guard]).toMatch(/never diagonally/);
    expect(MOVEMENT_RULES[Warden]).toMatch(/diagonally/);
    expect(MOVEMENT_RULES[Lancer]).toMatch(/L-shape/);
    expect(MOVEMENT_RULES[Tower]).toMatch(/one to three squares/);
  });

  it('a Tower move longer than three squares is explained as such', () => {
    const pos = build([P(Tower, BLUE, 'Su:A1')]);
    for (const to of ['Su:A5', 'Su:A8', 'Su:E1', 'Su:H1']) {
      expect(reasonOf(validateMove(pos, S('Su:A1'), S(to))), to).toBe('Towers move at most three squares.');
    }
    const centre = build([P(Tower, BLUE, 'Sh:D5')]);
    expect(reasonOf(validateMove(centre, S('Sh:D5'), S('Sh:D1')))).toBe('Towers move at most three squares.');
    expect(reasonOf(validateMove(centre, S('Sh:D5'), S('Sh:H5')))).toBe('Towers move at most three squares.');
  });

  it('a Tower whose path is blocked mid-way is explained, naming the blocking square', () => {
    const pos = build([P(Tower, BLUE, 'Su:A1'), P(Guard, BLUE, 'Su:A3'), P(Guard, PURPLE, 'Su:B1')]);
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:A4')))).toBe(
      "The Tower's path is blocked at A3. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:C1')))).toBe(
      "The Tower's path is blocked at B1. Towers cannot jump over pieces.",
    );
    expect(reasonOf(validateMove(pos, S('Su:A1'), S('Su:D1')))).toBe(
      "The Tower's path is blocked at B1. Towers cannot jump over pieces.",
    );
    expect(validateMove(pos, S('Su:A1'), S('Su:A2'))).toEqual({ legal: true, move: encodeMove(S('Su:A1'), S('Su:A2')) });
    expect(validateMove(pos, S('Su:A1'), S('Su:B1'))).toEqual({ legal: true, move: encodeMove(S('Su:A1'), S('Su:B1')) });
  });

  it('landing on an own piece is explained', () => {
    const pos = build([P(Core, BLUE, 'Su:D5'), P(Guard, BLUE, 'Su:D6')]);
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:D6')))).toBe('You cannot land on one of your own pieces.');
  });

  it("moving the opponent's piece (not your turn) is explained", () => {
    const pos = build([P(Core, BLUE, 'Su:D5'), P(Guard, PURPLE, 'Su:D7')], { turn: BLUE });
    expect(reasonOf(validateMove(pos, S('Su:D7'), S('Su:D8')))).toBe("That Guard belongs to Purple. It is Blue's turn.");
    const purpleToMove = build([P(Core, BLUE, 'Su:D5'), P(Guard, PURPLE, 'Su:D7')], { turn: PURPLE });
    expect(reasonOf(validateMove(purpleToMove, S('Su:D5'), S('Su:D4')))).toBe(
      "That Core belongs to Blue. It is Purple's turn.",
    );
  });

  it('moving from an empty square is explained', () => {
    const pos = build([P(Core, BLUE, 'Su:D5'), P(Core, PURPLE, 'Sh:D5')]);
    expect(reasonOf(validateMove(pos, S('Su:C3'), S('Su:C4')))).toBe('There is no piece on Surface C3.');
    expect(reasonOf(validateMove(pos, S('Sh:H8'), S('Sh:H7')))).toBe('There is no piece on Shadow H8.');
  });

  it('staying on the same square or naming a square that is on neither board is refused', () => {
    const pos = build([P(Core, BLUE, 'Su:D5')]);
    expect(reasonOf(validateMove(pos, S('Su:D5'), S('Su:D5')))).toBe('A piece must move to a different square.');
    expect(reasonOf(validateMove(pos, S('Su:D5'), 128))).toBe('That square is not on either board.');
    expect(reasonOf(validateMove(pos, -1, S('Su:D5')))).toBe('That square is not on either board.');
    expect(reasonOf(validateMove(pos, S('Su:D5'), 27.5))).toBe('That square is not on either board.');
  });

  it('a non-Shifter trying to change dimension is explained', () => {
    for (const type of NON_SHIFTERS) {
      const pos = build([P(type, BLUE, 'Su:D5'), P(type, BLUE, 'Sh:E4')]);
      const expected = `${PIECE_NAMES[type]}s cannot change dimensions. Only the Shifter can travel between the Surface and Shadow boards.`;
      expect(reasonOf(validateMove(pos, S('Su:D5'), S('Sh:D5')))).toBe(expected);
      expect(reasonOf(validateMove(pos, S('Su:D5'), S('Sh:D6')))).toBe(expected);
      expect(reasonOf(validateMove(pos, S('Sh:E4'), S('Su:E4')))).toBe(expected);
    }
  });

  it('a Shifter shift onto an occupied identical square is explained (friendly or enemy occupant)', () => {
    const friendly = build([P(Shifter, BLUE, 'Su:D5'), P(Guard, BLUE, 'Sh:D5')]);
    expect(reasonOf(validateMove(friendly, S('Su:D5'), S('Sh:D5')))).toBe(
      'Shadow D5 is occupied. A dimension shift needs an empty destination and can never capture.',
    );
    const enemy = build([P(Shifter, BLUE, 'Sh:C3'), P(Guard, PURPLE, 'Su:C3')]);
    expect(reasonOf(validateMove(enemy, S('Sh:C3'), S('Su:C3')))).toBe(
      'Surface C3 is occupied. A dimension shift needs an empty destination and can never capture.',
    );
  });

  it('a shift to a non-identical coordinate is explained', () => {
    const pos = build([P(Shifter, BLUE, 'Su:D5')]);
    for (const to of ['Sh:D6', 'Sh:E5', 'Sh:C4', 'Sh:H8', 'Sh:D4']) {
      expect(reasonOf(validateMove(pos, S('Su:D5'), S(to))), to).toBe(
        'A Shifter can only shift to the identical coordinate on the other board (Shadow D5).',
      );
    }
    const shadow = build([P(Shifter, BLUE, 'Sh:A1')]);
    expect(reasonOf(validateMove(shadow, S('Sh:A1'), S('Su:B2')))).toBe(
      'A Shifter can only shift to the identical coordinate on the other board (Surface A1).',
    );
  });

  it('legal requests are accepted and mapped to the engine encoding (normal move vs. shift)', () => {
    const pos = build([P(Shifter, BLUE, 'Su:D5'), P(Core, BLUE, 'Su:A1')]);
    expect(validateMove(pos, S('Su:D5'), S('Su:E6'))).toEqual({
      legal: true,
      move: encodeMove(S('Su:D5'), S('Su:E6'), MoveKind.Normal),
    });
    expect(validateMove(pos, S('Su:D5'), S('Sh:D5'))).toEqual({
      legal: true,
      move: encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Shift),
    });
    expect(validateAction(pos, { type: 'move', from: S('Su:A1'), to: S('Su:B2') })).toEqual({
      legal: true,
      move: encodeMove(S('Su:A1'), S('Su:B2')),
    });
    expect(reasonOf(validateAction(pos, { type: 'move', from: S('Su:A1'), to: S('Su:C3') }))).toBe(MOVEMENT_RULES[Core]);
  });

  it('validateEncodedMove rejects malformed moves and moves whose kind does not match the movement', () => {
    const pos = build([P(Shifter, BLUE, 'Su:D5')]);
    expect(reasonOf(validateEncodedMove(pos, encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Normal)))).toBe(
      'Move kind does not match the movement (normal vs. dimension shift).',
    );
    expect(reasonOf(validateEncodedMove(pos, encodeMove(S('Su:D5'), S('Su:D6'), MoveKind.Shift)))).toBe(
      'Move kind does not match the movement (normal vs. dimension shift).',
    );
    expect(reasonOf(validateEncodedMove(pos, NO_MOVE))).toBe('Malformed move.');
    expect(reasonOf(validateEncodedMove(pos, 3.5))).toBe('Malformed move.');
    expect(validateEncodedMove(pos, encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Shift))).toEqual({
      legal: true,
      move: encodeMove(S('Su:D5'), S('Sh:D5'), MoveKind.Shift),
    });
  });
});

/* ================================================================== */
/* 8. Turn order                                                       */
/* ================================================================== */

describe('turn order', () => {
  it('Blue moves first under the official rules, and only Blue pieces can move on the first turn', () => {
    const pos = Position.initial();
    expect(pos.turn).toBe(BLUE);
    expect(pos.rules.firstPlayer).toBe(BLUE);
    for (const m of getLegalMoves(pos)) expect(pos.pOwner[pos.board[moveFrom(m)]]).toBe(BLUE);
    const match = createMatch({ now: 0 });
    expectIllegalMoveError(() => playMove(match, encodeMove(S('Su:H8'), S('Su:H7'))), "That Tower belongs to Purple. It is Blue's turn.");
    const next = playMove(match, encodeMove(S('Su:A1'), S('Su:A2')), { now: 1 });
    expect(next.records[0].player).toBe(BLUE);
    expect(next.position.turn).toBe(PURPLE);
  });

  it('respects a configured first player (Test Lab only)', () => {
    const pos = Position.initial({ firstPlayer: PURPLE });
    expect(pos.turn).toBe(PURPLE);
    for (const m of getLegalMoves(pos)) expect(pos.pOwner[pos.board[moveFrom(m)]]).toBe(PURPLE);
    const match = createMatch({ rules: { firstPlayer: PURPLE }, now: 0 });
    expect(match.position.turn).toBe(PURPLE);
    expectIllegalMoveError(() => playMove(match, encodeMove(S('Su:A1'), S('Su:A2'))), "That Tower belongs to Blue. It is Purple's turn.");
    const next = playMove(match, encodeMove(S('Su:H8'), S('Su:H7')), { now: 1 });
    expect(next.records[0].player).toBe(PURPLE);
    expect(next.position.turn).toBe(BLUE);
    // fromSetup: the side to move defaults to rules.firstPlayer; an explicit turn wins.
    const pieces = [P(Core, BLUE, 'Su:A1'), P(Core, PURPLE, 'Su:H8')];
    expect(build(pieces).turn).toBe(BLUE);
    expect(build(pieces, { rules: { firstPlayer: PURPLE } }).turn).toBe(PURPLE);
    expect(build(pieces, { rules: { firstPlayer: PURPLE }, turn: BLUE }).turn).toBe(BLUE);
  });

  it('every kind of action hands the turn to the opponent: move, shift, shield and capture', () => {
    let match: MatchState = createMatch({
      setup: {
        pieces: [
          P(Shifter, BLUE, 'Su:C3'),
          P(Warden, BLUE, 'Sh:B2'),
          P(Guard, BLUE, 'Su:A1'),
          P(Core, PURPLE, 'Su:H8'),
          P(Guard, PURPLE, 'Su:C5'),
          P(Warden, PURPLE, 'Sh:G7'),
        ],
      },
      now: 0,
    });
    const script: Array<[Move, MoveKind]> = [
      [encodeMove(S('Su:C3'), S('Sh:C3'), MoveKind.Shift), MoveKind.Shift], // Blue shifts
      [encodeMove(S('Su:C5'), S('Su:C4')), MoveKind.Normal], // Purple moves
      [shieldMove(S('Sh:B2')), MoveKind.Shield], // Blue raises the shield
      [encodeMove(S('Su:H8'), S('Su:G8')), MoveKind.Normal], // Purple moves
      [encodeMove(S('Sh:C3'), S('Su:C3'), MoveKind.Shift), MoveKind.Shift], // Blue shifts back
      [encodeMove(S('Su:C4'), S('Su:C3')), MoveKind.Normal], // Purple captures the Shifter
    ];
    let mover: Player = BLUE;
    for (const [m, kind] of script) {
      expect(match.position.turn).toBe(mover);
      match = playMove(match, m, { now: match.records.length + 1 });
      const rec = match.records[match.records.length - 1];
      expect(rec.player).toBe(mover);
      expect(rec.kind).toBe(kind);
      mover = (mover ^ 1) as Player;
      expect(match.position.turn).toBe(mover);
      expect(match.result).toBeNull();
    }
    expect(match.records[5].captured).toMatchObject({ type: Shifter, owner: BLUE, square: S('Su:C3') });
  });

  it('a forced pass (no legal action at all) also hands the turn over', () => {
    // Blue's lone Warden can only step onto B2, where Purple's Warden is protected by Purple's active shield.
    const setup: PositionSetup = {
      pieces: [P(Warden, BLUE, 'Sh:A1'), P(Warden, PURPLE, 'Sh:B2'), P(Core, PURPLE, 'Su:H8')],
      turn: BLUE,
      shieldAvailable: [false, true],
      activeShield: { owner: PURPLE, center: S('Sh:B2') },
    };
    const pos = Position.fromSetup(setup);
    expect(getLegalMoves(pos)).toEqual([PASS_MOVE]);
    expect(validateAction(pos, { type: 'pass' })).toEqual({ legal: true, move: PASS_MOVE });
    let match = createMatch({ setup, now: 0 });
    expect(match.result).toBeNull();
    match = playMove(match, PASS_MOVE, { now: 1 });
    expect(match.records[0]).toMatchObject({ player: BLUE, kind: MoveKind.Pass, pieceId: -1, captured: null });
    expect(match.position.turn).toBe(PURPLE);
    expect(match.position.livePieces()).toHaveLength(3);
    expect(getLegalMoves(match.position)).toContain(encodeMove(S('Sh:B2'), S('Sh:A1')));
  });

  it('a player cannot move when it is not their turn', () => {
    const setup: PositionSetup = { pieces: [P(Guard, BLUE, 'Su:B2'), P(Guard, PURPLE, 'Su:G7')], turn: BLUE };
    const pos = Position.fromSetup(setup);
    expect(getLegalMovesFrom(pos, S('Su:G7'))).toEqual([]);
    expect(isLegalMove(pos, encodeMove(S('Su:G7'), S('Su:G6')))).toBe(false);
    expect(reasonOf(validateMove(pos, S('Su:G7'), S('Su:G6')))).toBe("That Guard belongs to Purple. It is Blue's turn.");

    const match = createMatch({ setup, now: 0 });
    expectIllegalMoveError(() => playMove(match, encodeMove(S('Su:G7'), S('Su:G6'))), "That Guard belongs to Purple. It is Blue's turn.");
    expect(tryAction(match, { type: 'move', from: S('Su:G7'), to: S('Su:G6') })).toEqual({
      ok: false,
      reason: "That Guard belongs to Purple. It is Blue's turn.",
    });

    const afterBlue = playMove(match, encodeMove(S('Su:B2'), S('Su:B3')), { now: 1 });
    expectIllegalMoveError(() => playMove(afterBlue, encodeMove(S('Su:B3'), S('Su:B4'))), "That Guard belongs to Blue. It is Purple's turn.");
    const afterPurple = playMove(afterBlue, encodeMove(S('Su:G7'), S('Su:G6')), { now: 2 });
    expect(afterPurple.position.turn).toBe(BLUE);
    expect(afterPurple.records.map((r) => r.player)).toEqual([BLUE, PURPLE]);
  });

  it('the turn flips after every single action along random playouts', () => {
    const rng = mulberry32(777);
    const pos = Position.initial();
    let flips = 0;
    for (let i = 0; i < 250; i++) {
      const before = pos.turn;
      pos.makeMove(chooseMove(rng, pos, getLegalMoves(pos)));
      if (pos.turn === ((before ^ 1) as Player)) flips++;
      expect(pos.turn).toBe(i % 2 === 0 ? PURPLE : BLUE);
    }
    expect(flips).toBe(250);
  });
});

/* ================================================================== */
/* 9. Random positions vs. the reference implementation                */
/* ================================================================== */

describe('random positions: the move generator matches an independent reference implementation', () => {
  it('random setups (sparse and dense, with and without an active shield): exact action sets; only Shifters change board', () => {
    const rng = mulberry32(20261210);
    const errors: string[] = [];
    const stats = newStats();
    for (let i = 0; i < 400; i++) scanPosition(Position.fromSetup(randomSetup(rng)), errors, stats, true);
    expect(errors).toEqual([]);
    expect(stats.positions).toBe(400);
    expect(stats.crossBoardByNonShifter).toBe(0);
    // Non-vacuity: the sample really exercised every interesting branch.
    expect(stats.moves).toBeGreaterThan(5000);
    expect(stats.shifts).toBeGreaterThan(50);
    expect(stats.blockedShifts).toBeGreaterThan(5);
    expect(stats.captures).toBeGreaterThan(200);
    expect(stats.shields).toBeGreaterThan(20);
    expect(stats.protectedTargets).toBeGreaterThan(5);
    expect(stats.passes).toBeGreaterThan(0);
  });

  it('positions along random playouts from the official start: exact action sets; only Shifters change board', () => {
    const errors: string[] = [];
    const stats = newStats();
    for (const seed of [101, 202, 303, 404, 505, 606]) {
      const rng = mulberry32(seed);
      const pos = Position.initial();
      for (let ply = 0; ply < 150; ply++) {
        scanPosition(pos, errors, stats, ply % 3 === 0);
        pos.makeMove(chooseMove(rng, pos, getLegalMoves(pos)));
      }
    }
    expect(errors).toEqual([]);
    expect(stats.crossBoardByNonShifter).toBe(0);
    expect(stats.shifts).toBeGreaterThan(20);
    expect(stats.captures).toBeGreaterThan(20);
  });
});

/* ================================================================== */
/* 10. make / unmake and Zobrist hashing                               */
/* ================================================================== */

describe('make / unmake and Zobrist hashing', () => {
  it('random playouts: incremental hash == computeHash after every move; unmaking everything restores every earlier state exactly', () => {
    const errors: string[] = [];
    const counts = { moves: 0, captures: 0, shifts: 0, shields: 0, passes: 0 };
    const keyToHash = new Map<string, string>();
    const hashToKey = new Map<string, string>();
    const record = (pos: Position): void => {
      const key = positionKey(pos);
      const hash = `${pos.hashLo}:${pos.hashHi}`;
      if (keyToHash.has(key) && keyToHash.get(key) !== hash) errors.push(`same position, different hashes at ply ${pos.ply}`);
      if (hashToKey.has(hash) && hashToKey.get(hash) !== key) errors.push(`different positions, same hash at ply ${pos.ply}`);
      keyToHash.set(key, hash);
      hashToKey.set(hash, key);
    };

    for (const seed of [11, 22, 33, 44]) {
      const rng = mulberry32(seed * 7919);
      const pos = Position.initial();
      const initialHash = pos.computeHash();
      expect([pos.hashLo, pos.hashHi]).toEqual(initialHash);
      record(pos);
      const snaps: ReturnType<typeof snapshot>[] = [];
      for (let ply = 0; ply < 300; ply++) {
        const before = snapshot(pos);
        snaps.push(before);
        const m = chooseMove(rng, pos, getLegalMoves(pos));
        counts.moves++;
        if (isCapture(pos, m)) counts.captures++;
        if (moveKind(m) === MoveKind.Shift) counts.shifts++;
        if (moveKind(m) === MoveKind.Shield) counts.shields++;
        if (moveKind(m) === MoveKind.Pass) counts.passes++;
        pos.makeMove(m);
        const where = `seed ${seed} ply ${ply} (${moveText(m)})`;
        const [lo, hi] = pos.computeHash();
        if (lo !== pos.hashLo || hi !== pos.hashHi) errors.push(`${where}: incremental hash != computeHash`);
        if (pos.hashLo === before.hash[0] && pos.hashHi === before.hash[1]) errors.push(`${where}: hash unchanged`);
        // A Position built from scratch with the same complete position must hash and behave identically.
        const fresh = rebuild(pos);
        if (fresh.hashLo !== pos.hashLo || fresh.hashHi !== pos.hashHi) errors.push(`${where}: rebuilt hash differs`);
        if (texts(getLegalMoves(fresh)).join() !== texts(getLegalMoves(pos)).join()) {
          errors.push(`${where}: rebuilt position has different actions`);
        }
        record(pos);
      }
      // Replaying the recorded move list from the initial setup reproduces the exact same state.
      expect(snapshot(Position.deserialize(pos.serialize()))).toEqual(snapshot(pos));
      for (let i = snaps.length - 1; i >= 0; i--) {
        pos.unmakeMove();
        expect(snapshot(pos)).toEqual(snaps[i]);
        expect(pos.computeHash()).toEqual([pos.hashLo, pos.hashHi]);
      }
      expect(pos.ply).toBe(0);
      expect(pos.computeHash()).toEqual(initialHash);
      expect([pos.hashLo, pos.hashHi]).toEqual(initialHash);
      expect(snapshot(pos)).toEqual(snapshot(Position.initial()));
    }
    expect(errors).toEqual([]);
    expect(counts.moves).toBe(1200);
    expect(counts.captures).toBeGreaterThan(10);
    expect(counts.shifts).toBeGreaterThan(10);
    expect(counts.shields).toBeGreaterThan(0);
  });

  it('make + unmake of every legal action, at every step of a playout, restores the exact position', () => {
    const errors: string[] = [];
    let checked = 0;
    for (const seed of [5, 6]) {
      const rng = mulberry32(seed);
      const pos = Position.initial();
      for (let ply = 0; ply < 150; ply++) {
        const before = JSON.stringify(snapshot(pos));
        const moves = getLegalMoves(pos);
        for (const m of moves) {
          pos.makeMove(m);
          const [lo, hi] = pos.computeHash();
          if (lo !== pos.hashLo || hi !== pos.hashHi) errors.push(`hash drift after ${moveText(m)}`);
          pos.unmakeMove();
          if (JSON.stringify(snapshot(pos)) !== before) errors.push(`state not restored after ${moveText(m)} at ply ${ply}`);
          checked++;
        }
        // The AI's search-only null move: flips the side to move, moves nothing, and unmakes cleanly.
        const boardBefore = Array.from(pos.board);
        const turnBefore = pos.turn;
        pos.makeNullMove();
        const [nlo, nhi] = pos.computeHash();
        if (nlo !== pos.hashLo || nhi !== pos.hashHi) errors.push(`hash drift after a null move at ply ${ply}`);
        if (pos.turn === turnBefore) errors.push(`null move did not flip the turn at ply ${ply}`);
        if (Array.from(pos.board).join() !== boardBefore.join()) errors.push(`null move changed the board at ply ${ply}`);
        pos.unmakeMove();
        if (JSON.stringify(snapshot(pos)) !== before) errors.push(`state not restored after a null move at ply ${ply}`);
        pos.makeMove(chooseMove(rng, pos, moves));
      }
    }
    expect(errors.slice(0, 10)).toEqual([]);
    expect(checked).toBeGreaterThan(2000);
  });

  it('the same position reached through different move orders has the same hash; going back and forth restores the start hash', () => {
    const a = Position.initial();
    const b = Position.initial();
    const m1 = encodeMove(S('Su:A1'), S('Su:A2'));
    const m2 = encodeMove(S('Su:H8'), S('Su:H7'));
    const m3 = encodeMove(S('Sh:C1'), S('Sh:C2'));
    const m4 = encodeMove(S('Sh:F8'), S('Sh:F7'));
    for (const m of [m1, m2, m3, m4]) a.makeMove(m);
    for (const m of [m3, m4, m1, m2]) b.makeMove(m);
    expect([a.hashLo, a.hashHi]).toEqual([b.hashLo, b.hashHi]);
    expect(Array.from(a.board)).toEqual(Array.from(b.board));

    const c = Position.initial();
    const start = [c.hashLo, c.hashHi];
    c.makeMove(m1);
    c.makeMove(m2);
    c.makeMove(encodeMove(S('Su:A2'), S('Su:A1')));
    c.makeMove(encodeMove(S('Su:H7'), S('Su:H8')));
    expect([c.hashLo, c.hashHi]).toEqual(start);
    expect(c.computeHash()).toEqual(start);
    expect(c.repetitionCount()).toBe(2);
  });

  it('the hash distinguishes side to move, shield charges and an active shield', () => {
    const pieces = [P(Core, BLUE, 'Su:A1'), P(Core, PURPLE, 'Su:H8'), P(Warden, BLUE, 'Sh:D5'), P(Warden, PURPLE, 'Sh:E8')];
    const variants = [
      build(pieces, { turn: BLUE }),
      build(pieces, { turn: PURPLE }),
      build(pieces, { turn: BLUE, shieldAvailable: [false, true] }),
      build(pieces, { turn: BLUE, shieldAvailable: [true, false] }),
      build(pieces, { turn: BLUE, activeShield: { owner: PURPLE, center: S('Sh:E8') } }),
      build(pieces, { turn: PURPLE, activeShield: { owner: BLUE, center: S('Sh:D5') } }),
    ];
    const hashes = new Set(variants.map((p) => `${p.hashLo}:${p.hashHi}`));
    expect(hashes.size).toBe(variants.length);
    for (const p of variants) expect(p.computeHash()).toEqual([p.hashLo, p.hashHi]);
  });

  it('unmakeMove with nothing to undo throws, and clone() is fully independent', () => {
    const pos = Position.initial();
    expect(() => pos.unmakeMove()).toThrow('No move to unmake.');
    pos.makeMove(encodeMove(S('Su:A1'), S('Su:A3')));
    const copy = pos.clone();
    copy.makeMove(encodeMove(S('Su:H8'), S('Su:H6')));
    expect(pos.ply).toBe(1);
    expect(pos.turn).toBe(PURPLE);
    expect(pos.board[S('Su:H8')]).toBeGreaterThanOrEqual(0);
    expect(copy.board[S('Su:H8')]).toBe(-1);
    copy.unmakeMove();
    copy.unmakeMove();
    expect(snapshot(copy)).toEqual(snapshot(Position.initial()));
    expect(pos.board[S('Su:A3')]).toBeGreaterThanOrEqual(0);
  });
});

/* ================================================================== */
/* 11. Match layer: playMove and IllegalMoveError                      */
/* ================================================================== */

describe('match layer: playMove', () => {
  it('applies a legal move and returns a new match, leaving the previous match untouched', () => {
    const match = createMatch({ now: 0 });
    const before = snapshot(match.position);
    const m = encodeMove(S('Su:A1'), S('Su:A3'));
    const next = playMove(match, m, { now: 5 });
    expect(next).not.toBe(match);
    expect(next.position).not.toBe(match.position);
    expect(snapshot(match.position)).toEqual(before);
    expect(match.records).toHaveLength(0);
    expect(next.records).toHaveLength(1);
    expect(next.records[0]).toMatchObject({
      ply: 1,
      player: BLUE,
      move: m,
      kind: MoveKind.Normal,
      pieceType: Tower,
      from: S('Su:A1'),
      to: S('Su:A3'),
      captured: null,
    });
    expect(next.position.turn).toBe(PURPLE);
    expect(next.position.pType[next.position.board[S('Su:A3')]]).toBe(Tower);
    expect(next.result).toBeNull();
  });

  it('throws IllegalMoveError carrying the engine explanation for illegal moves, and the match stays unchanged', () => {
    const match = createMatch({ now: 0 });
    const before = snapshot(match.position);
    const cases: Array<[string, Move, string]> = [
      ['Guard moving diagonally', encodeMove(S('Su:C1'), S('Su:D2')), MOVEMENT_RULES[Guard]],
      ['Core moving two squares', encodeMove(S('Su:F1'), S('Su:F3')), MOVEMENT_RULES[Core]],
      ['Lancer onto its own Core', encodeMove(S('Su:H2'), S('Su:F1')), 'You cannot land on one of your own pieces.'],
      ['Tower through its own Guard', encodeMove(S('Su:A1'), S('Su:D1')), "The Tower's path is blocked at C1. Towers cannot jump over pieces."],
      ['Tower four squares', encodeMove(S('Su:A1'), S('Su:A5')), 'Towers move at most three squares.'],
      ['Purple piece on Blue turn', encodeMove(S('Su:H8'), S('Su:H7')), "That Tower belongs to Purple. It is Blue's turn."],
      ['move from an empty square', encodeMove(S('Su:D4'), S('Su:D5')), 'There is no piece on Surface D4.'],
      [
        'Core changing dimension',
        encodeMove(S('Su:F1'), S('Sh:F2'), MoveKind.Shift),
        'Cores cannot change dimensions. Only the Shifter can travel between the Surface and Shadow boards.',
      ],
      [
        'Shifter onto an occupied identical square',
        encodeMove(S('Sh:F1'), S('Su:F1'), MoveKind.Shift),
        'Surface F1 is occupied. A dimension shift needs an empty destination and can never capture.',
      ],
      [
        'Shifter to a different coordinate',
        encodeMove(S('Sh:F1'), S('Su:F2'), MoveKind.Shift),
        'A Shifter can only shift to the identical coordinate on the other board (Surface F1).',
      ],
      [
        'shift-kind encoding of an ordinary step',
        encodeMove(S('Sh:F1'), S('Sh:F2'), MoveKind.Shift),
        'Move kind does not match the movement (normal vs. dimension shift).',
      ],
      ['pass while actions exist', PASS_MOVE, 'You can only pass when you have no other legal action.'],
      ['shield raised from a non-Warden square', shieldMove(S('Su:A1')), "The shield must be raised from the Warden's own square."],
      ['the NO_MOVE sentinel', NO_MOVE, 'Malformed move.'],
      ['a fractional move', 1.5, 'Malformed move.'],
    ];
    for (const [label, m, message] of cases) {
      const err = thrownBy(() => playMove(match, m));
      expect(err, label).toBeInstanceOf(IllegalMoveError);
      expect((err as Error).message, label).toBe(message);
    }
    expect(snapshot(match.position)).toEqual(before);
    expect(match.records).toHaveLength(0);
    expect(match.result).toBeNull();
  });

  it('throws IllegalMoveError once the game has been won, even for a move that would otherwise be legal', () => {
    const match = createMatch({
      setup: {
        pieces: [
          P(Guard, BLUE, 'Su:D4'),
          P(Guard, BLUE, 'Su:E4'),
          P(Guard, BLUE, 'Sh:D3'),
          P(Core, PURPLE, 'Su:H8'),
          P(Guard, PURPLE, 'Sh:H1'),
        ],
        turn: BLUE,
      },
      now: 0,
    });
    expect(match.result).toBeNull();
    const won = playMove(match, encodeMove(S('Sh:D3'), S('Sh:D4')), { now: 1 });
    expect(won.result).toEqual({ winner: BLUE, reason: 'objectives' });
    const purpleReply = encodeMove(S('Su:H8'), S('Su:G8'));
    expect(isLegalMove(won.position, purpleReply)).toBe(true);
    expectIllegalMoveError(() => playMove(won, purpleReply), 'The game is already over.');
    expectIllegalMoveError(() => playMove(won, PASS_MOVE), 'The game is already over.');
    expect(tryAction(won, { type: 'move', from: S('Su:H8'), to: S('Su:G8') })).toEqual({
      ok: false,
      reason: 'The game is over. Start a new game or a rematch.',
    });
  });

  it('throws IllegalMoveError after a resignation or an agreed draw', () => {
    const legal = encodeMove(S('Su:A1'), S('Su:A2'));
    const resigned = resign(createMatch({ now: 0 }), BLUE, 1);
    expect(resigned.result).toEqual({ winner: PURPLE, reason: 'resignation' });
    expectIllegalMoveError(() => playMove(resigned, legal), 'The game is already over.');
    const drawn = agreeDraw(createMatch({ now: 0 }), 1);
    expect(drawn.result).toEqual({ winner: null, reason: 'agreement' });
    expectIllegalMoveError(() => playMove(drawn, legal), 'The game is already over.');
  });

  it('tryAction never throws: it reports the same explanation for an illegal request', () => {
    const match = createMatch({ now: 0 });
    expect(tryAction(match, { type: 'move', from: S('Su:C1'), to: S('Su:D2') })).toEqual({
      ok: false,
      reason: MOVEMENT_RULES[Guard],
    });
    const ok = tryAction(match, { type: 'move', from: S('Sh:A1'), to: S('Sh:B2') }, { now: 1 });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.match.position.turn).toBe(PURPLE);
  });
});
