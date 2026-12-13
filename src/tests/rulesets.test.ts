/**
 * Rulesets and rule options: the registry (Standard recommended, its any-three
 * version and the brief's rules playable), the Balanced experiment (the
 * default before Standard), the 'hold' victory option, the capture-only
 * progress rule and the piece-variant flags used by the balance experiments.
 */
import { describe, expect, it } from 'vitest';
import { SearchEngine, getAIConfig } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch, playMove } from '../engine/game';
import { Position, type PieceSetup } from '../engine/gameState';
import { getLegalMovesFrom, moveFor } from '../engine/moveGeneration';
import { moveTo } from '../engine/moves';
import { validateMove } from '../engine/validation';
import { defaultRulesetId, getVariant, identifyRuleset, playableRulesets } from '../engine/variants';
import { getTerminalResult, hasWon } from '../engine/victory';
import { BLUE, PURPLE, PieceType, type RulesConfig } from '../types/game';

const sq = (code: string) => parseSquare(code);
const piece = (type: PieceType, owner: 0 | 1, code: string): PieceSetup => ({ type, owner, square: sq(code) });

describe('ruleset registry', () => {
  it('plays one ruleset, Standard, with recruitment and recharging abilities; the older ones are retired', () => {
    const playable = playableRulesets().map((r) => r.id);
    expect(playable).toEqual(['standard']);
    expect(defaultRulesetId()).toBe('standard');
    expect(getVariant('standard').rules).toMatchObject({ abilityCooldown: 5, recruitment: {}, shiftGate: true, rams: true, formation: 'standard' });
    // Retired rulesets keep their names (for games saved under them) but are never playable.
    for (const id of ['balanced', 'official', 'standard-three', 'standard-norecruit', 'standard-first', 'standard-no-recharge']) {
      expect(getVariant(id).id).toBe(id);
      expect(getVariant(id).playable).toBe(false);
    }
    // An unknown id means Standard.
    expect(getVariant('nope').id).toBe('standard');
  });

  it('Balanced uses Surface D4, Surface D5 and Shadow D5 with the capture-only counter', () => {
    const rules = getVariant('balanced').rules;
    expect([...rules.objectives!].sort((a, b) => a - b)).toEqual([sq('Su:D4'), sq('Su:D5'), sq('Sh:D5')].sort((a, b) => a - b));
    expect(rules.progressRule).toBe('capture');
    expect(rules.victory).toBeUndefined();
    const pos = Position.initial(rules);
    expect(identifyRuleset(pos.rules)?.id).toBe('balanced');
    expect(identifyRuleset(Position.initial().rules)?.id).toBe('official');
  });

  it('starts from each ruleset’s own setup, with Blue moving first, in every playable ruleset', () => {
    for (const r of playableRulesets()) {
      const pos = Position.initial(r.rules);
      // Standard: the Standard formation (eleven a side); the brief: eight a side.
      expect(pos.livePieces()).toHaveLength(r.rules.formation === 'standard' ? 22 : r.rules.rams ? 20 : 16);
      expect(pos.turn).toBe(BLUE);
    }
    expect(getVariant('standard').rules.rams).toBe(true);
    expect(getVariant('official').rules.rams).toBeFalsy();
  });
});

describe('Balanced ruleset play', () => {
  it('wins when all three Balanced nodes are occupied', () => {
    const pos = Position.fromSetup({
      pieces: [
        piece(PieceType.Guard, BLUE, 'Su:D4'),
        piece(PieceType.Tower, BLUE, 'Su:D3'),
        piece(PieceType.Shifter, BLUE, 'Sh:D5'),
        piece(PieceType.Core, PURPLE, 'Su:H8'),
      ],
      rules: getVariant('balanced').rules,
    });
    // Tower D3 -> D5 is blocked by the Guard on D4; the Guard steps up to D5 instead... which vacates D4.
    expect(validateMove(pos, sq('Su:D3'), sq('Su:D5')).legal).toBe(false);
    pos.makeMove(moveFor(sq('Su:D4'), sq('Su:D5')));
    expect(hasWon(pos, BLUE)).toBe(false);
    pos.makeMove(moveFor(sq('Su:H8'), sq('Su:H7')));
    pos.makeMove(moveFor(sq('Su:D3'), sq('Su:D4')));
    expect(getTerminalResult(pos)).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('only captures reset the 100-move counter (stepping on and off a node does not)', () => {
    let m = createMatch({ rules: getVariant('balanced').rules });
    // Blue Guard Su:C1 -> C2 -> D2 -> D3 -> D4 (onto a node) -> D3 (off again): no captures.
    const blue = [
      ['Su:C1', 'Su:C2'],
      ['Su:C2', 'Su:D2'],
      ['Su:D2', 'Su:D3'],
      ['Su:D3', 'Su:D4'],
      ['Su:D4', 'Su:D3'],
    ];
    const purple = [
      ['Su:H8', 'Su:H7'],
      ['Su:H7', 'Su:H8'],
      ['Su:H8', 'Su:H7'],
      ['Su:H7', 'Su:H8'],
      ['Su:H8', 'Su:H7'],
    ];
    for (let i = 0; i < blue.length; i++) {
      m = playMove(m, moveFor(sq(blue[i][0]), sq(blue[i][1])));
      m = playMove(m, moveFor(sq(purple[i][0]), sq(purple[i][1])));
    }
    expect(m.position.halfmoveClock).toBe(10);
    // Under the brief's rule the node changes would have reset it.
    let o = createMatch();
    for (let i = 0; i < blue.length; i++) {
      o = playMove(o, moveFor(sq(blue[i][0]), sq(blue[i][1])));
      o = playMove(o, moveFor(sq(purple[i][0]), sq(purple[i][1])));
    }
    expect(o.position.halfmoveClock).toBeLessThan(10);
  });
});

describe("'hold' victory option", () => {
  const holdRules: Partial<RulesConfig> = { victory: 'hold' };

  it('completing every node is not yet a win; surviving the reply is', () => {
    const pos = Position.fromSetup({
      pieces: [
        piece(PieceType.Guard, BLUE, 'Su:D3'),
        piece(PieceType.Guard, BLUE, 'Su:E4'),
        piece(PieceType.Shifter, BLUE, 'Sh:D4'),
        piece(PieceType.Core, PURPLE, 'Su:H8'),
      ],
      rules: holdRules,
    });
    pos.makeMove(moveFor(sq('Su:D3'), sq('Su:D4')));
    expect(hasWon(pos, BLUE)).toBe(true);
    expect(getTerminalResult(pos)).toBeNull(); // Purple gets a reply
    pos.makeMove(moveFor(sq('Su:H8'), sq('Su:H7'))); // cannot break the hold
    expect(getTerminalResult(pos)).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('capturing an occupant breaks the hold, and the AI finds that capture', () => {
    const pos = Position.fromSetup({
      pieces: [
        piece(PieceType.Guard, BLUE, 'Su:D4'),
        piece(PieceType.Guard, BLUE, 'Su:E4'),
        piece(PieceType.Shifter, BLUE, 'Sh:D4'),
        piece(PieceType.Lancer, PURPLE, 'Su:F5'), // attacks D4 and E3...
        piece(PieceType.Core, PURPLE, 'Su:H8'),
      ],
      turn: PURPLE,
      rules: holdRules,
    });
    expect(getTerminalResult(pos)).toBeNull();
    const res = new SearchEngine(16).search(pos, getAIConfig('hard', { timeLimitMs: 0, nodeLimit: 20000 }));
    expect(moveTo(res.move)).toBe(sq('Su:D4'));
    pos.makeMove(res.move);
    expect(getTerminalResult(pos)).toBeNull();
  });
});

describe('piece variant flags (balance experiments only)', () => {
  it('guardCaptureAll lets Guards capture - but not move - diagonally', () => {
    const setup = {
      pieces: [piece(PieceType.Guard, BLUE, 'Su:D4'), piece(PieceType.Lancer, PURPLE, 'Su:E5'), piece(PieceType.Core, PURPLE, 'Su:H8')],
    };
    const plain = Position.fromSetup(setup);
    const variant = Position.fromSetup({ ...setup, rules: { guardCaptureAll: true } });
    const targets = (p: Position) => getLegalMovesFrom(p, sq('Su:D4')).map(moveTo).sort((a, b) => a - b);
    expect(targets(plain)).not.toContain(sq('Su:E5'));
    expect(targets(variant)).toContain(sq('Su:E5'));
    expect(targets(variant)).not.toContain(sq('Su:C5')); // empty diagonal: no move
    expect(validateMove(variant, sq('Su:D4'), sq('Su:C3'))).toEqual({ legal: false, reason: 'Guards may only move diagonally when capturing.' });
  });

  it('wardenRange lets Wardens slide diagonally without jumping', () => {
    const setup = {
      pieces: [
        piece(PieceType.Warden, BLUE, 'Sh:C3'),
        piece(PieceType.Guard, BLUE, 'Sh:B2'),
        piece(PieceType.Core, PURPLE, 'Su:H8'),
      ],
      rules: { wardenRange: 2 },
    };
    const pos = Position.fromSetup(setup);
    const t = getLegalMovesFrom(pos, sq('Sh:C3')).map(moveTo);
    expect(t).toContain(sq('Sh:E5'));
    expect(t).toContain(sq('Sh:A5'));
    expect(t).not.toContain(sq('Sh:A1')); // blocked by its own Guard on B2
    expect(t).not.toContain(sq('Sh:F6')); // beyond range
  });
});
