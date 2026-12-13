/**
 * Game clocks (engine/clock.ts and their use in engine/game.ts), with exact,
 * injected timestamps:
 *  - starting values, only the player to move losing time, the switch after
 *    every turn-consuming action (moves, captures, shifts, pushes, the shield,
 *    recruiting, passing) and none after a refused action;
 *  - running out: the game ends on time (or is drawn when the other side can
 *    no longer win), no move is accepted after it, and the clocks stop for
 *    every ending;
 *  - custom time controls, never a negative clock, the readout, undo, and
 *    saved games coming back with their clocks paused.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_TIME_MS,
  MIN_TIME_MS,
  PREMOVE_PENALTY_MS,
  TIME_PRESETS,
  aiTimeBudget,
  createClock,
  describeTimeControl,
  flagged,
  formatClock,
  handOver,
  lowTimeThreshold,
  parseCustomTime,
  penalize,
  resumeClock,
  sanitizeClock,
  sanitizeTimeControl,
  stopClock,
  timeLeft,
} from '../engine/clock';
import { parseSquare } from '../engine/board';
import {
  TimeUpError,
  agreeDraw,
  claimTimeout,
  createMatch,
  deserializeMatch,
  playMove,
  resign,
  resultSummary,
  serializeMatch,
  tryAction,
  undoMoves,
  type MatchState,
} from '../engine/game';
import type { PieceSetup, ReserveSetup } from '../engine/gameState';
import { encodeMove, recruitMove } from '../engine/moves';
import { getVariant } from '../engine/variants';
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, type Player, type RulesConfig } from '../types/game';

const { Core, Guard, Tower, Shifter, Warden, Ram } = PieceType;
const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const STANDARD: Partial<RulesConfig> = getVariant('standard').rules;
const THREE = { initialMs: 180_000 };
const T0 = 1_000_000;

/** A timed match from the normal start (Blue to move), started at T0. */
const timed = (tc = THREE): MatchState => createMatch({ rules: STANDARD, timeControl: tc, now: T0 });

/** A timed match from a custom position, started at T0. */
function timedFrom(pieces: PieceSetup[], opts: { turn?: Player; reserves?: [ReserveSetup[], ReserveSetup[]] } = {}): MatchState {
  return createMatch({ setup: { pieces, rules: STANDARD, turn: opts.turn ?? BLUE, reserves: opts.reserves }, timeControl: THREE, now: T0 });
}

describe('the clock itself', () => {
  it('starts both players on the same time, with the first player’s clock running', () => {
    const c = createClock(THREE, BLUE, T0);
    expect(c.remaining).toEqual([180_000, 180_000]);
    expect(c.running).toBe(BLUE);
    expect(timeLeft(c, BLUE, T0)).toBe(180_000);
  });

  it('only the running clock loses time, measured from timestamps', () => {
    const c = createClock(THREE, BLUE, T0);
    expect(timeLeft(c, BLUE, T0 + 2_500)).toBe(177_500);
    expect(timeLeft(c, PURPLE, T0 + 2_500)).toBe(180_000);
    const h = handOver(c, PURPLE, T0 + 2_500);
    expect(h.remaining).toEqual([177_500, 180_000]);
    expect(timeLeft(h, BLUE, T0 + 9_000)).toBe(177_500);
    expect(timeLeft(h, PURPLE, T0 + 9_000)).toBe(173_500);
  });

  it('never goes below zero, and a penalty never makes it negative', () => {
    const c = createClock({ initialMs: 20_000 }, BLUE, T0);
    expect(timeLeft(c, BLUE, T0 + 99_000)).toBe(0);
    expect(flagged(c, T0 + 20_000)).toBe(BLUE);
    expect(flagged(c, T0 + 19_999)).toBeNull();
    const p = penalize({ ...c, remaining: [50, 20_000] }, BLUE, PREMOVE_PENALTY_MS, T0);
    expect(p.remaining[BLUE]).toBe(0);
    expect(PREMOVE_PENALTY_MS).toBe(100);
  });

  it('stops, and starts again after a pause', () => {
    const c = stopClock(createClock(THREE, BLUE, T0), T0 + 1_000);
    expect(c.running).toBeNull();
    expect(timeLeft(c, BLUE, T0 + 60_000)).toBe(179_000);
    const r = resumeClock(c, BLUE, T0 + 60_000);
    expect(timeLeft(r, BLUE, T0 + 61_000)).toBe(178_000);
  });

  it('reads minutes and seconds from a minute up, seconds and tenths below', () => {
    expect(formatClock(180_000)).toBe('3:00');
    expect(formatClock(600_000)).toBe('10:00');
    expect(formatClock(61_900)).toBe('1:01');
    expect(formatClock(60_000)).toBe('1:00');
    expect(formatClock(59_999)).toBe('59.9');
    expect(formatClock(7_450)).toBe('07.4');
    expect(formatClock(0)).toBe('00.0');
    expect(formatClock(-5)).toBe('00.0');
    expect(formatClock(3_900_000)).toBe('1:05:00');
    expect(lowTimeThreshold(60_000)).toBe(15_000);
    expect(lowTimeThreshold(600_000)).toBe(20_000);
  });

  it('presets are 1, 3, 5 and 10 minutes for each player', () => {
    expect(TIME_PRESETS.map((t) => t.initialMs)).toEqual([60_000, 180_000, 300_000, 600_000]);
    expect(TIME_PRESETS.map(describeTimeControl)).toEqual(['1 min', '3 min', '5 min', '10 min']);
  });

  it('custom times: minutes and seconds, refused when zero, negative, out of range or not whole', () => {
    expect(parseCustomTime('2', '30')).toEqual({ ok: true, tc: { initialMs: 150_000 } });
    expect(parseCustomTime('0', '45')).toEqual({ ok: true, tc: { initialMs: 45_000 } });
    expect(parseCustomTime('7', '')).toEqual({ ok: true, tc: { initialMs: 420_000 } });
    expect(describeTimeControl({ initialMs: 150_000 })).toBe('2 min 30 s');
    const refused = (m: string, s: string) => {
      const r = parseCustomTime(m, s);
      return r.ok ? null : r.reason;
    };
    expect(refused('0', '0')).toMatch(/some time/);
    expect(refused('-1', '0')).toMatch(/negative/);
    expect(refused('0', '-5')).toMatch(/negative/);
    expect(refused('1', '60')).toMatch(/0 to 59/);
    expect(refused('1.5', '0')).toMatch(/whole/);
    expect(refused('abc', '0')).toMatch(/whole/);
    expect(refused('0', '10')).toMatch(/shortest/);
    expect(refused('181', '0')).toMatch(/longest/);
    expect(parseCustomTime(String(MAX_TIME_MS / 60_000), '0').ok).toBe(true);
    expect(parseCustomTime('0', String(MIN_TIME_MS / 1000)).ok).toBe(true);
  });

  it('reads saved time controls and clocks safely', () => {
    expect(sanitizeTimeControl({ initialMs: 300_000 })).toEqual({ initialMs: 300_000 });
    for (const bad of [null, {}, { initialMs: 0 }, { initialMs: -1 }, { initialMs: 1.5 }, { initialMs: MAX_TIME_MS + 1 }, 'x']) {
      expect(sanitizeTimeControl(bad)).toBeNull();
    }
    expect(sanitizeClock({ initialMs: 60_000, remaining: [10_000, 70_000], running: 0, since: 5 }, T0)).toEqual({
      initialMs: 60_000,
      remaining: [10_000, 60_000],
      running: null,
      since: T0,
    });
    expect(sanitizeClock({ initialMs: 60_000, remaining: [-1, 5] }, T0)).toBeNull();
    expect(sanitizeClock(undefined, T0)).toBeNull();
  });

  it('the AI thinks for at most a thirtieth of its time', () => {
    expect(aiTimeBudget(60_000)).toBe(2_000);
    expect(aiTimeBudget(300)).toBe(40);
  });
});

describe('clocks in a match', () => {
  it('a timed match starts with both clocks at the chosen time; an untimed one has none', () => {
    const m = timed();
    expect(m.clock).toEqual({ initialMs: 180_000, remaining: [180_000, 180_000], running: BLUE, since: T0 });
    expect(createMatch({ rules: STANDARD }).clock).toBeNull();
  });

  it('each move stops the mover’s clock and starts the opponent’s, never both', () => {
    let m = timed();
    m = playMove(m, encodeMove(sq('Su:B1'), sq('Su:B2')), { now: T0 + 4_000 });
    expect(m.clock).toMatchObject({ remaining: [176_000, 180_000], running: PURPLE, since: T0 + 4_000 });
    m = playMove(m, encodeMove(sq('Su:G8'), sq('Su:G7')), { now: T0 + 10_000 });
    expect(m.clock).toMatchObject({ remaining: [176_000, 174_000], running: BLUE, since: T0 + 10_000 });
    // Only one clock runs at any moment.
    expect(timeLeft(m.clock!, PURPLE, T0 + 50_000)).toBe(174_000);
    expect(timeLeft(m.clock!, BLUE, T0 + 50_000)).toBe(136_000);
  });

  it('every turn-consuming action switches the clocks: capture, shift, gate crossing, push, shield, recruit, pass', () => {
    const switches = (m: MatchState, request: Parameters<typeof tryAction>[1]) => {
      const res = tryAction(m, request, { now: T0 + 1_000 });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.match.clock).toMatchObject({ running: PURPLE, remaining: [179_000, 180_000] });
    };
    const kings = [pc(Core, PURPLE, 'Su:H8'), pc(Core, BLUE, 'Su:H1')];
    switches(timedFrom([...kings, pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:A3')]), { type: 'move', from: sq('Su:A1'), to: sq('Su:A3') });
    switches(timedFrom([...kings, pc(Shifter, BLUE, 'Su:D2')]), { type: 'move', from: sq('Su:D2'), to: sq('Sh:D2') });
    switches(timedFrom([...kings, pc(Shifter, BLUE, 'Su:D2'), pc(Guard, BLUE, 'Su:C2')]), { type: 'move', from: sq('Su:C2'), to: sq('Sh:C2') });
    switches(timedFrom([...kings, pc(Ram, BLUE, 'Su:D3'), pc(Guard, PURPLE, 'Su:D4')]), { type: 'push', from: sq('Su:D3'), target: sq('Su:D4') });
    switches(timedFrom([...kings, pc(Warden, BLUE, 'Sh:E1')]), { type: 'shield', from: sq('Sh:E1') });
    switches(timedFrom(kings, { reserves: [[{ type: Guard, board: SHADOW }], []] }), { type: 'recruit', pieceType: Guard, to: sq('Sh:C2') });
    // A pass, when it is the only action left.
    const boxed = createMatch({
      setup: {
        pieces: [pc(Warden, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:B2'), pc(Warden, PURPLE, 'Su:C3'), pc(Core, PURPLE, 'Sh:H8')],
        rules: STANDARD,
        turn: BLUE,
        shieldAvailable: [false, false],
        activeShield: { owner: PURPLE, center: sq('Su:C3') },
      },
      timeControl: THREE,
      now: T0,
    });
    switches(boxed, { type: 'pass' });
  });

  it('a refused action switches nothing: the mover’s clock keeps running', () => {
    const m = timed();
    const res = tryAction(m, { type: 'move', from: sq('Su:D1'), to: sq('Su:C2') }, { now: T0 + 3_000 });
    expect(res.ok).toBe(false);
    expect(m.clock).toEqual({ initialMs: 180_000, remaining: [180_000, 180_000], running: BLUE, since: T0 });
    expect(timeLeft(m.clock!, BLUE, T0 + 3_000)).toBe(177_000);
    expect(timeLeft(m.clock!, PURPLE, T0 + 3_000)).toBe(180_000);
  });

  it('running out ends the game on time; nothing can be played after it', () => {
    const m = timed({ initialMs: 60_000 });
    expect(claimTimeout(m, T0 + 59_999)).toBe(m);
    const over = claimTimeout(m, T0 + 60_000);
    expect(over.result).toEqual({ winner: PURPLE, reason: 'timeout' });
    expect(resultSummary(over.result)).toBe('Purple wins on time');
    expect(over.endedAt).toBe(T0 + 60_000);
    expect(over.clock).toMatchObject({ running: null, remaining: [0, 60_000] });
    // The flag is checked from timestamps: a move asked after it is refused, and the game ends on time instead.
    expect(() => playMove(m, encodeMove(sq('Su:B1'), sq('Su:B2')), { now: T0 + 60_500 })).toThrow(TimeUpError);
    expect(() => playMove(over, encodeMove(sq('Su:B1'), sq('Su:B2')), { now: T0 + 60_500 })).toThrow(/already over/);
  });

  it('when the side whose clock is still running could no longer win at all, a timeout is a draw', () => {
    // Purple's lone Warden stands on a light Shadow square: it can never reach a (dark) Shadow node, nor the Surface.
    const m = timedFrom([pc(Core, BLUE, 'Su:A1'), pc(Guard, BLUE, 'Sh:H1'), pc(Warden, PURPLE, 'Sh:B1')]);
    const over = claimTimeout(m, T0 + 180_000);
    expect(over.result).toEqual({ winner: null, reason: 'timeout' });
    expect(resultSummary(over.result)).toMatch(/^Draw: time ran out/);
  });

  it('the clocks stop for every ending: a win on the board, resignation, agreement', () => {
    // Blue takes Purple's last piece at T0 + 2 s.
    const won = playMove(timedFrom([pc(Core, BLUE, 'Su:D4'), pc(Guard, PURPLE, 'Su:D5')]), encodeMove(sq('Su:D4'), sq('Su:D5')), {
      now: T0 + 2_000,
    });
    expect(won.result?.reason).toBe('elimination');
    expect(won.clock).toMatchObject({ running: null, remaining: [178_000, 180_000] });
    expect(timeLeft(won.clock!, BLUE, T0 + 500_000)).toBe(178_000);
    expect(claimTimeout(won, T0 + 500_000)).toBe(won);
    expect(resign(timed(), BLUE, T0 + 1_000).clock).toMatchObject({ running: null, remaining: [179_000, 180_000] });
    expect(agreeDraw(timed(), T0 + 1_000).clock?.running).toBeNull();
  });

  it('undo keeps the time used and starts the clock of whoever is to move', () => {
    let m = timed();
    m = playMove(m, encodeMove(sq('Su:B1'), sq('Su:B2')), { now: T0 + 4_000 });
    m = playMove(m, encodeMove(sq('Su:G8'), sq('Su:G7')), { now: T0 + 6_000 });
    const back = undoMoves(m, 2, T0 + 8_000);
    expect(back.clock).toMatchObject({ remaining: [174_000, 178_000], running: BLUE, since: T0 + 8_000 });
  });

  it('a saved timed game comes back with its clocks paused at the time each player had', () => {
    let m = timed();
    m = playMove(m, encodeMove(sq('Su:B1'), sq('Su:B2')), { now: T0 + 4_000 });
    const back = deserializeMatch(JSON.parse(JSON.stringify(serializeMatch(m))), T0 + 999_000);
    expect(back.clock).toEqual({ initialMs: 180_000, remaining: [176_000, 180_000], running: null, since: T0 + 999_000 });
    // Untimed games save no clock.
    expect('clock' in serializeMatch(createMatch({ rules: STANDARD }))).toBe(false);
    expect(deserializeMatch(serializeMatch(createMatch({ rules: STANDARD }))).clock).toBeNull();
  });

  it('a recruitment records its move like any other and switches the clock (the recruit kind is kept)', () => {
    const m = timedFrom([pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')], { reserves: [[Guard], []] });
    const next = playMove(m, recruitMove(Guard, sq('Su:C2')), { now: T0 + 500 });
    expect(next.records[0].kind).toBe(MoveKind.Recruit);
    expect(next.clock).toMatchObject({ running: PURPLE, remaining: [179_500, 180_000] });
  });
});
