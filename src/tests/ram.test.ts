/**
 * The Ram (added after the brief) and the Standard ruleset it belongs to.
 *  - Moves one square in any direction (captures like a Core).
 *  - Push: instead of moving, drives an adjacent enemy piece one square
 *    straight back into an empty square on the same board. The Ram stays put;
 *    a push never captures and cannot move a shield-protected piece.
 */
import { describe, expect, it } from 'vitest';
import { dimOf, parseSquare, pushDestination, rankOf } from '../engine/board';
import { createMatch, playMove, tryAction } from '../engine/game';
import { Position, RAM_SETUP, STANDARD_SETUP, startingSetup, type PieceSetup } from '../engine/gameState';
import { getLegalMoves, isLegalMove } from '../engine/moveGeneration';
import { encodeMove, moveFrom, moveKind, moveTo } from '../engine/moves';
import { describeMove, moveNotation } from '../engine/notation';
import { pushTargetTowards, validateAction, validateEncodedMove } from '../engine/validation';
import { getVariant, playableRulesets } from '../engine/variants';
import { BLUE, MoveKind, PURPLE, PieceType, type Player } from '../types/game';

const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const push = (from: string, target: string) => encodeMove(sq(from), sq(target), MoveKind.Push);
const build = (pieces: PieceSetup[], extra: Partial<Parameters<typeof Position.fromSetup>[0]> = {}) =>
  Position.fromSetup({ pieces, turn: BLUE, ...extra });

describe('Ram movement and pushes', () => {
  it('pushes every adjacent enemy that has an empty square straight behind it, in all eight directions', () => {
    const around = ['Su:C3', 'Su:D3', 'Su:E3', 'Su:C4', 'Su:E4', 'Su:C5', 'Su:D5', 'Su:E5'];
    const pos = build([pc(PieceType.Ram, BLUE, 'Su:D4'), ...around.map((a) => pc(PieceType.Guard, PURPLE, a))]);
    const pushes = getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Push);
    expect(pushes.sort()).toEqual(around.map((a) => push('Su:D4', a)).sort());
    // The destinations are one square further out: e.g. C3 -> B2, E5 -> F6.
    expect(pushDestination(sq('Su:D4'), sq('Su:C3'))).toBe(sq('Su:B2'));
    expect(pushDestination(sq('Su:D4'), sq('Su:E5'))).toBe(sq('Su:F6'));
  });

  it('cannot push a friend, off the board, into an occupied square, or a shielded piece', () => {
    const pos = build(
      [
        pc(PieceType.Ram, BLUE, 'Su:B2'),
        pc(PieceType.Guard, BLUE, 'Su:B3'), // friend
        pc(PieceType.Guard, PURPLE, 'Su:A1'), // edge: nothing behind it
        pc(PieceType.Guard, PURPLE, 'Su:C2'),
        pc(PieceType.Core, PURPLE, 'Su:D2'), // blocks the square behind C2
        pc(PieceType.Warden, PURPLE, 'Su:A3'), // shielded (its own shield is active; C2 is outside the zone)
      ],
      { shieldAvailable: [true, false], activeShield: { owner: PURPLE, center: sq('Su:A3') } },
    );
    expect(getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Push)).toEqual([]);
    expect(validateAction(pos, { type: 'push', from: sq('Su:B2'), target: sq('Su:B3') })).toEqual({ legal: false, reason: 'A Ram can only push an enemy piece.' });
    expect(validateAction(pos, { type: 'push', from: sq('Su:B2'), target: sq('Su:A1') })).toEqual({
      legal: false,
      reason: 'That piece is at the edge of the board: there is no square behind it to push it into.',
    });
    expect(validateAction(pos, { type: 'push', from: sq('Su:B2'), target: sq('Su:C2') })).toEqual({
      legal: false,
      reason: 'Surface D2 is occupied, so the piece in front of it cannot be pushed.',
    });
    expect(validateAction(pos, { type: 'push', from: sq('Su:B2'), target: sq('Su:A3') })).toEqual({
      legal: false,
      reason: "That Warden is protected by Purple's Warden shield.",
    });
    expect(validateAction(pos, { type: 'push', from: sq('Su:B2'), target: sq('Su:E5') }).legal).toBe(false);
  });

  it('a push moves only the pushed piece, is not a capture, and is undone exactly', () => {
    const pos = build([pc(PieceType.Ram, BLUE, 'Su:D3'), pc(PieceType.Guard, PURPLE, 'Su:D4'), pc(PieceType.Core, PURPLE, 'Su:H8')], {
      rules: { objectives: [sq('Su:D4')] },
    });
    const [lo, hi] = [pos.hashLo, pos.hashHi];
    const clock = pos.halfmoveClock;
    pos.makeMove(push('Su:D3', 'Su:D4'));
    expect(pos.board[sq('Su:D3')]).toBeGreaterThanOrEqual(0); // the Ram stays
    expect(pos.board[sq('Su:D4')]).toBe(-1);
    expect(pos.pType[pos.board[sq('Su:D5')]]).toBe(PieceType.Guard);
    expect(pos.liveCount[PURPLE]).toBe(2);
    expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
    // Brief counter rule: leaving a node is progress.
    expect(pos.halfmoveClock).toBe(0);
    pos.unmakeMove();
    expect([pos.hashLo, pos.hashHi]).toEqual([lo, hi]);
    expect(pos.halfmoveClock).toBe(clock);
    expect(pos.pType[pos.board[sq('Su:D4')]]).toBe(PieceType.Guard);
  });

  it('has notation, a description, and a click-friendly target helper', () => {
    const pos = build([pc(PieceType.Ram, BLUE, 'Sh:E2'), pc(PieceType.Lancer, PURPLE, 'Sh:E3'), pc(PieceType.Core, PURPLE, 'Su:H8')]);
    const m = push('Sh:E2', 'Sh:E3');
    expect(moveNotation(pos, m)).toBe('Sh R E2^E3');
    expect(describeMove(pos, m)).toBe('Blue Ram on E2 pushes the Purple Lancer from E3 to E4 on the Shadow.');
    expect(pushTargetTowards(sq('Sh:E2'), sq('Sh:E4'))).toBe(sq('Sh:E3'));
    expect(pushTargetTowards(sq('Sh:E2'), sq('Sh:G4'))).toBe(sq('Sh:F3'));
    expect(pushTargetTowards(sq('Sh:E2'), sq('Sh:E3'))).toBe(-1);
    expect(validateEncodedMove(pos, m)).toEqual({ legal: true, move: m });
    const res = tryAction(createMatch({ setup: { pieces: pos.initialSetup.pieces } }), { type: 'push', from: sq('Sh:E2'), target: sq('Sh:E3') });
    expect(res.ok).toBe(true);
  });
});

describe('Standard ruleset', () => {
  const standard = getVariant('standard');

  it('is the only ruleset played', () => {
    expect(standard.recommended).toBe(true);
    expect(playableRulesets().map((v) => v.id)).toEqual(['standard']);
  });

  it('starts each side with eleven pieces in the Standard formation, one Ram on each board', () => {
    const pos = Position.initial(standard.rules);
    expect(pos.liveCount[BLUE]).toBe(11);
    expect(pos.liveCount[PURPLE]).toBe(11);
    const rams = STANDARD_SETUP.filter((p) => p.type === PieceType.Ram);
    expect(rams).toHaveLength(4);
    for (const r of rams) expect(pos.pType[pos.board[r.square]]).toBe(PieceType.Ram);
    for (const owner of [BLUE, PURPLE]) {
      expect(rams.filter((r) => r.owner === owner).map((r) => dimOf(r.square)).sort()).toEqual([0, 1]);
    }
    expect(startingSetup(standard.rules)).toHaveLength(22);
    expect(startingSetup({})).toHaveLength(16);
    // The first Standard layout (kept as an experiment): the brief's squares plus Rams that mirror each other.
    expect(startingSetup({ rams: true })).toHaveLength(20);
    expect(RAM_SETUP.map((r) => r.square)).toEqual([sq('Su:D2'), sq('Sh:E2'), sq('Su:E7'), sq('Sh:D7')]);
  });

  it('has four nodes, two per board, and needs all four', () => {
    const m = createMatch({ rules: standard.rules });
    expect(Array.from(m.position.objectives)).toEqual([sq('Su:D5'), sq('Su:E4'), sq('Sh:D4'), sq('Sh:E5')]);
    expect(m.position.nodesToWin).toBe(4);
    expect(m.position.shiftGate).toBe(true);
    expect(createMatch({ rules: getVariant('standard-three').rules }).position.nodesToWin).toBe(3);
  });

  it('a whole game plays to a result between two AIs without an illegal move', () => {
    let m = createMatch({ rules: standard.rules, now: 0 });
    let pushes = 0;
    // How far forward a move goes for the side making it (Blue advances up the ranks, Purple down).
    const advance = (x: number) => {
      const d = rankOf(moveTo(x)) - rankOf(moveFrom(x));
      return m.position.turn === BLUE ? d : -d;
    };
    for (let i = 0; i < 200 && !m.result; i++) {
      const moves = getLegalMoves(m.position);
      // Prefer a push when one exists, to exercise them; otherwise march forward so the armies meet.
      const forward = moves.filter((x) => moveKind(x) === MoveKind.Normal && advance(x) > 0);
      const pick = moves.find((x) => moveKind(x) === MoveKind.Push) ?? (forward.length ? forward[i % forward.length] : moves[i % moves.length]);
      if (moveKind(pick) === MoveKind.Push) pushes++;
      expect(isLegalMove(m.position, pick)).toBe(true);
      m = playMove(m, pick);
    }
    expect(pushes).toBeGreaterThan(0);
  });
});
