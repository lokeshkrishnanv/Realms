/**
 * The Shifter gate and the elimination win.
 *  - Gate (rule option): any piece standing next to its own Shifter (same board)
 *    may shift to the identical square on the other board if it is empty. It
 *    never captures, uses the turn, and needs a living Shifter beside it.
 *  - Elimination (on by default): capturing every enemy piece wins.
 */
import { describe, expect, it } from 'vitest';
import { chooseMove } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch, playMove } from '../engine/game';
import { Position, type PieceSetup } from '../engine/gameState';
import { getLegalMoves, isLegalMove, moveFor, pieceCanReach } from '../engine/moveGeneration';
import { encodeMove, moveKind, moveTo } from '../engine/moves';
import { validateMove } from '../engine/validation';
import { canStillWin, findImmediateWin, getTerminalResult, hasWon } from '../engine/victory';
import { canShift } from '../engine/abilities';
import { BLUE, MoveKind, PURPLE, PieceType, type Player, type RulesConfig } from '../types/game';

const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const GATE: Partial<RulesConfig> = { shiftGate: true };
const build = (pieces: PieceSetup[], rules: Partial<RulesConfig> = GATE, turn: Player = BLUE) =>
  Position.fromSetup({ pieces, rules, turn });
const shifts = (pos: Position) => getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shift);
const shiftOf = (from: string) => encodeMove(sq(from), sq(from) ^ 64, MoveKind.Shift);

describe('Shifter gate', () => {
  it('a piece next to its own Shifter may shift to the identical square on the other board', () => {
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), pc(PieceType.Guard, BLUE, 'Sh:C4'), pc(PieceType.Core, PURPLE, 'Su:H8')]);
    expect(isLegalMove(pos, shiftOf('Sh:C4'))).toBe(true);
    expect(pieceCanReach(pos, pos.board[sq('Sh:C4')], sq('Su:C4'))).toBe(true);
    expect(canShift(pos, pos.board[sq('Sh:C4')])).toBe(true);
    // The Shifter keeps its own shift.
    expect(isLegalMove(pos, shiftOf('Sh:D4'))).toBe(true);
  });

  it('works from all eight neighbouring squares, for every piece type', () => {
    const around = ['Sh:C3', 'Sh:D3', 'Sh:E3', 'Sh:C4', 'Sh:E4', 'Sh:C5', 'Sh:D5', 'Sh:E5'];
    const types = [PieceType.Core, PieceType.Guard, PieceType.Tower, PieceType.Lancer, PieceType.Warden, PieceType.Guard, PieceType.Core, PieceType.Lancer];
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), ...around.map((a, i) => pc(types[i], BLUE, a)), pc(PieceType.Core, PURPLE, 'Su:H8')]);
    for (const a of around) expect(isLegalMove(pos, shiftOf(a)), a).toBe(true);
  });

  it('only beside its own Shifter, on the same board, and only into an empty square', () => {
    const pos = build([
      pc(PieceType.Shifter, BLUE, 'Sh:D4'),
      pc(PieceType.Guard, BLUE, 'Sh:B4'), // two squares away: no
      pc(PieceType.Guard, BLUE, 'Su:C4'), // next to the Shifter's twin square, but on the other board: no
      pc(PieceType.Tower, BLUE, 'Sh:E5'), // adjacent but the destination is occupied: no
      pc(PieceType.Lancer, PURPLE, 'Su:E5'),
      pc(PieceType.Shifter, PURPLE, 'Sh:G4'),
      pc(PieceType.Guard, BLUE, 'Sh:G5'), // next to the ENEMY Shifter: no
    ]);
    const from = shifts(pos).map((m) => moveTo(m) ^ 64);
    expect(from).toEqual([sq('Sh:D4')]); // only the Shifter's own shift remains
  });

  it('shifting never captures', () => {
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), pc(PieceType.Guard, BLUE, 'Sh:C4'), pc(PieceType.Core, PURPLE, 'Su:C4')]);
    expect(isLegalMove(pos, shiftOf('Sh:C4'))).toBe(false);
    expect(validateMove(pos, sq('Sh:C4'), sq('Su:C4'))).toEqual({
      legal: false,
      reason: 'Surface C4 is occupied. A dimension shift needs an empty destination and can never capture.',
    });
  });

  it('is off by default (the brief): only the Shifter crosses', () => {
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), pc(PieceType.Guard, BLUE, 'Sh:C4'), pc(PieceType.Core, PURPLE, 'Su:H8')], {});
    expect(isLegalMove(pos, shiftOf('Sh:C4'))).toBe(false);
    expect(validateMove(pos, sq('Sh:C4'), sq('Su:C4'))).toEqual({
      legal: false,
      reason: 'Guards cannot change dimensions. Only the Shifter can travel between the Surface and Shadow boards.',
    });
  });

  it('explains why a piece away from its Shifter cannot cross', () => {
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), pc(PieceType.Tower, BLUE, 'Sh:A1'), pc(PieceType.Core, PURPLE, 'Su:H8')]);
    expect(validateMove(pos, sq('Sh:A1'), sq('Su:A1'))).toEqual({
      legal: false,
      reason: 'A Tower can cross to the other board only while it stands next to its own Shifter.',
    });
  });

  it('a gate shift is undone exactly (board, hash, counts)', () => {
    const pos = build([pc(PieceType.Shifter, BLUE, 'Sh:D4'), pc(PieceType.Guard, BLUE, 'Sh:C4'), pc(PieceType.Core, PURPLE, 'Su:H8')]);
    const [lo, hi] = [pos.hashLo, pos.hashHi];
    pos.makeMove(shiftOf('Sh:C4'));
    expect(pos.board[sq('Su:C4')]).toBeGreaterThanOrEqual(0);
    expect(pos.board[sq('Sh:C4')]).toBe(-1);
    expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
    pos.unmakeMove();
    expect([pos.hashLo, pos.hashHi]).toEqual([lo, hi]);
    expect(pos.board[sq('Sh:C4')]).toBeGreaterThanOrEqual(0);
  });

  it('a living Shifter lets pieces serve nodes on the other board; without it they are board-bound', () => {
    const rules = { ...GATE, elimination: false, objectives: [sq('Su:D4'), sq('Su:E5'), sq('Sh:D5'), sq('Sh:E4')] };
    // Three Surface pieces plus a Shadow Shifter: two Surface nodes need two pieces, the Shadow pair needs two more.
    const withShifter = build([pc(PieceType.Core, BLUE, 'Su:A1'), pc(PieceType.Guard, BLUE, 'Su:B1'), pc(PieceType.Tower, BLUE, 'Su:C1'), pc(PieceType.Shifter, BLUE, 'Sh:A1'), pc(PieceType.Core, PURPLE, 'Su:H8')], rules);
    expect(canStillWin(withShifter, BLUE)).toBe(true);
    const noShifter = build([pc(PieceType.Core, BLUE, 'Su:A1'), pc(PieceType.Guard, BLUE, 'Su:B1'), pc(PieceType.Tower, BLUE, 'Su:C1'), pc(PieceType.Guard, BLUE, 'Sh:A1'), pc(PieceType.Core, PURPLE, 'Su:H8')], rules);
    expect(canStillWin(noShifter, BLUE)).toBe(false);
  });
});

describe('four objective nodes', () => {
  const FOUR = [sq('Su:D4'), sq('Su:E5'), sq('Sh:D5'), sq('Sh:E4')];
  it('the win needs all four at once; the fourth can come through the gate', () => {
    const pos = build(
      [
        pc(PieceType.Core, BLUE, 'Su:D4'),
        pc(PieceType.Guard, BLUE, 'Su:E5'),
        pc(PieceType.Warden, BLUE, 'Sh:D5'),
        pc(PieceType.Shifter, BLUE, 'Su:E3'),
        pc(PieceType.Lancer, BLUE, 'Su:E4'), // beside the Shifter; its twin square Sh:E4 is the last node
        pc(PieceType.Core, PURPLE, 'Su:H8'),
      ],
      { ...GATE, objectives: FOUR },
    );
    expect(hasWon(pos, BLUE)).toBe(false);
    const win = findImmediateWin(pos, BLUE);
    expect(win).toBe(shiftOf('Su:E4'));
    const m = playMove(createMatch({ setup: { pieces: pos.initialSetup.pieces, rules: { ...GATE, objectives: FOUR } } }), win);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
  });
});

describe('elimination', () => {
  it('capturing the last enemy piece wins at once, and the AI takes such a capture', () => {
    const setup = { pieces: [pc(PieceType.Tower, BLUE, 'Su:A1'), pc(PieceType.Core, BLUE, 'Su:H1'), pc(PieceType.Guard, PURPLE, 'Su:A3')] };
    const pos = Position.fromSetup(setup);
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const res = chooseMove(pos, level, { timeLimitMs: 0, nodeLimit: 20000, seed: 7 });
      expect(res.move, level).toBe(moveFor(sq('Su:A1'), sq('Su:A3')));
    }
    const m = playMove(createMatch({ setup }), moveFor(sq('Su:A1'), sq('Su:A3')));
    expect(m.result).toEqual({ winner: BLUE, reason: 'elimination' });
    expect(getTerminalResult(m.position)).toEqual({ winner: BLUE, reason: 'elimination' });
  });

  it('can be switched off (then the empty side passes)', () => {
    const setup = { pieces: [pc(PieceType.Tower, BLUE, 'Su:A1'), pc(PieceType.Core, BLUE, 'Su:H1'), pc(PieceType.Guard, PURPLE, 'Su:A3')], rules: { elimination: false } };
    const m = playMove(createMatch({ setup }), moveFor(sq('Su:A1'), sq('Su:A3')));
    expect(m.result).toBeNull();
  });
});
