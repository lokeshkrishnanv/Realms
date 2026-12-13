/**
 * Ability recharge (Standard rules, release 5): a dimension shift (by the
 * Shifter or through its gate), raising the shield and a Ram's push can each be
 * used by a player once every five of their own moves.
 *  - Each ability recharges on its own, for each player; every action counts as
 *    a move (recruiting and passing too).
 *  - The shield is no longer once per match.
 *  - The waits are part of the position (hash, repetition), survive undo and
 *    replays, and the AI never plays an ability that is recharging.
 */
import { describe, expect, it } from 'vitest';
import { chooseMove } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch, deserializeMatch, playMove, serializeMatch, undoMoves } from '../engine/game';
import { Position, type PieceSetup } from '../engine/gameState';
import { getLegalMoves, isLegalMove } from '../engine/moveGeneration';
import { encodeMove, moveKind, recruitMove, shieldMove } from '../engine/moves';
import { validateAction, validateMove } from '../engine/validation';
import { getVariant } from '../engine/variants';
import { findImmediateWin, getTerminalResult } from '../engine/victory';
import { Ability, BLUE, MoveKind, PURPLE, PieceType, type Player, type RulesConfig } from '../types/game';

const { Core, Guard, Tower, Shifter, Warden, Ram } = PieceType;
const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const STANDARD: Partial<RulesConfig> = getVariant('standard').rules;
const shift = (at: string) => encodeMove(sq(at), sq(at) ^ 64, MoveKind.Shift);
const step = (from: string, to: string) => encodeMove(sq(from), sq(to));
const kinds = (pos: Position) => new Set(getLegalMoves(pos).map(moveKind));
/** The move kinds that use a recharging ability. */
const SPECIAL: readonly MoveKind[] = [MoveKind.Shift, MoveKind.Shield, MoveKind.Push];

/** Blue: Shifter, Warden, Ram and a Guard; Purple: a Core and a Guard to shuffle. */
const PIECES = [
  pc(Shifter, BLUE, 'Sh:D2'),
  pc(Guard, BLUE, 'Sh:C2'),
  pc(Warden, BLUE, 'Su:F1'),
  pc(Ram, BLUE, 'Su:B3'),
  pc(Core, BLUE, 'Su:H1'),
  pc(Guard, PURPLE, 'Su:B4'),
  pc(Core, PURPLE, 'Su:H8'),
];
const build = (rules: Partial<RulesConfig> = STANDARD) => Position.fromSetup({ pieces: PIECES, rules, turn: BLUE });

/** Blue plays `m`, then both sides shuffle Cores until Blue is to move again `moves` times. */
function shuffle(pos: Position, blueMoves: number) {
  for (let i = 0; i < blueMoves; i++) {
    pos.makeMove(pos.board[sq('Su:H8')] >= 0 ? step('Su:H8', 'Su:G8') : step('Su:G8', 'Su:H8'));
    pos.makeMove(pos.board[sq('Su:H1')] >= 0 ? step('Su:H1', 'Su:G1') : step('Su:G1', 'Su:H1'));
  }
}

describe('each ability once every five moves', () => {
  it('the Standard rules recharge every ability in five moves', () => {
    expect(STANDARD.abilityCooldown).toBe(5);
    expect(build().abilityCooldown).toBe(5);
  });

  it('after a shift, no shift (the Shifter’s or through the gate) for four moves; the fifth move may shift again', () => {
    const pos = build();
    expect(isLegalMove(pos, shift('Sh:D2'))).toBe(true);
    expect(isLegalMove(pos, shift('Sh:C2'))).toBe(true);
    pos.makeMove(shift('Sh:C2')); // the Guard crosses through the gate
    pos.makeMove(step('Su:H8', 'Su:G8'));
    // Blue's next move: four more to wait.
    expect(pos.abilityWait(BLUE, Ability.Shift)).toBe(4);
    expect(isLegalMove(pos, shift('Sh:D2'))).toBe(false);
    const refused = validateMove(pos, sq('Sh:D2'), sq('Su:D2'));
    expect(refused).toEqual({
      legal: false,
      reason: 'Shift is recharging: each special ability can be used once every 5 of your moves. It is ready again after 4 more moves.',
    });
    const waits: number[] = [];
    for (let i = 0; i < 4; i++) {
      waits.push(pos.abilityWait(BLUE, Ability.Shift));
      expect(kinds(pos).has(MoveKind.Shift)).toBe(false);
      shuffle(pos, 1);
    }
    expect(waits).toEqual([4, 3, 2, 1]);
    // Blue's fifth move after the shift: ready again.
    expect(pos.abilityWait(BLUE, Ability.Shift)).toBe(0);
    expect(isLegalMove(pos, shift('Sh:D2'))).toBe(true);
  });

  it('the shield recharges instead of being spent: never twice in five moves, again on the fifth', () => {
    const pos = build();
    pos.makeMove(shieldMove(sq('Su:F1')));
    expect(pos.shieldAvail[BLUE]).toBe(1); // not used up for the match
    pos.makeMove(step('Su:H8', 'Su:G8'));
    const res = validateAction(pos, { type: 'shield' });
    expect(res.legal).toBe(false);
    if (!res.legal) expect(res.reason).toMatch(/^Raise shield is recharging: .* ready again after 4 more moves\.$/);
    shuffle(pos, 3);
    expect(kinds(pos).has(MoveKind.Shield)).toBe(false);
    shuffle(pos, 1);
    expect(validateAction(pos, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Su:F1')) });
  });

  it('pushes recharge for both Rams together', () => {
    const pos = Position.fromSetup({ pieces: [...PIECES, pc(Ram, BLUE, 'Su:D3'), pc(Guard, PURPLE, 'Su:D4')], rules: STANDARD, turn: BLUE });
    const push = (from: string, target: string) => encodeMove(sq(from), sq(target), MoveKind.Push);
    expect(isLegalMove(pos, push('Su:B3', 'Su:B4'))).toBe(true);
    expect(isLegalMove(pos, push('Su:D3', 'Su:D4'))).toBe(true);
    pos.makeMove(push('Su:B3', 'Su:B4'));
    pos.makeMove(step('Su:H8', 'Su:G8'));
    expect(isLegalMove(pos, push('Su:D3', 'Su:D4'))).toBe(false); // the other Ram waits too
    const res = validateAction(pos, { type: 'push', from: sq('Su:D3'), target: sq('Su:D4') });
    expect(res.legal).toBe(false);
    if (!res.legal) expect(res.reason).toMatch(/^Push is recharging/);
    shuffle(pos, 4);
    expect(isLegalMove(pos, push('Su:D3', 'Su:D4'))).toBe(true);
  });

  it('abilities recharge separately, and each player has their own', () => {
    const pos = build();
    pos.makeMove(shift('Sh:D2'));
    // Purple's abilities are untouched by Blue's shift.
    expect(pos.abilityWait(PURPLE, Ability.Shift)).toBe(0);
    pos.makeMove(step('Su:H8', 'Su:G8'));
    // Blue cannot shift, but can still raise the shield and push.
    expect(pos.abilityWait(BLUE, Ability.Shift)).toBe(4);
    expect(pos.abilityWait(BLUE, Ability.Shield)).toBe(0);
    expect(kinds(pos).has(MoveKind.Shield)).toBe(true);
    expect(kinds(pos).has(MoveKind.Push)).toBe(true);
  });

  it('every action counts as a move, a recruitment included', () => {
    const pos = Position.fromSetup({ pieces: PIECES, rules: STANDARD, turn: BLUE, reserves: [[Tower, Tower, Tower], []] });
    pos.makeMove(shift('Sh:D2'));
    for (let i = 0; i < 4; i++) {
      pos.makeMove(step(i % 2 ? 'Su:G8' : 'Su:H8', i % 2 ? 'Su:H8' : 'Su:G8'));
      if (i < 3) pos.makeMove(recruitMove(Tower, sq(['Su:A1', 'Su:B1', 'Su:C1'][i])));
      else pos.makeMove(step('Su:H1', 'Su:G1'));
    }
    pos.makeMove(step('Su:G8', 'Su:H8'));
    expect(pos.abilityWait(BLUE, Ability.Shift)).toBe(0);
  });

  it('without the rule (the brief’s rules) nothing recharges and the shield is once per match', () => {
    const pos = build({ objectives: [sq('Su:D4'), sq('Su:E4'), sq('Sh:D4')], shiftGate: true, rams: true });
    expect(pos.abilityCooldown).toBe(0);
    pos.makeMove(shift('Sh:D2'));
    pos.makeMove(step('Su:H8', 'Su:G8'));
    expect(isLegalMove(pos, shift('Su:D2'))).toBe(true);
    pos.makeMove(shieldMove(sq('Su:F1')));
    expect(pos.shieldAvail[BLUE]).toBe(0);
  });
});

describe('the recharge in positions, games and the AI', () => {
  it('waits are part of the position: hashing and make/unmake stay exact over random games', () => {
    let seed = 2024;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    let abilities = 0;
    for (let game = 0; game < 25; game++) {
      const pos = Position.initial(STANDARD);
      const snaps: string[] = [];
      const snap = () => `${pos.hashLo}|${pos.hashHi}|${Array.from(pos.abilityUsedAt)}|${Array.from(pos.board)}|${Array.from(pos.shieldAvail)}`;
      for (let ply = 0; ply < 160 && !getTerminalResult(pos); ply++) {
        const moves = getLegalMoves(pos);
        const special = moves.filter((m) => SPECIAL.includes(moveKind(m)));
        const pick = special.length && rnd() < 0.5 ? special[Math.floor(rnd() * special.length)] : moves[Math.floor(rnd() * moves.length)];
        if (special.includes(pick)) abilities++;
        snaps.push(snap());
        pos.makeMove(pick);
        expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
      }
      while (snaps.length) {
        pos.unmakeMove();
        expect(snap()).toBe(snaps.pop());
      }
    }
    expect(abilities).toBeGreaterThan(100);
  });

  it('the same pieces with different waits are different positions', () => {
    // Both reach the same placement with Blue to move after ten half-moves; only when Blue shifted differs.
    const blue = ['Su:H1-Su:G1', 'Su:G1-Su:H1', 'Su:H1-Su:G1', 'Su:G1-Su:H1'];
    const purple = ['Su:H8-Su:G8', 'Su:G8-Su:H8', 'Su:H8-Su:G8', 'Su:G8-Su:H8', 'Su:H8-Su:G8'];
    const play = (pos: Position, list: string[]) => {
      for (const m of list) {
        if (m === 'shift') pos.makeMove(shift('Sh:D2'));
        else pos.makeMove(step(m.slice(0, 5), m.slice(6)));
      }
    };
    const early = build();
    play(early, ['shift', purple[0], blue[0], purple[1], blue[1], purple[2], blue[2], purple[3], blue[3], purple[4]]);
    const late = build();
    play(late, [blue[0], purple[0], blue[1], purple[1], blue[2], purple[2], blue[3], purple[3], 'shift', purple[4]]);
    expect(Array.from(early.board)).toEqual(Array.from(late.board));
    expect(early.turn).toBe(late.turn);
    expect([early.abilityWait(BLUE, Ability.Shift), late.abilityWait(BLUE, Ability.Shift)]).toEqual([0, 4]);
    expect([early.hashLo, early.hashHi]).not.toEqual([late.hashLo, late.hashHi]);
  });

  it('undo, saved games and replays restore the waits', () => {
    let m = createMatch({ setup: { pieces: PIECES, rules: STANDARD } });
    m = playMove(m, shift('Sh:D2'));
    m = playMove(m, step('Su:H8', 'Su:G8'));
    expect(m.position.abilityWait(BLUE, Ability.Shift)).toBe(4);
    const back = deserializeMatch(JSON.parse(JSON.stringify(serializeMatch(m))));
    expect(back.position.abilityWait(BLUE, Ability.Shift)).toBe(4);
    expect(back.position.hashLo).toBe(m.position.hashLo);
    const undone = undoMoves(m, 2);
    expect(undone.position.abilityWait(BLUE, Ability.Shift)).toBe(0);
    expect(isLegalMove(undone.position, shift('Sh:D2'))).toBe(true);
  });

  it('a win that needs a shift does not count while shifting recharges', () => {
    // Blue holds three nodes; its Shifter on Surface D4 can shift onto the fourth, Shadow D4.
    const pieces = [pc(Guard, BLUE, 'Su:D5'), pc(Guard, BLUE, 'Su:E4'), pc(Guard, BLUE, 'Sh:E5'), pc(Shifter, BLUE, 'Su:D4'), pc(Core, PURPLE, 'Su:A8')];
    const ready = Position.fromSetup({ pieces, rules: STANDARD, turn: BLUE });
    expect(findImmediateWin(ready, BLUE)).toBe(shift('Su:D4'));
    // The same position just after a Blue shift elsewhere (a second Shifter, recruited): the win waits.
    const waiting = Position.fromSetup({ pieces: [...pieces, pc(Shifter, BLUE, 'Sh:H1')], rules: STANDARD, turn: BLUE });
    waiting.makeMove(shift('Sh:H1'));
    waiting.makeMove(step('Su:A8', 'Su:A7'));
    expect(findImmediateWin(waiting, BLUE)).toBe(-1);
    expect(isLegalMove(waiting, shift('Su:D4'))).toBe(false);
  });

  it('the AI never plays an ability that is recharging', () => {
    let seed = 7;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let game = 0; game < 5; game++) {
      const pos = Position.initial(STANDARD);
      for (let ply = 0; ply < 40 && !getTerminalResult(pos); ply++) {
        const moves = getLegalMoves(pos);
        const special = moves.filter((m) => SPECIAL.includes(moveKind(m)));
        pos.makeMove(special.length ? special[0] : moves[Math.floor(rnd() * moves.length)]);
      }
      if (getTerminalResult(pos)) continue;
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const res = chooseMove(pos, level, { timeLimitMs: 0, nodeLimit: 4000, seed: game });
        expect(isLegalMove(pos, res.move)).toBe(true);
      }
    }
  });
});
