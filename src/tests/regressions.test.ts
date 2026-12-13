/**
 * Regression tests for defects found by the independent engine audit.
 * Each test reproduces the original failure.
 */
import { describe, expect, it } from 'vitest';
import { SearchEngine, WIN_THRESHOLD, getAIConfig } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch, deserializeMatch, playMove, serializeMatch, tryAction } from '../engine/game';
import { Position } from '../engine/gameState';
import { moveFor } from '../engine/moveGeneration';
import { validateAction } from '../engine/validation';
import { canStillWin } from '../engine/victory';
import { BLUE, PURPLE, PieceType } from '../types/game';
import type { ActionRequest } from '../engine/validation';

const sq = (code: string) => parseSquare(code);

describe('AI root search', () => {
  it('never discards a root move that a null-window probe proved better when the re-search is interrupted', () => {
    // Audit reproduction: after Sh W C4-B5 Purple wins by force, Sh T H1-H4 is fine.
    const setup = {
      pieces: [
        { type: PieceType.Tower, owner: PURPLE, square: sq('Sh:E4') },
        { type: PieceType.Core, owner: BLUE, square: sq('Sh:G3') },
        { type: PieceType.Guard, owner: PURPLE, square: sq('Su:E5') },
        { type: PieceType.Shifter, owner: PURPLE, square: sq('Su:D5') },
        { type: PieceType.Tower, owner: BLUE, square: sq('Sh:H1') },
        { type: PieceType.Warden, owner: BLUE, square: sq('Sh:C4') },
        { type: PieceType.Lancer, owner: PURPLE, square: sq('Su:F2') },
        { type: PieceType.Core, owner: BLUE, square: sq('Su:G6') },
        { type: PieceType.Guard, owner: BLUE, square: sq('Su:A7') },
        { type: PieceType.Tower, owner: PURPLE, square: sq('Su:F5') },
      ],
      turn: BLUE,
      shieldAvailable: [true, true] as [boolean, boolean],
    };
    const losing = moveFor(sq('Sh:C4'), sq('Sh:B5'));
    // Scan the node budgets around the one that triggered the bug.
    for (let nodes = 6144; nodes <= 13312; nodes += 1024) {
      const pos = Position.fromSetup(setup);
      const res = new SearchEngine(16).search(pos, getAIConfig('hard', { timeLimitMs: 0, nodeLimit: nodes }));
      // The engine may still pick the losing move if it never saw an alternative,
      // but it must not return a proven forced loss when it had proven something better.
      if (res.move === losing) {
        const alt = res.rootMoves.find((r) => r.move !== losing && r.score > -WIN_THRESHOLD && r.score > res.score);
        expect(alt, `nodeLimit ${nodes}: a better root move was known but discarded`).toBeUndefined();
      }
    }
  });
});

describe('match serialisation', () => {
  it('refuses saved games that continue after the game ended', () => {
    let m = createMatch();
    const shuffle = [
      ['Su:A1', 'Su:A2'],
      ['Su:H8', 'Su:H7'],
      ['Su:A2', 'Su:A1'],
      ['Su:H7', 'Su:H8'],
    ];
    for (let r = 0; r < 2; r++) for (const [a, b] of shuffle) m = playMove(m, moveFor(sq(a), sq(b)));
    expect(m.result?.reason).toBe('repetition');
    const data = serializeMatch(m);
    const extra = { ...data.records[0], ply: data.records.length + 1, move: moveFor(sq('Su:C1'), sq('Su:C2')) };
    expect(() => deserializeMatch({ ...data, result: null, records: [...data.records, extra] })).toThrow(/after the game had already ended/);
  });
});

describe('setup validation', () => {
  it('requires an active shield to be centred on its owner\'s Warden and marks the charge as spent', () => {
    expect(() =>
      Position.fromSetup({
        pieces: [
          { type: PieceType.Guard, owner: BLUE, square: sq('Su:E5') },
          { type: PieceType.Guard, owner: PURPLE, square: sq('Su:E6') },
        ],
        turn: PURPLE,
        activeShield: { owner: BLUE, center: sq('Su:E5') },
      }),
    ).toThrow(/Warden/);
    const pos = Position.fromSetup({
      pieces: [
        { type: PieceType.Warden, owner: BLUE, square: sq('Sh:A1') },
        { type: PieceType.Core, owner: PURPLE, square: sq('Su:H8') },
      ],
      turn: PURPLE,
      activeShield: { owner: BLUE, center: sq('Sh:A1') },
    });
    expect(pos.shieldAvail[BLUE]).toBe(0);
  });
});

describe('action validation', () => {
  it('rejects unknown action types instead of crashing', () => {
    const bogus = { type: 'resign' } as unknown as ActionRequest;
    expect(validateAction(Position.initial(), bogus)).toEqual({ legal: false, reason: 'Unknown action type.' });
    expect(tryAction(createMatch(), bogus)).toEqual({ ok: false, reason: 'Unknown action type.' });
  });
});

describe('win capability', () => {
  it('matches pieces to distinct nodes (two same-colour Wardens cannot cover both Surface nodes)', () => {
    const pos = Position.fromSetup({
      pieces: [
        { type: PieceType.Warden, owner: BLUE, square: sq('Su:A1') },
        { type: PieceType.Warden, owner: BLUE, square: sq('Su:C1') },
        { type: PieceType.Warden, owner: BLUE, square: sq('Sh:A1') },
        { type: PieceType.Core, owner: PURPLE, square: sq('Su:H8') },
      ],
      turn: BLUE,
      rules: { elimination: false }, // node matching alone
    });
    expect(canStillWin(pos, BLUE)).toBe(false);
    // A Shifter can serve any node, so adding one fixes it.
    const pos2 = Position.fromSetup({
      pieces: [
        { type: PieceType.Warden, owner: BLUE, square: sq('Su:A1') },
        { type: PieceType.Shifter, owner: BLUE, square: sq('Su:C1') },
        { type: PieceType.Warden, owner: BLUE, square: sq('Sh:A1') },
        { type: PieceType.Core, owner: PURPLE, square: sq('Su:H8') },
      ],
      turn: BLUE,
    });
    expect(canStillWin(pos2, BLUE)).toBe(true);
    expect(canStillWin(Position.initial(), BLUE)).toBe(true);
    expect(canStillWin(Position.initial(), PURPLE)).toBe(true);
  });
});
