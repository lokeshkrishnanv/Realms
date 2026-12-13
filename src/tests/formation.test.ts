/**
 * The Standard formation (rules release 3) and the second Warden.
 *  - Standard games start from STANDARD_SETUP: eleven pieces a side, the brief's
 *    eight plus a second Warden and two Rams; the Original rules keep the
 *    brief's sixteen pieces on the brief's squares.
 *  - Purple's formation is Blue's turned a half-turn, the same symmetry the
 *    four nodes have, so the two sides face exactly the same position.
 *  - Each side's Wardens stand on different colours: the Surface Warden on the
 *    colour of the Surface nodes and the Shadow Warden on that of the Shadow
 *    nodes, so each can occupy the nodes of its own board.
 *  - Each board's pieces form one compact group (no checkerboard spacing).
 *  - Either Warden can raise the shield, and the two share one charge.
 *  - Games saved on the first Standard layout are still named correctly.
 */
import { describe, expect, it } from 'vitest';
import { checkShieldActivation, previewShieldZone, wardenSquares } from '../engine/abilities';
import { dimOf, fileOf, parseSquare, rankOf, shieldZoneSquares, squareParity } from '../engine/board';
import { createMatch, tryAction } from '../engine/game';
import {
  OFFICIAL_SETUP,
  Position,
  RAM_SETUP,
  STANDARD_FORMATION,
  STANDARD_SETUP,
  halfTurn,
  makeRules,
  startingSetup,
  type PieceSetup,
} from '../engine/gameState';
import { getLegalMoves } from '../engine/moveGeneration';
import { moveFrom, moveKind, shieldMove } from '../engine/moves';
import { validateAction, validateEncodedMove } from '../engine/validation';
import { getVariant, identifyRuleset } from '../engine/variants';
import { canStillWin } from '../engine/victory';
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, SURFACE, type Player } from '../types/game';

const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const standard = getVariant('standard');
const count = (pieces: readonly PieceSetup[], owner: Player, type: PieceType) => pieces.filter((p) => p.owner === owner && p.type === type).length;

describe('the Standard formation', () => {
  it('is what Standard and Standard-any-three games start from; the Original rules keep the brief’s setup', () => {
    for (const id of ['standard', 'standard-three']) {
      const rules = getVariant(id).rules;
      expect(rules.formation).toBe('standard');
      expect(makeRules(rules).rams).toBe(true);
      expect(startingSetup(rules)).toEqual(STANDARD_SETUP.map((p) => ({ ...p })));
      expect(Position.initial(rules).livePieces()).toHaveLength(22);
    }
    expect(startingSetup(getVariant('official').rules)).toEqual(OFFICIAL_SETUP.map((p) => ({ ...p })));
    // The first Standard layout (the brief's squares plus Rams) is kept as an experiment.
    expect(startingSetup(getVariant('standard-first').rules)).toEqual([...OFFICIAL_SETUP, ...RAM_SETUP].map((p) => ({ ...p })));
  });

  it('gives each side the brief’s eight pieces, a second Warden and two Rams', () => {
    for (const owner of [BLUE, PURPLE] as const) {
      expect(STANDARD_SETUP.filter((p) => p.owner === owner)).toHaveLength(11);
      expect(count(STANDARD_SETUP, owner, PieceType.Core)).toBe(1);
      expect(count(STANDARD_SETUP, owner, PieceType.Tower)).toBe(1);
      expect(count(STANDARD_SETUP, owner, PieceType.Shifter)).toBe(1);
      expect(count(STANDARD_SETUP, owner, PieceType.Guard)).toBe(2);
      expect(count(STANDARD_SETUP, owner, PieceType.Lancer)).toBe(2);
      expect(count(STANDARD_SETUP, owner, PieceType.Warden)).toBe(2);
      expect(count(STANDARD_SETUP, owner, PieceType.Ram)).toBe(2);
    }
    // One Guard, Lancer, Ram and Warden on each board; the Core and Tower on the Surface, the Shifter in the Shadow.
    const blue = STANDARD_FORMATION;
    for (const t of [PieceType.Guard, PieceType.Lancer, PieceType.Ram, PieceType.Warden]) {
      expect(blue.filter((p) => p.type === t).map((p) => dimOf(p.square)).sort()).toEqual([SURFACE, SHADOW]);
    }
    expect(dimOf(blue.find((p) => p.type === PieceType.Core)!.square)).toBe(SURFACE);
    expect(dimOf(blue.find((p) => p.type === PieceType.Tower)!.square)).toBe(SURFACE);
    expect(dimOf(blue.find((p) => p.type === PieceType.Shifter)!.square)).toBe(SHADOW);
  });

  it('is symmetric: Purple’s pieces are Blue’s turned a half-turn, like the nodes', () => {
    const blue = STANDARD_SETUP.filter((p) => p.owner === BLUE);
    const purple = STANDARD_SETUP.filter((p) => p.owner === PURPLE);
    expect(purple.map((p) => [p.type, p.square])).toEqual(blue.map((p) => [p.type, halfTurn(p.square)]));
    const nodes = makeRules(standard.rules).objectives;
    expect([...nodes.map(halfTurn)].sort((a, b) => a - b)).toEqual([...nodes].sort((a, b) => a - b));
    // A half-turn keeps square colours, so Purple's Wardens stand on the same colours as Blue's.
    for (const p of blue) expect(squareParity(halfTurn(p.square))).toBe(squareParity(p.square));
  });

  it('puts each side’s two Wardens on different colours, each on the colour of its own board’s nodes', () => {
    const nodes = makeRules(standard.rules).objectives;
    for (const owner of [BLUE, PURPLE] as const) {
      const wardens = STANDARD_SETUP.filter((p) => p.owner === owner && p.type === PieceType.Warden);
      expect(new Set(wardens.map((w) => squareParity(w.square))).size).toBe(2);
      for (const w of wardens) {
        const boardNodes = nodes.filter((o) => dimOf(o) === dimOf(w.square));
        expect(boardNodes.length).toBeGreaterThan(0);
        for (const o of boardNodes) expect(squareParity(o)).toBe(squareParity(w.square));
      }
    }
  });

  it('keeps each board’s pieces in one compact group on the home ranks, not spaced out like a checkerboard', () => {
    for (const owner of [BLUE, PURPLE] as const) {
      for (const dim of [SURFACE, SHADOW]) {
        const squares = STANDARD_SETUP.filter((p) => p.owner === owner && dimOf(p.square) === dim).map((p) => p.square);
        // Home ranks: 1-2 for Blue, 7-8 for Purple.
        for (const s of squares) expect(owner === BLUE ? rankOf(s) <= 1 : rankOf(s) >= 6).toBe(true);
        // One group: every piece touches another, with no empty square between neighbours.
        const seen = new Set([squares[0]]);
        const queue = [squares[0]];
        while (queue.length) {
          const a = queue.pop()!;
          for (const b of squares) {
            if (!seen.has(b) && Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b))) === 1) {
              seen.add(b);
              queue.push(b);
            }
          }
        }
        expect(seen.size).toBe(squares.length);
        // A checkerboard spacing would put every piece on one colour; this uses both.
        expect(new Set(squares.map(squareParity)).size).toBe(2);
      }
    }
  });

  it('leaves every side able to win, and gives the first player legal moves on both boards', () => {
    const pos = Position.initial(standard.rules);
    expect(canStillWin(pos, BLUE)).toBe(true);
    expect(canStillWin(pos, PURPLE)).toBe(true);
    const boards = new Set(getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Normal).map((m) => dimOf(moveFrom(m))));
    expect([...boards].sort()).toEqual([SURFACE, SHADOW]);
  });
});

describe('two Wardens, one shield', () => {
  const pieces = [
    pc(PieceType.Warden, BLUE, 'Su:E2'),
    pc(PieceType.Warden, BLUE, 'Sh:D2'),
    pc(PieceType.Core, BLUE, 'Su:A1'),
    pc(PieceType.Core, PURPLE, 'Su:H8'),
    pc(PieceType.Warden, PURPLE, 'Sh:E7'),
  ];
  const build = () => Position.fromSetup({ pieces, rules: standard.rules, turn: BLUE });

  it('either Warden can raise it: one shield activation per Warden is legal', () => {
    const pos = build();
    const shields = getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shield);
    expect(shields.sort()).toEqual([shieldMove(sq('Su:E2')), shieldMove(sq('Sh:D2'))].sort());
    expect(wardenSquares(pos, BLUE)).toEqual([sq('Su:E2'), sq('Sh:D2')]);
  });

  it('a shield request names the Warden; without one it uses the first', () => {
    const pos = build();
    expect(validateAction(pos, { type: 'shield', from: sq('Sh:D2') })).toEqual({ legal: true, move: shieldMove(sq('Sh:D2')) });
    expect(validateAction(pos, { type: 'shield', from: sq('Su:E2') })).toEqual({ legal: true, move: shieldMove(sq('Su:E2')) });
    expect(validateAction(pos, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Su:E2')) });
    expect(previewShieldZone(pos, BLUE, sq('Sh:D2'))).toEqual(shieldZoneSquares(sq('Sh:D2')));
    expect(checkShieldActivation(pos, BLUE, sq('Sh:D2'))).toMatchObject({ ok: true, wardenSquare: sq('Sh:D2') });
  });

  it('refuses a square without one of your Wardens, and malformed squares', () => {
    const pos = build();
    const res = validateAction(pos, { type: 'shield', from: sq('Su:A1') });
    expect(res.legal).toBe(false);
    if (!res.legal) expect(res.reason).toBe('The shield is raised by one of your Wardens, and none stands on Surface A1.');
    expect(validateAction(pos, { type: 'shield', from: sq('Sh:E7') }).legal).toBe(false); // Purple's Warden
    expect(validateAction(pos, { type: 'shield', from: 999 }).legal).toBe(false);
    expect(validateAction(pos, { type: 'shield', from: -1 }).legal).toBe(false);
    expect(validateEncodedMove(pos, shieldMove(sq('Su:A1'))).legal).toBe(false);
  });

  it('the two Wardens share one shield: after either raises it, neither can until it recharges', () => {
    let m = createMatch({ setup: { pieces, rules: standard.rules } });
    const res = tryAction(m, { type: 'shield', from: sq('Sh:D2') });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    m = res.match;
    expect(m.position.shieldCenter).toBe(sq('Sh:D2'));
    // Purple replies; Blue's other Warden cannot raise a second shield while the shield recharges.
    const purple = tryAction(m, { type: 'move', from: sq('Su:H8'), to: sq('Su:H7') });
    expect(purple.ok).toBe(true);
    if (!purple.ok) return;
    const again = validateAction(purple.match.position, { type: 'shield', from: sq('Su:E2') });
    expect(again.legal).toBe(false);
    if (!again.legal) expect(again.reason).toMatch(/Raise shield is recharging/);
    expect(getLegalMoves(purple.match.position).some((mv) => moveKind(mv) === MoveKind.Shield)).toBe(false);
  });

  it('with both Wardens captured the reason says so', () => {
    const pos = Position.fromSetup({
      pieces: [...pieces.slice(2)],
      rules: standard.rules,
      turn: BLUE,
    });
    // A setup that never had a Blue Warden: the one-Warden wording.
    const none = checkShieldActivation(pos, BLUE);
    expect(none).toEqual({ ok: false, reason: 'Your Warden has been captured, so the shield can no longer be raised.' });
  });
});

describe('naming games saved on the first Standard layout', () => {
  const first = { objectives: makeRules(standard.rules).objectives, progressRule: 'capture' as const, shiftGate: true, rams: true };

  it('an old Standard game is the “Standard, first layout” experiment; an old any-three game is still “any three”', () => {
    expect(identifyRuleset(first)?.id).toBe('standard-first');
    expect(identifyRuleset({ ...first, nodesToWin: 3 })?.id).toBe('standard-three');
    expect(identifyRuleset({ ...first, nodesToWin: 3 }, { exact: true })).toBeNull();
    expect(identifyRuleset(standard.rules)?.id).toBe('standard');
    expect(identifyRuleset(makeRules(standard.rules), { exact: true })?.id).toBe('standard');
    expect(getVariant('standard-first').playable).toBe(false);
  });
});
