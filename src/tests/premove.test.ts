/**
 * Planned moves (engine/premove.ts): made during the opponent's turn, checked
 * again in full and played when the player's turn begins, for 0.1 s of the
 * player's clock; cancelled, at no cost, when no longer legal.
 *
 * Blue plans throughout; Purple (the opponent) is to move first. Times are
 * injected, so every clock value is exact.
 */
import { describe, expect, it } from 'vitest';
import { PREMOVE_PENALTY_MS, timeLeft } from '../engine/clock';
import { parseSquare } from '../engine/board';
import { createMatch, playMove, type MatchState } from '../engine/game';
import type { PieceSetup, ReserveSetup } from '../engine/gameState';
import { encodeMove, shieldMove } from '../engine/moves';
import { executePremove, planPremove, planningPosition, type Premove } from '../engine/premove';
import type { ActionRequest } from '../engine/validation';
import { getVariant } from '../engine/variants';
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, SURFACE, type Player, type RulesConfig } from '../types/game';

const { Core, Guard, Tower, Shifter, Warden, Ram, Lancer } = PieceType;
const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const STANDARD: Partial<RulesConfig> = getVariant('standard').rules;
const T0 = 2_000_000;
const KINGS = [pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')];

/** A timed game (3 minutes each) from a custom position with Purple to move, started at T0. */
function purpleToMove(pieces: PieceSetup[], reserves?: [ReserveSetup[], ReserveSetup[]]): MatchState {
  return createMatch({ setup: { pieces: [...KINGS, ...pieces], rules: STANDARD, turn: PURPLE, reserves }, timeControl: { initialMs: 180_000 }, now: T0 });
}

function plan(m: MatchState, request: ActionRequest): Premove {
  const res = planPremove(m, BLUE, request);
  if (!res.ok) throw new Error(`could not plan: ${res.reason}`);
  return res.premove;
}

/** Purple's move at T0 + 3 s, then Blue's turn begins with the plan. */
function afterPurple(m: MatchState, purple: [string, string] | number, premove: Premove) {
  const mv = typeof purple === 'number' ? purple : encodeMove(sq(purple[0]), sq(purple[1]));
  const next = playMove(m, mv, { now: T0 + 3_000 });
  return { next, out: executePremove(next, premove, T0 + 3_000) };
}

describe('planning', () => {
  it('a plan is made during the opponent’s turn and changes nothing until the turn begins', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    expect(p).toMatchObject({ player: BLUE, kind: MoveKind.Normal, from: sq('Su:A1'), to: sq('Su:A4'), notation: 'Su T A1-A4' });
    // Nothing moved, nothing was recorded, Purple is still to move and Blue's clock is not running.
    expect(m.records).toHaveLength(0);
    expect(m.position.board[sq('Su:A1')]).toBeGreaterThanOrEqual(0);
    expect(m.position.turn).toBe(PURPLE);
    expect(m.clock?.running).toBe(PURPLE);
  });

  it('only one’s own pieces, only during the opponent’s turn, and only what the rules allow', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:C8')]);
    const refused = (mm: MatchState, request: ActionRequest, player: Player = BLUE) => {
      const r = planPremove(mm, player, request);
      return r.ok ? null : r.reason;
    };
    expect(refused(m, { type: 'move', from: sq('Su:C8'), to: sq('Su:C7') })).toMatch(/belongs to Purple/);
    expect(refused(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A6') })).toMatch(/at most three squares/);
    expect(refused(m, { type: 'pass' })).toMatch(/cannot be planned/);
    // On one's own turn the move is simply played.
    expect(refused(m, { type: 'move', from: sq('Su:C8'), to: sq('Su:C7') }, PURPLE)).toMatch(/your turn/);
  });

  it('plans in the position as it will be on the player’s turn: recharging abilities count', () => {
    // Blue shifts its Shifter, Purple replies: shifting back cannot be planned (it recharges for five moves).
    let m = createMatch({ setup: { pieces: [...KINGS, pc(Shifter, BLUE, 'Su:D2')], rules: STANDARD, turn: BLUE }, timeControl: { initialMs: 180_000 }, now: T0 });
    m = playMove(m, encodeMove(sq('Su:D2'), sq('Sh:D2'), MoveKind.Shift), { now: T0 + 1_000 });
    const r = planPremove(m, BLUE, { type: 'move', from: sq('Sh:D2'), to: sq('Su:D2') });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/recharging/i);
    // The planning position is the real one with the turn passed: nothing else differs.
    const p = planningPosition(m.position);
    expect(p.turn).toBe(BLUE);
    expect(Array.from(p.board)).toEqual(Array.from(m.position.board));
  });

  it('a recruitment plan follows the same-board rule', () => {
    const m = purpleToMove([], [[{ type: Guard, board: SHADOW }], []]);
    const r = planPremove(m, BLUE, { type: 'recruit', pieceType: Guard, to: sq('Su:C2') });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/captured on the Shadow/);
  });
});

describe('playing a plan when the turn begins', () => {
  it('a legal plan plays at once, marked as planned, for exactly 0.1 s of the player’s clock', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const { next, out } = afterPurple(m, ['Su:H8', 'Su:G8'], p);
    expect(next.clock).toMatchObject({ running: BLUE, remaining: [180_000, 177_000] });
    expect(out.status).toBe('played');
    if (out.status !== 'played') return;
    const rec = out.match.records[1];
    expect(rec).toMatchObject({ player: BLUE, from: sq('Su:A1'), to: sq('Su:A4'), premove: true, notation: 'Su T A1-A4' });
    expect(out.match.position.turn).toBe(PURPLE);
    // Exactly the penalty: Blue spent no other time, and Purple's clock runs again.
    expect(out.match.clock).toMatchObject({ running: PURPLE, remaining: [180_000 - PREMOVE_PENALTY_MS, 177_000] });
    expect(timeLeft(out.match.clock!, BLUE, T0 + 50_000)).toBe(179_900);
  });

  it('a plan the opponent’s move made illegal is cancelled, at no cost: a blocked path', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:B3')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const { next, out } = afterPurple(m, ['Su:B3', 'Su:A3'], p);
    expect(out.status).toBe('cancelled');
    if (out.status === 'cancelled') expect(out.reason).toMatch(/block|path|jump/i);
    // No penalty: Blue's clock is untouched and runs on.
    expect(next.clock).toMatchObject({ running: BLUE, remaining: [180_000, 177_000] });
  });

  it('a captured piece cancels its plan', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Tower, PURPLE, 'Su:A8')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:B1') });
    const { out } = afterPurple(m, ['Su:A8', 'Su:A5'], p);
    expect(out.status).toBe('played'); // not captured yet: the A8 Tower only came closer
    const m2 = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Tower, PURPLE, 'Su:A4')]);
    const p2 = plan(m2, { type: 'move', from: sq('Su:A1'), to: sq('Su:B1') });
    const { out: out2 } = afterPurple(m2, ['Su:A4', 'Su:A1'], p2);
    expect(out2.status).toBe('cancelled');
    if (out2.status === 'cancelled') expect(out2.reason).toBe('your Tower on Surface A1 was captured.');
  });

  it('a destination the opponent moved onto: a capture when the rules allow it, cancelled when a shield protects it', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:B4')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const { out } = afterPurple(m, ['Su:B4', 'Su:A4'], p);
    expect(out.status).toBe('played');
    if (out.status === 'played') expect(out.match.records[1].captured).toMatchObject({ type: Guard, owner: PURPLE });

    // Purple raises its shield around a Warden next to the destination's new occupant.
    const s = purpleToMove([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:A4'), pc(Warden, PURPLE, 'Su:B5')]);
    const ps = plan(s, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const { out: shielded } = afterPurple(s, shieldMove(sq('Su:B5')), ps);
    expect(shielded.status).toBe('cancelled');
    if (shielded.status === 'cancelled') expect(shielded.reason).toMatch(/shield/);
  });

  it('works across both boards: the Shifter’s shift, a gate crossing, and a shift onto a square taken meanwhile', () => {
    const m = purpleToMove([pc(Shifter, BLUE, 'Su:D2'), pc(Guard, BLUE, 'Su:C2')]);
    const shift = plan(m, { type: 'move', from: sq('Su:D2'), to: sq('Sh:D2') });
    expect(shift.kind).toBe(MoveKind.Shift);
    const { out } = afterPurple(m, ['Su:H8', 'Su:G8'], shift);
    expect(out.status).toBe('played');
    if (out.status === 'played') expect(out.match.position.board[sq('Sh:D2')]).toBeGreaterThanOrEqual(0);

    const gate = plan(m, { type: 'move', from: sq('Su:C2'), to: sq('Sh:C2') });
    expect(afterPurple(m, ['Su:H8', 'Su:G8'], gate).out.status).toBe('played');

    // Purple puts a piece on the mirror square: a shift needs it empty.
    const taken = purpleToMove([pc(Shifter, BLUE, 'Su:D2'), pc(Lancer, PURPLE, 'Sh:E4')]);
    const p = plan(taken, { type: 'move', from: sq('Su:D2'), to: sq('Sh:D2') });
    const { out: blocked } = afterPurple(taken, ['Sh:E4', 'Sh:D2'], p);
    expect(blocked.status).toBe('cancelled');
  });

  it('special actions: the shield, a Ram’s push and a recruitment', () => {
    const m = purpleToMove([pc(Warden, BLUE, 'Su:F1'), pc(Ram, BLUE, 'Su:D3'), pc(Guard, PURPLE, 'Su:D4')], [[{ type: Guard, board: SURFACE }], []]);
    const shield = plan(m, { type: 'shield', from: sq('Su:F1') });
    const a = afterPurple(m, ['Su:H8', 'Su:G8'], shield).out;
    expect(a.status === 'played' && a.match.records[1].kind).toBe(MoveKind.Shield);

    const push = plan(m, { type: 'push', from: sq('Su:D3'), target: sq('Su:D4') });
    const b = afterPurple(m, ['Su:H8', 'Su:G8'], push).out;
    expect(b.status === 'played' && b.match.position.board[sq('Su:D5')]).toBeGreaterThanOrEqual(0);

    const recruit = plan(m, { type: 'recruit', pieceType: Guard, to: sq('Su:C2') });
    expect(recruit.pieceId).toBe(-1);
    const c = afterPurple(m, ['Su:H8', 'Su:G8'], recruit).out;
    expect(c.status === 'played' && c.match.records[1].kind).toBe(MoveKind.Recruit);
  });

  it('when the 0.1 s empties the clock, the game ends on time and the plan is not played', () => {
    const m = purpleToMove([pc(Tower, BLUE, 'Su:A1')]);
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const next = playMove(m, encodeMove(sq('Su:H8'), sq('Su:G8')), { now: T0 + 3_000 });
    const low: MatchState = { ...next, clock: { ...next.clock!, remaining: [80, 177_000] } };
    const out = executePremove(low, p, T0 + 3_000);
    expect(out.status).toBe('timeout');
    if (out.status !== 'timeout') return;
    expect(out.match.result).toEqual({ winner: PURPLE, reason: 'timeout' });
    expect(out.match.records).toHaveLength(1);
    expect(out.match.position.board[sq('Su:A1')]).toBeGreaterThanOrEqual(0);
    expect(out.match.clock?.remaining[BLUE]).toBe(0);
  });

  it('a plan never plays after the game has ended', () => {
    // Purple's move takes Blue's last piece.
    const m = createMatch({
      setup: { pieces: [pc(Tower, BLUE, 'Su:A1'), pc(Tower, PURPLE, 'Su:A4'), pc(Core, PURPLE, 'Su:H8')], rules: STANDARD, turn: PURPLE },
      timeControl: { initialMs: 180_000 },
      now: T0,
    });
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:B1') });
    const next = playMove(m, encodeMove(sq('Su:A4'), sq('Su:A1')), { now: T0 + 1_000 });
    expect(next.result?.winner).toBe(PURPLE);
    const out = executePremove(next, p, T0 + 1_000);
    expect(out.status).toBe('cancelled');
    if (out.status === 'cancelled') expect(out.reason).toMatch(/over/);
  });

  it('works the same in an untimed game, without any clock', () => {
    const m = createMatch({ setup: { pieces: [...KINGS, pc(Tower, BLUE, 'Su:A1')], rules: STANDARD, turn: PURPLE } });
    const p = plan(m, { type: 'move', from: sq('Su:A1'), to: sq('Su:A4') });
    const next = playMove(m, encodeMove(sq('Su:H8'), sq('Su:G8')));
    const out = executePremove(next, p, Date.now());
    expect(out.status).toBe('played');
    if (out.status === 'played') expect(out.match.clock).toBeNull();
  });
});
